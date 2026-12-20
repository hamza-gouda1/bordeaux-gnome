// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Bordeaux Aura: a faint glow in each app's own colour behind the icons of
// Ubuntu Dock (or Dash to Dock). The dock's own actors are never restyled:
// each dash item gets one extra St.Widget, painted below the app icon.

import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import * as Colour from './colour.js';
import {AuraGlowEffect, releaseAuraPipeline} from './auraShader.js';
import {ThemeFollower, pickVariant} from './follow.js';
import {hasOverviewWallpaper, needsLabelBacking} from './overview.js';
import {SettingsWriter, applyVariant, loadDocs} from './followApply.js';
import {parseLiquidPalette} from './liquidLogic.js';
import {LiquidManager} from './liquidNotch.js';
import {MotionEngine} from './motion.js';
import {clutterModeFor, motionTimings} from './motionLogic.js';
import {AtelierChrome} from './chrome.js';
import {SurfaceAura} from './surfaces.js';
import {LockScreenTheme} from './lockscreen.js';

// Both export `dockManager` from extension.js. Ubuntu Dock steps aside when
// Dash to Dock is enabled, so Dash to Dock takes precedence when active.
const DOCK_UUIDS = ['dash-to-dock@micxgx.gmail.com', 'ubuntu-dock@ubuntu.com'];
const USER_THEME_UUID = 'user-theme@gnome-shell-extensions.gcampax.github.com';
const USER_THEME_SCHEMA = 'org.gnome.shell.extensions.user-theme';
const BORDEAUX_VARIANTS = new Set(['Bordeaux', 'Oxblood-Noir', 'Merlot-Day']);

const SAMPLE_SIZE = 32;
const ICONS_PER_IDLE = 2;
const EASE_MS = 200;
const REF_ICON = 48;
const MAX_CACHE = 256;

// Handlers that were never connected keep an ID of 0 or undefined. The Shell
// logs a critical warning when asked to remove one, so skip them.
function safeDisconnect(obj, id) {
    if (!obj || !id)
        return;
    try {
        obj.disconnect(id);
    } catch {
        // Already gone with its owner.
    }
}

/**
 * Lazily computed dominant colours, cached by icon theme + app id.
 * Work runs in a low-priority idle, a couple of icons per tick.
 */
class ColourCache {
    constructor() {
        this._iconTheme = new St.IconTheme();
        this._map = new Map();
        this._pending = new Map();
        this._idleId = 0;
        this._generation = 0;
        this._themeId = this._iconTheme.connect('changed', () => this.clear());
        this.onInvalidate = null;
    }

    _key(app) {
        const theme = St.Settings.get().gtk_icon_theme ?? '';
        return `${theme}|${app.get_id?.() ?? app.get_name?.() ?? ''}`;
    }

    request(app, callback, rec = null) {
        const key = this._key(app);
        if (this._map.has(key)) {
            callback(this._map.get(key));
            return;
        }
        const entry = {cb: callback, rec, gen: this._generation};
        const job = this._pending.get(key);
        if (job) {
            job.callbacks.push(entry);
            return;
        }
        this._pending.set(key, {app, gen: this._generation, callbacks: [entry]});
        if (!this._idleId) {
            this._idleId = GLib.idle_add(GLib.PRIORITY_LOW, () => this._work());
            GLib.Source.set_name_by_id(this._idleId, '[bordeaux-aura] colour');
        }
    }

    _work() {
        let n = 0;
        for (const [key, job] of this._pending) {
            const live = job.callbacks.filter(item => !item.rec?.dead);
            if (!live.length) {
                this._pending.delete(key);
                continue;
            }
            if (n++ >= ICONS_PER_IDLE)
                return GLib.SOURCE_CONTINUE;
            this._pending.delete(key);
            const colour = this._compute(job.app);
            if (job.gen === this._generation) {
                if (this._map.size >= MAX_CACHE)
                    this._map.delete(this._map.keys().next().value);
                this._map.set(key, colour);
            }
            for (const item of live) {
                if (item.gen === this._generation)
                    item.cb(colour);
            }
        }
        this._idleId = 0;
        return GLib.SOURCE_REMOVE;
    }

    _compute(app) {
        try {
            const pixbuf = this._loadPixbuf(app);
            if (!pixbuf)
                return null;
            return Colour.dominantColour(pixbuf.get_pixels(), {
                width: pixbuf.get_width(),
                height: pixbuf.get_height(),
                rowstride: pixbuf.get_rowstride(),
                channels: pixbuf.get_n_channels(),
            });
        } catch {
            return null;
        }
    }

    _loadPixbuf(app) {
        let gicon = app.get_icon?.() ?? null;
        if (!gicon) {
            const tex = app.create_icon_texture?.(16);
            gicon = tex instanceof St.Icon ? tex.get_gicon() : null;
            tex?.destroy();
        }
        if (!gicon)
            return null;

        let pixbuf = null;
        if (gicon instanceof Gio.ThemedIcon) {
            const names = gicon.get_names().filter(n => !n.endsWith('-symbolic'));
            if (!names.length)
                return null;
            pixbuf = this._iconTheme.choose_icon(names, SAMPLE_SIZE, 0)?.load_icon() ?? null;
        } else if (gicon instanceof Gio.FileIcon) {
            const path = gicon.get_file().get_path();
            if (path)
                pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_size(path, SAMPLE_SIZE, SAMPLE_SIZE);
        } else if (gicon instanceof Gio.LoadableIcon) {
            const [stream] = gicon.load(SAMPLE_SIZE, null);
            try {
                pixbuf = GdkPixbuf.Pixbuf.new_from_stream_at_scale(
                    stream, SAMPLE_SIZE, SAMPLE_SIZE, true, null);
            } finally {
                stream.close(null);
            }
        }
        if (pixbuf && (pixbuf.get_width() > SAMPLE_SIZE * 1.5 ||
            pixbuf.get_height() > SAMPLE_SIZE * 1.5)) {
            pixbuf = pixbuf.scale_simple(SAMPLE_SIZE, SAMPLE_SIZE,
                GdkPixbuf.InterpType.BILINEAR);
        }
        return pixbuf;
    }

    clear() {
        this._generation++;
        this._pending.clear();
        this._map.clear();
        this.onInvalidate?.();
    }

    destroy() {
        if (this._idleId)
            GLib.source_remove(this._idleId);
        this._idleId = 0;
        this._pending.clear();
        this._map.clear();
        this.onInvalidate = null;
        safeDisconnect(this._iconTheme, this._themeId);
        this._iconTheme = null;
    }
}

export default class BordeauxAuraExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._token = this._token ?? 0;
        this._backdropWarned = this._backdropWarned ?? false;
        this._userActive = false;
        this._docs = null;
        this._icons = new Map(); // appIcon -> record
        this._dashes = new Map(); // dash -> record
        this._dockManager = null;
        this._dockManagerIds = [];
        this._panelWatchIds = [];
        this._panelSyncIdleId = 0;
        this._syncIdleId = 0;
        this._dockRetryId = 0;
        this._scaleId = 0;
        this._userThemeSettings = null;
        this._userThemeId = 0;
        this._userThemeName = null;
        this._readSettings();

        this._settingsId = this._settings.connect('changed', (_s, key) => this._onSetting(key));
        this._ifaceId = this._iface.connect('changed::color-scheme', () => this._onSetting('theme-mode'));
        this._sessionModeId = Main.sessionMode.connect('updated', () => this._syncSessionMode());
        this._syncSessionMode();
    }

    _activeVariant() {
        const s = this._settings;
        const dark = s?.get_string('dark-variant') || 'Bordeaux';
        const light = s?.get_string('light-variant') || 'Merlot-Day';
        const mode = s?.get_string('theme-mode') || 'auto';
        if (mode === 'dark')
            return dark;
        if (mode === 'light')
            return light;
        if (!s?.get_boolean('follow-color-scheme') &&
            this._userThemeName && BORDEAUX_VARIANTS.has(this._userThemeName))
            return this._userThemeName;
        return pickVariant(this._iface?.get_string('color-scheme'), {dark, light});
    }

    _syncSessionMode() {
        if (Main.sessionMode.isLocked) {
            this._exitUserSession();
            this._enterLockSession();
        } else {
            this._exitLockSession();
            this._readSettings();
            this._enterUserSession();
        }
    }

    _enterLockSession() {
        if (!this._cfg?.lockScreenTheme) {
            this._exitLockSession();
            return;
        }
        if (!this._lockTheme) {
            this._lockTheme = new LockScreenTheme({
                dataDir: GLib.get_user_data_dir(),
                getVariant: () => this._activeVariant(),
                getCeremonial: () => this._cfg?.ceremonialDisplay ?? false,
            });
            this._lockTheme.enable();
        } else {
            this._lockTheme.reload();
        }
    }

    _exitLockSession() {
        this._lockTheme?.destroy();
        this._lockTheme = null;
    }

    _liquidPalette() {
        const variant = this._activeVariant();
        if (!this._variantPalettes)
            this._variantPalettes = new Map();
        if (this._variantPalettes.has(variant))
            return this._variantPalettes.get(variant);
        const docs = this._docs ?? loadDocs(this.dir.get_child('variants').get_path());
        for (const doc of docs)
            this._variantPalettes.set(doc.variant, parseLiquidPalette(doc));
        return this._variantPalettes.get(variant) ?? parseLiquidPalette(variant);
    }

    _enterUserSession() {
        if (this._userActive)
            return;
        this._userActive = true;
        this._wallpaper = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._wallpaperId = this._wallpaper.connect('changed', (_settings, key) => {
            if (key === 'picture-uri' || key === 'picture-uri-dark')
                this._syncOverviewLabels();
        });
        this._syncOverviewLabels();
        this._variantPalettes = new Map();
        this._cache = new ColourCache();
        this._cache.onInvalidate = () => {
            this._recolourAll();
            this._surfaces?.recolour();
        };
        this._icons = new Map();
        this._dashes = new Map();
        this._dockManager = null;
        this._dockManagerIds = [];

        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._scheduleSync());
        this._scaleId = St.ThemeContext.get_for_stage(global.stage)?.connect(
            'notify::scale-factor', () => this._resizeAll()) ?? 0;
        this._extStateId = Main.extensionManager.connect('extension-state-changed',
            (_m, ext) => {
                this._writer?.invalidate();
                this._scheduleSync();
                if (ext?.uuid === 'blur-my-shell@aunetx')
                    this._scheduleBackdropCheck();
                if (ext?.uuid === USER_THEME_UUID)
                    this._syncUserThemeWatcher();
            });
        this._liquid = new LiquidManager({
            getCfg: () => this._cfg,
            getPalette: () => this._liquidPalette(),
        });
        this._liquid.enable();
        this._sync();

        this._motion = new MotionEngine({
            getCfg: () => this._cfg,
            onOsdPulse: osd => this._liquid?.pulseOsd(osd),
        });
        this._motion.enable();
        this._chrome = new AtelierChrome({
            getCfg: () => this._cfg,
            getVariant: () => this._activeVariant(),
        });
        this._chrome.enable();
        this._surfaces = new SurfaceAura({
            cache: this._cache,
            getCfg: () => this._cfg,
        });
        this._surfaces.enable();

        // Light/dark following (off unless install.sh turned it on).
        this._writer = new SettingsWriter({log: m => console.warn(`[bordeaux-aura] ${m}`)});
        this._syncUserThemeWatcher();
        this._watchPanel();
        this._follower = new ThemeFollower({
            iface: this._iface,
            own: this._settings,
            schedule: (ms, fn) => {
                const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                    fn();
                    return GLib.SOURCE_REMOVE;
                });
                GLib.Source.set_name_by_id(id, '[bordeaux-aura] follow color-scheme');
                return id;
            },
            cancel: id => GLib.source_remove(id),
            apply: name => {
                const docs = (this._docs ??= loadDocs(this.dir.get_child('variants').get_path()));
                this.lastFollow = applyVariant(name, {
                    docs,
                    writer: this._writer,
                    log: m => console.warn(`[bordeaux-aura] ${m}`),
                });
                this.lastFollow.variant = name;
                this._chrome?.refresh();
                this._liquid?.recolour(false);
                this._scheduleIdleEviction();
            },
            log: m => console.warn(`[bordeaux-aura] ${m}`),
        });
        this._follower.enable();
        if (Main.layoutManager._startingUp) {
            this._startupId = Main.layoutManager.connect('startup-complete', () => {
                safeDisconnect(Main.layoutManager, this._startupId);
                this._startupId = 0;
                this._scheduleSync();
                this._scheduleBackdropCheck();
            });
        } else {
            this._scheduleBackdropCheck();
        }
    }

    _watchPanel() {
        this._unwatchPanel();
        const boxes = [Main.panel?._leftBox, Main.panel?._centerBox, Main.panel?._rightBox].filter(Boolean);
        for (const box of boxes) {
            const rec = {box, ids: [], dead: false};
            rec.ids.push(box.connect('child-added', (_b, child) => {
                if (child?.name?.startsWith?.('bordeaux-liquid-holder-'))
                    return;
                this._schedulePanelSync();
            }));
            rec.ids.push(box.connect('destroy', () => {
                rec.dead = true;
            }));
            this._panelWatchIds.push(rec);
        }
    }

    _schedulePanelSync() {
        if (!this._userActive || this._panelSyncIdleId)
            return;
        this._panelSyncIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._panelSyncIdleId = 0;
            if (!this._userActive)
                return GLib.SOURCE_REMOVE;
            this._liquid?.syncPanelChildren();
            this._chrome?.refresh();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._panelSyncIdleId, '[bordeaux-aura] panel-sync');
    }

    _unwatchPanel() {
        if (this._panelSyncIdleId) {
            GLib.source_remove(this._panelSyncIdleId);
            this._panelSyncIdleId = 0;
        }
        for (const rec of this._panelWatchIds.splice(0)) {
            if (!rec.dead) {
                for (const id of rec.ids)
                    safeDisconnect(rec.box, id);
            }
        }
    }

    _syncUserThemeWatcher() {
        safeDisconnect(this._userThemeSettings, this._userThemeId);
        this._userThemeId = 0;
        this._userThemeSettings = null;
        this._userThemeName = null;

        const ext = Main.extensionManager?.lookup?.(USER_THEME_UUID);
        if (ext?.state !== ExtensionState.ACTIVE)
            return;
        const s = this._writer?.settings(USER_THEME_SCHEMA) ?? null;
        if (!s)
            return;
        this._userThemeSettings = s;
        this._userThemeName = s.get_string('name') || null;
        this._userThemeId = s.connect('changed::name', () => {
            this._userThemeName = s.get_string('name') || null;
            this._onSetting('theme-mode');
        });
    }

    _scheduleIdleEviction() {
        if (this._releaseDocsId)
            GLib.source_remove(this._releaseDocsId);
        this._releaseDocsId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 5, () => {
            this._releaseDocsId = 0;
            this._docs = null;
            this._writer?.invalidate();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._releaseDocsId, '[bordeaux-aura] idle-evict');
    }

    _exitUserSession() {
        if (!this._userActive)
            return;
        this._userActive = false;
        safeDisconnect(this._wallpaper, this._wallpaperId);
        this._wallpaper = null;
        this._syncOverviewLabels();
        this._unwatchPanel();
        if (this._syncIdleId) {
            GLib.source_remove(this._syncIdleId);
            this._syncIdleId = 0;
        }
        this._clearDockRetry();
        safeDisconnect(this._userThemeSettings, this._userThemeId);
        this._userThemeId = 0;
        this._userThemeSettings = null;
        if (this._releaseDocsId)
            GLib.source_remove(this._releaseDocsId);
        this._releaseDocsId = 0;
        if (this._backdropCheckId)
            GLib.source_remove(this._backdropCheckId);
        this._backdropCheckId = 0;
        safeDisconnect(Main.layoutManager, this._startupId);
        this._startupId = 0;
        safeDisconnect(St.ThemeContext.get_for_stage(global.stage), this._scaleId);
        this._scaleId = 0;
        this._motion?.destroy();
        this._motion = null;
        this._liquid?.destroy();
        this._liquid = null;
        this._chrome?.destroy();
        this._chrome = null;
        this._surfaces?.destroy();
        this._surfaces = null;
        this._follower?.disable();
        this._follower = null;
        this.lastFollow = null;
        this._writer?.destroy();
        this._writer = null;
        this._token++;
        this._docs = null;
        this._variantPalettes = null;
        safeDisconnect(Main.layoutManager, this._monitorsId);
        this._monitorsId = 0;
        safeDisconnect(Main.extensionManager, this._extStateId);
        this._extStateId = 0;
        this._detach();
        this._cache?.destroy();
        this._cache = null;
        this._icons = new Map();
        this._dashes = new Map();
        releaseAuraPipeline();
    }

    // Sample a small local thumbnail only when the wallpaper or style changes.
    // No stage readback, frame callback or persistent copy of the image.
    _syncOverviewLabels() {
        const group = Main.layoutManager.overviewGroup;
        const style = 'bordeaux-bright-wallpaper';
        this._labelRead?.cancel();
        this._labelRead = null;
        group.remove_style_class_name(style);
        if (!this._wallpaper || !this._cfg.enabled)
            return;
        const dark = this._iface.get_string('color-scheme') === 'prefer-dark';
        const uri = this._wallpaper.get_string(dark ? 'picture-uri-dark' : 'picture-uri');
        if (!uri.startsWith('file://') || uri.endsWith('.xml'))
            return;

        const cancel = new Gio.Cancellable();
        this._labelRead = cancel;
        Gio.File.new_for_uri(uri).read_async(GLib.PRIORITY_LOW, cancel, (file, result) => {
            let stream;
            try {
                stream = file.read_finish(result);
            } catch {
                return; // Deleted or superseded wallpaper.
            }
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, 16, 16, false, cancel,
                (_source, res) => {
                    try {
                        const image = GdkPixbuf.Pixbuf.new_from_stream_finish(res);
                        if (!cancel.is_cancelled() && needsLabelBacking(image))
                            group.add_style_class_name(style);
                    } catch {
                        // Unknown formats retain the theme's default label styling.
                    } finally {
                        stream.close_async(GLib.PRIORITY_LOW, null, null);
                    }
                });
        });
    }

    _scheduleBackdropCheck() {
        if (this._backdropCheckId)
            GLib.source_remove(this._backdropCheckId);
        const bms = Main.extensionManager?.lookup?.('blur-my-shell@aunetx');
        if (bms?.state !== ExtensionState.ACTIVE)
            return;
        // Extension enable order is not guaranteed; let Blur my Shell finish first.
        this._backdropCheckId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            this._backdropCheckId = 0;
            const liveBms = Main.extensionManager?.lookup?.('blur-my-shell@aunetx');
            if (liveBms?.state === ExtensionState.ACTIVE &&
                !this._backdropWarned && !hasOverviewWallpaper(Main.layoutManager.overviewGroup)) {
                this._backdropWarned = true;
                Main.notify('Bordeaux GNOME',
                    'The overview wallpaper is unavailable. Check that Blur my Shell is enabled and its Overview background is on.');
            }
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._backdropCheckId, '[bordeaux-aura] overview backdrop');
    }

    disable() {
        // unlock-dialog session mode is strictly scoped to LockScreenTheme CSS loading;
        // every user-session listener, writer, motion hook, and overlay is torn down
        // on lock and here on full disable.
        safeDisconnect(Main.sessionMode, this._sessionModeId);
        this._sessionModeId = 0;
        safeDisconnect(this._settings, this._settingsId);
        this._settingsId = 0;
        safeDisconnect(this._iface, this._ifaceId);
        this._ifaceId = 0;
        this._exitLockSession();
        this._exitUserSession();
        this._userThemeName = null;
        this._icons = null;
        this._dashes = null;
        this._settings = null;
        this._iface = null;
        this._cfg = null;
        this._token++;
        this._backdropWarned = false;
    }

    _readSettings() {
        const s = this._settings;
        const sch = s.settings_schema;
        const getBool = (key, def) => sch.has_key(key) ? s.get_boolean(key) : def;
        const getInt = (key, def) => sch.has_key(key) ? s.get_int(key) : def;
        let mode = s.get_string('theme-mode');
        if (mode === 'auto')
            mode = this._iface.get_string('color-scheme') === 'prefer-dark' ? 'dark' : 'light'; // as Dark Style
        this._cfg = {
            enabled: s.get_boolean('enabled'),
            intensity: s.get_int('intensity'),
            hoverBoost: s.get_double('hover-boost'),
            onlyOnHover: s.get_boolean('only-on-hover'),
            blur: s.get_int('blur-radius'),
            accent: Colour.parseHex(s.get_string('accent')) ?? Colour.parseHex('#9E2A47'),
            mode,
            thickAnimations: s.get_boolean('thick-animations'),
            animationProfile: s.get_string('animation-profile'),
            fixTiledResizeGap: s.get_boolean('fix-tiled-resize-gap'),
            specularBevels: s.get_boolean('specular-bevels'),
            liveReadouts: s.get_boolean('live-readouts'),
            appGridAura: s.get_boolean('app-grid-aura'),
            altTabAura: s.get_boolean('alt-tab-aura'),
            lockScreenTheme: s.get_boolean('lock-screen-theme'),
            ceremonialDisplay: s.get_boolean('ceremonial-display'),
            liquidSurfaces: getBool('liquid-surfaces', true),
            liquidNotches: getBool('liquid-notches', true),
            liquidPour: getBool('liquid-pour', true),
            liquidRipples: getBool('liquid-ripples', true),
            liquidAmbient: getBool('liquid-ambient', false),
            liquidIntensity: getInt('liquid-intensity', 70),
            shaderAura: getBool('shader-aura', true),
        };
    }

    _onSetting(key) {
        const wasEnabled = this._cfg.enabled;
        this._readSettings();
        if (Main.sessionMode.isLocked) {
            if (this._cfg.lockScreenTheme)
                this._enterLockSession();
            else
                this._exitLockSession();
            return;
        }
        if (key === 'theme-mode' || key === 'enabled')
            this._syncOverviewLabels();
        if (key === 'enabled' || wasEnabled !== this._cfg.enabled)
            this._sync();
        this._chrome?.refresh();
        this._liquid?.refresh();
        this._liquid?.recolour(false);
        this._surfaces?.refresh();
        // Restyle from cached colours, no pixbuf work.
        for (const rec of this._icons?.values() ?? []) {
            if (rec.colour === undefined)
                continue;
            this._style(rec);
            this._updateState(rec, false);
        }
        this._surfaces?.recolour();
    }

    // ---- dock discovery -------------------------------------------------

    _clearDockRetry() {
        if (this._dockRetryId) {
            GLib.source_remove(this._dockRetryId);
            this._dockRetryId = 0;
        }
    }

    _scheduleSync() {
        if (!this._userActive || this._syncIdleId)
            return;
        this._syncIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._syncIdleId = 0;
            if (this._userActive)
                this._sync();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._syncIdleId, '[bordeaux-aura] dock-sync');
    }

    async _sync() {
        const token = ++this._token;
        if (!this._cfg.enabled) {
            this._clearDockRetry();
            this._detach();
            return;
        }
        let manager = null;
        for (const uuid of DOCK_UUIDS) {
            const ext = Main.extensionManager.lookup(uuid);
            if (ext?.state !== ExtensionState.ACTIVE || !ext.dir)
                continue;
            try {
                // Same URI as the shell's own import, so this returns the
                // already-loaded module and its live `dockManager` binding.
                const mod = await import(ext.dir.get_child('extension.js').get_uri());
                const candidate = mod.dockManager ?? null;
                manager = candidate && (candidate._allDocks !== undefined || typeof candidate.connect === 'function')
                    ? candidate : null;
            } catch (e) {
                console.debug(`[bordeaux-aura] dock lookup (${uuid}): ${e.message}`);
                manager = null;
            }
            if (manager)
                break;
        }
        if (!this._userActive || token !== this._token)
            return;
        if (manager)
            this._clearDockRetry();
        if (manager === this._dockManager) {
            this._scanDocks();
            return;
        }
        this._detach();
        if (!manager) {
            this._scanDocks();
            if (!this._dockRetryId &&
                DOCK_UUIDS.some(uuid => Main.extensionManager?.lookup?.(uuid)?.state === ExtensionState.ACTIVE)) {
                this._dockRetryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                    this._dockRetryId = 0;
                    if (this._userActive)
                        this._sync();
                    return GLib.SOURCE_REMOVE;
                });
                GLib.Source.set_name_by_id(this._dockRetryId, '[bordeaux-aura] dock-retry');
            }
            return;
        }
        this._dockManager = manager;
        this._dockManagerIds = [manager.connect('toggled', () => this._scanDocks())];
        this._scanDocks();
    }

    _detach() {
        for (const id of this._dockManagerIds)
            safeDisconnect(this._dockManager, id);
        this._dockManagerIds = [];
        this._dockManager = null;
        for (const dash of [...this._dashes.keys()])
            this._unhookDash(dash);
        for (const appIcon of [...this._icons.keys()])
            this._unhookIcon(appIcon);
    }

    _scanDocks() {
        const dashes = this._dockManager
            ? (this._dockManager._allDocks ?? []).map(dock => dock?.dash)
            : [Main.overview?.dash];
        const live = new Set();
        for (const dash of dashes) {
            if (!dash?._box)
                continue;
            live.add(dash);
            if (!this._dashes.has(dash))
                this._hookDash(dash);
        }
        for (const dash of [...this._dashes.keys()]) {
            if (!live.has(dash))
                this._unhookDash(dash);
        }
        this._liquid?.syncDocks(live);
    }

    _hookDash(dash) {
        const box = dash._box;
        const rec = {box, boxDead: false, ids: [], boxIds: []};
        rec.boxIds.push(box.connect('child-added', (_b, item) => this._hookItem(item)));
        rec.boxIds.push(box.connect('destroy', () => {
            rec.boxDead = true;
            this._unhookDash(dash);
            if (this._userActive) {
                this._liquid?.syncDocks(new Set(this._dashes?.keys() ?? []));
                this._scheduleSync();
            }
        }));
        if (dash.connect) {
            try {
                rec.ids.push(dash.connect('icon-size-changed', () => this._resizeAll()));
            } catch {
                // Older dash without the signal; sizes refresh on rebuild.
            }
        }
        this._dashes.set(dash, rec);
        for (const item of box.get_children())
            this._hookItem(item);
    }

    _unhookDash(dash) {
        const rec = this._dashes?.get(dash);
        if (!rec)
            return;
        this._dashes.delete(dash);
        if (!rec.boxDead) {
            for (const id of rec.boxIds)
                safeDisconnect(rec.box, id);
            try {
                for (const item of rec.box?.get_children?.() ?? []) {
                    if (item?.child)
                        this._unhookIcon(item.child);
                }
            } catch {
                // Container is already destroying its children.
            }
            for (const id of rec.ids)
                safeDisconnect(dash, id);
        }
        rec.boxIds.length = 0;
        rec.ids.length = 0;
    }

    // ---- per icon -------------------------------------------------------

    _hookItem(item) {
        // item is the dock's DashItemContainer (BinLayout, one child: the
        // AppIcon). The glow goes in at index 0 of the item, below the icon.
        // Not inside _iconContainer: the dock indexes its children
        // ([0] icon, [1] dot) and restyles them in backlit mode.
        const appIcon = item?.child;
        if (!appIcon?.app || !appIcon._iconContainer || !this._icons ||
            this._icons.has(appIcon))
            return;

        const glow = new St.Widget({
            name: 'bordeaux-aura',
            reactive: false,
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
        });
        item.insert_child_at_index(glow, 0);

        const rec = {appIcon, glow, auraEffect: null, ids: [], colour: undefined, peak: 0, dead: false, actorGone: false};
        const upd = () => this._updateState(rec, true);
        for (const sig of ['notify::hover', 'notify::focused', 'notify::running', 'notify::pressed']) {
            try {
                rec.ids.push(appIcon.connect(sig, upd));
            } catch {
                // Property missing on this icon type.
            }
        }
        rec.ids.push(appIcon.connect('destroy', () => {
            rec.dead = true;
            rec.actorGone = true;
            this._unhookIcon(appIcon);
        }));
        this._icons.set(appIcon, rec);
        this._requestColour(rec);
    }

    _unhookIcon(appIcon) {
        const rec = this._icons?.get(appIcon);
        if (!rec)
            return;
        this._icons.delete(appIcon);
        rec.dead = true;
        if (!rec.actorGone) {
            for (const id of rec.ids)
                safeDisconnect(appIcon, id);
            const actor = appIcon.icon;
            if (actor) {
                actor.remove_all_transitions?.();
                actor.set_scale?.(1, 1);
            }
        }
        if (rec.auraEffect) {
            rec.auraEffect.release();
            try {
                if (rec.auraEffect.get_actor?.() === rec.glow)
                    rec.glow?.remove_effect?.(rec.auraEffect);
            } catch {
                // Glow already destroyed.
            }
            rec.auraEffect = null;
        }
        if (rec.glow?.get_parent?.())
            rec.glow.destroy();
        rec.glow = null;
    }

    _requestColour(rec) {
        this._cache.request(rec.appIcon.app, colour => {
            if (rec.dead)
                return;
            rec.colour = colour;
            this._style(rec);
            this._updateState(rec, false);
        }, rec);
    }

    _recolourAll() {
        if (!this._icons)
            return;
        for (const rec of this._icons.values())
            this._requestColour(rec);
    }

    _resizeAll() {
        for (const rec of this._icons.values()) {
            if (rec.colour !== undefined)
                this._style(rec);
        }
    }

    _style(rec) {
        const cfg = this._cfg;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const size = rec.appIcon.icon?.iconSize || REF_ICON;
        const pxSize = size * sf;
        const k = pxSize / REF_ICON;
        const aura = Colour.auraColour(rec.colour, cfg.accent, cfg.mode);
        rec.base = aura.alpha;
        // Paint the style once at the strongest state; states only move
        // the actor's opacity, so St never re-renders the shadow.
        rec.peak = Colour.stateAlpha(aura.alpha, {
            ...this._stateCfg(), onlyOnHover: false, hover: true, focused: true,
        });
        if (cfg.shaderAura) {
            const d = Math.max(8, Math.round(pxSize * 0.85));
            const halo = Math.min(Math.round(14 * sf), Math.round(pxSize * 0.28 * k));
            rec.glow.set_style(null);
            rec.glow.set_size(d, d);
            rec.glow.translation_y = Math.round(2 * k);
            if (!rec.auraEffect) {
                rec.auraEffect = new AuraGlowEffect({paintActor: false});
                rec.glow.add_effect(rec.auraEffect);
            }
            rec.auraEffect.setParams({
                r: aura.r,
                g: aura.g,
                b: aura.b,
                alpha: rec.peak,
                spread: Math.min(1, cfg.blur / 48),
                halo,
            });
            return;
        }
        if (rec.auraEffect) {
            rec.auraEffect.release();
            if (rec.auraEffect.get_actor?.() === rec.glow)
                rec.glow.remove_effect(rec.auraEffect);
            rec.auraEffect = null;
        }
        const d = Math.max(4, Math.round(pxSize * 0.55));
        const rgba = `rgba(${aura.r},${aura.g},${aura.b},${rec.peak.toFixed(3)})`;
        rec.glow.set_size(d, d);
        rec.glow.translation_y = Math.round(2 * k);
        rec.glow.set_style(
            `background-color: ${rgba}; border-radius: ${Math.ceil(d / 2)}px;` +
            ` box-shadow: 0 0 ${Math.round(cfg.blur * k)}px ${Math.round(12 * k)}px ${rgba};`);
    }

    _stateCfg() {
        const {intensity, hoverBoost, onlyOnHover} = this._cfg;
        return {intensity, hoverBoost, onlyOnHover};
    }

    _updateState(rec, animate) {
        if (rec.dead || rec.colour === undefined)
            return;
        const icon = rec.appIcon;
        const a = Colour.stateAlpha(rec.base, {
            ...this._stateCfg(),
            hover: !!icon.hover,
            focused: !!icon.focused,
            running: icon.running ?? true,
            pressed: !!icon.pressed,
        });
        const opacity = rec.peak > 0 ? Math.round(255 * Math.min(1, a / rec.peak)) : 0;
        if (!animate) {
            rec.glow.remove_all_transitions();
            rec.glow.opacity = opacity;
        } else {
            rec.glow.ease({
                opacity,
                duration: EASE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        }
        const actor = icon.icon;
        if (actor) {
            if (!this._cfg.thickAnimations || !St.Settings.get().enable_animations) {
                actor.remove_all_transitions?.();
                actor.set_scale?.(1, 1);
            } else {
                const t = motionTimings(this._cfg.animationProfile);
                actor.set_pivot_point?.(0.5, 0.5);
                const scale = icon.pressed ? t.liftPress : (icon.hover ? t.liftHover : 1.0);
                if (!animate) {
                    actor.remove_all_transitions?.();
                    actor.set_scale?.(scale, scale);
                } else {
                    actor.ease?.({
                        scale_x: scale,
                        scale_y: scale,
                        duration: t.dockLift,
                        mode: clutterModeFor(Clutter, t.liftMode),
                    });
                }
            }
        }
    }
}
