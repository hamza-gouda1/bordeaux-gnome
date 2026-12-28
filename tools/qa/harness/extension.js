// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// QA harness for tools/shell_qa.py. It only runs inside the private headless
// shell that script starts (BXQA_PRIVATE=1): it opens each surface of the shell
// in turn, saves a full-screen PNG per scene into $BXQA_OUT and writes
// metrics.json with geometry the script checks (top-bar font size, dock slab
// margins, ellipsized labels, aura glow boxes, CPU ticks). It never activates
// a toggle or menu item, so nothing is switched even on the mock services.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';
import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';
import * as WorkspaceSwitcherPopup from 'resource:///org/gnome/shell/ui/workspaceSwitcherPopup.js';

import {FrameTracer, allocSize, driverOf, pacerFpsOf, r2, r3, stageRect} from './trace.js';

Gio._promisify(Shell.Screenshot.prototype, 'screenshot');

const OUT = GLib.getenv('BXQA_OUT');
const WANT = new Set((GLib.getenv('BXQA_SCENES') || 'all').split(','));
const APPS = (GLib.getenv('BXQA_APPS') || '').split(',').filter(Boolean);
const DOCK_UUID = 'ubuntu-dock@ubuntu.com';
const AURA_UUID = 'bordeaux-aura@hamza-gouda';
const FOCUS_UUID = 'focus-keys@hamza-gouda';
const TUF_UUID = 'tuf-control-quick@hamza-gouda';

const _timers = new Set();
const sleep = ms => new Promise(r => {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        _timers.delete(id);
        r();
        return GLib.SOURCE_REMOVE;
    });
    _timers.add(id);
});
const want = s => WANT.has('all') || WANT.has(s);

function rect(actor) {
    if (!actor)
        return null;
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    return {x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h)};
}

function fontPx(actor) {
    const fd = actor.get_theme_node().get_font();
    const size = fd.get_size() / Pango.SCALE;
    if (fd.get_size_is_absolute())
        return size;
    const dpi = Clutter.Settings.get_default().font_dpi / 1024;
    return Math.round(size * dpi / 72 * 10) / 10;
}

function* walk(actor) {
    yield actor;
    for (const c of actor.get_children())
        yield* walk(c);
}

// Visible labels whose text St had to cut with an ellipsis, plus the smallest font.
function labels(root) {
    const cut = [], sizes = [];
    if (!root)
        return {cut, minPx: null};
    for (const a of walk(root)) {
        if (!(a instanceof St.Label) || !a.is_mapped() || !a.text || !a.width || !a.height)
            continue;
        const px = fontPx(a);
        sizes.push(px);
        if (a.clutter_text.get_layout().is_ellipsized()) {
            let grid = false;
            for (let p = a.get_parent(); p && !grid; p = p.get_parent())
                grid = !!p.has_style_class_name?.('overview-tile') || !!p.has_style_class_name?.('app-well-app');
            cut.push({text: a.text, px, cls: a.get_style_class_name() ?? '', box: rect(a), grid});
        }
    }
    return {cut, minPx: sizes.length ? Math.min(...sizes) : null};
}

export default class QaHarness {
    enable() {
        if (GLib.getenv('BXQA_PRIVATE') !== '1' || !OUT)
            return;
        // The shell re-enables extensions after one enabled before them is cycled;
        // the run must not start over (it would truncate the log and the metrics).
        if (this._started)
            return;
        this._started = true;
        this._aborted = false;
        this._finished = false;
        this._logClosed = false;
        this.metrics = {scenes: [], errors: [], activeButtons: {}};
        this._logf = Gio.File.new_for_path(`${OUT}/harness.log`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        this.run().catch(e => this.fail(e)).finally(() => this.finish());
    }

    _cleanupHarness() {
        for (const id of _timers)
            GLib.Source.remove(id);
        _timers.clear();
        this._ptr = null;
        this._kbd = null;
        if (this._logf && !this._logClosed) {
            this._logClosed = true;
            try {
                this._logf.close(null);
            } catch {}
        }
    }

    disable() {
        if (this._started && !this._finished)
            return;
        this._aborted = true;
        this._cleanupHarness();
    }

    log(msg) {
        if (!this._logf || this._logClosed)
            return;
        try {
            this._logf.write_all(`${(GLib.get_monotonic_time() / 1e6).toFixed(1)} ${msg}\n`, null);
        } catch {}
    }

    fail(e) {
        this.log(`ERROR ${e}\n${e?.stack ?? ''}`);
        this.metrics.errors.push(`${e}`);
    }

    finish() {
        if (this._finished)
            return;
        this._finished = true;
        GLib.file_set_contents(`${OUT}/metrics.json`, JSON.stringify(this.metrics, null, 1));
        this._cleanupHarness();
        GLib.file_set_contents(`${OUT}/DONE`, 'ok');
    }

    async shot(name, root = null) {
        await sleep(150);
        const f = Gio.File.new_for_path(`${OUT}/${name}.png`);
        const s = f.replace(null, false, Gio.FileCreateFlags.NONE, null);
        try {
            await new Shell.Screenshot().screenshot(false, s);
        } finally {
            s.close(null);
        }
        const entry = {name, labels: labels(root), box: root ? rect(root) : null};
        this.metrics.scenes.push(entry);
        this.log(`shot ${name}`);
        return entry;
    }

    async scene(name, fn) {
        if (!want(name))
            return;
        this.log(`scene ${name}`);
        try {
            await fn();
        } catch (e) {
            this.fail(new Error(`${name}: ${e}\n${e.stack}`));
        }
    }

    // ---- input ---------------------------------------------------------------
    get pointer() {
        if (!this._ptr) {
            const seat = Clutter.get_default_backend().get_default_seat();
            this._ptr = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            this._kbd = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        }
        return this._ptr;
    }

    async moveTo(x, y, steps = 6) {
        const [cx, cy] = global.get_pointer();
        for (let i = 1; i <= steps; i++) {
            this.pointer.notify_absolute_motion(GLib.get_monotonic_time(),
                cx + (x - cx) * i / steps, cy + (y - cy) * i / steps);
            await sleep(16);
        }
    }

    async key(keyval) {
        void this.pointer;
        this._kbd.notify_keyval(GLib.get_monotonic_time(), keyval, Clutter.KeyState.PRESSED);
        await sleep(30);
        this._kbd.notify_keyval(GLib.get_monotonic_time(), keyval, Clutter.KeyState.RELEASED);
        await sleep(200);
    }

    // A real key combination through the virtual keyboard, e.g. Control+F9.
    async combo(mods, keyval) {
        void this.pointer;
        const t = () => GLib.get_monotonic_time();
        for (const m of mods)
            this._kbd.notify_keyval(t(), m, Clutter.KeyState.PRESSED);
        await sleep(30);
        this._kbd.notify_keyval(t(), keyval, Clutter.KeyState.PRESSED);
        await sleep(30);
        this._kbd.notify_keyval(t(), keyval, Clutter.KeyState.RELEASED);
        for (const m of [...mods].reverse())
            this._kbd.notify_keyval(t(), m, Clutter.KeyState.RELEASED);
        await sleep(200);
    }

    // ---- dock ----------------------------------------------------------------
    async dock() {
        const ext = Main.extensionManager.lookup(DOCK_UUID);
        if (!ext?.dir)
            return null;
        const mod = await import(ext.dir.get_child('extension.js').get_uri());
        return mod.dockManager?._allDocks?.[0] ?? null;
    }

    dockItems(dock) {
        return dock.dash._box.get_children().filter(c => c.child?.app && c.child.icon);
    }

    measureDock(dock) {
        const dash = dock.dash;
        const bg = rect(dash._background);
        const items = this.dockItems(dock);
        const icons = items.map(i => rect(i.child.icon._iconBin ?? i.child.icon));
        const showApps = rect(dash._showAppsIcon?.icon?._iconBin ?? dash._showAppsIcon);
        const all = [...icons, showApps].filter(Boolean);
        const node = dash._background.get_theme_node();
        const out = {
            background: bg,
            radius: node.get_border_radius(St.Corner.TOPLEFT),
            scrollView: rect(dash._scrollView),
            icons, showApps,
            apps: items.map(i => i.child.app.get_id()),
            running: items.map(i => i.child.app.state === Shell.AppState.RUNNING),
        };
        if (bg && all.length) {
            const left = Math.min(...all.map(r => r.x)), right = Math.max(...all.map(r => r.x + r.w));
            const top = Math.min(...all.map(r => r.y)), bottom = Math.max(...all.map(r => r.y + r.h));
            out.margins = {left: left - bg.x, right: bg.x + bg.w - right, top: top - bg.y,
                bottom: bg.y + bg.h - bottom};
            out.centreOffsets = all.map(r => Math.round((r.x + r.w / 2) - (bg.x + bg.w / 2)));
        }
        out.aura = items.map(i => {
            const g = i.get_children().find(c => c.name === 'bordeaux-aura');
            const eff = g?.get_effects?.().find(e => Number.isFinite(e._halo));
            return g ? {
                box: rect(g),
                opacity: g.opacity,
                style: g.get_style(),
                haloPx: eff ? eff._halo : 0,
            } : null;
        });
        return out;
    }

    // ---- scenes --------------------------------------------------------------
    async run() {
        // D-Bus activated apps (Files, Terminal, portals) need the display.
        await new Promise(resolve => Gio.DBus.session.call('org.freedesktop.DBus',
            '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'UpdateActivationEnvironment',
            new GLib.Variant('(a{ss})', [{
                WAYLAND_DISPLAY: GLib.getenv('BXQA_WAYLAND') ?? 'wayland-0',
                XDG_CURRENT_DESKTOP: GLib.getenv('XDG_CURRENT_DESKTOP') ?? 'GNOME',
                XDG_SESSION_TYPE: 'wayland',
            }]), null, Gio.DBusCallFlags.NONE, 3000, null, (conn, res) => {
                try {
                    conn.call_finish(res);
                } catch (e) {
                    this.log(`UpdateActivationEnvironment: ${e}`);
                }
                resolve();
            }));
        if (Main.layoutManager._startingUp) {
            await new Promise(resolve => {
                let done = false;
                let sigId = 0;
                let timerId = 0;
                const finish = () => {
                    if (done)
                        return;
                    done = true;
                    if (sigId) {
                        Main.layoutManager.disconnect(sigId);
                        sigId = 0;
                    }
                    if (timerId) {
                        _timers.delete(timerId);
                        GLib.Source.remove(timerId);
                        timerId = 0;
                    }
                    resolve();
                };
                sigId = Main.layoutManager.connect('startup-complete', finish);
                timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 15000, () => {
                    timerId = 0;
                    this.log('startup-complete timeout after 15s');
                    finish();
                    return GLib.SOURCE_REMOVE;
                });
                _timers.add(timerId);
            });
        }
        this.metrics.startupOverviewVisible = Boolean(Main.overview?.visible);
        this.metrics.startupHasOverview = Boolean(Main.sessionMode?.hasOverview);
        Main.overview.hide();
        await sleep(2500);
        await this.moveTo(1500, 700, 1);
        this.metrics.monitor = rect(Main.layoutManager.primaryMonitor ? global.stage : null);
        this.metrics.extensions = Object.fromEntries(Main.extensionManager.getUuids()
            .map(u => [u, Main.extensionManager.lookup(u)?.state]));

        await this.openWindows();
        let dock = await this.dock();

        await this.scene('desktop', async () => {
            dock?._show();
            await sleep(1200);
            await this.shot('desktop', Main.panel);
            this.metrics.panel = this.measurePanel();
            if (dock)
                this.metrics.dock = this.measureDock(dock);
        });

        await this.scene('dock', async () => {
            if (!dock)
                throw new Error('no dock');
            dock._show();
            await sleep(600);
            const items = this.dockItems(dock);
            const target = items.find(i => i.child.app.state === Shell.AppState.RUNNING) ?? items[0];
            const r = rect(target.child.icon);
            await this.moveTo(r.x + r.w / 2, r.y + r.h / 2, 10);
            await sleep(1600);
            const e = await this.shot('dock-hover', dock);
            this.metrics.dockHover = this.measureDock(dock);
            const label = dock.dash._labelShowing !== undefined
                ? Main.uiGroup.get_children().find(c => c.has_style_class_name?.('dash-label') && c.visible)
                : null;
            e.tooltip = label ? {box: rect(label), px: fontPx(label)} : null;
            if (dock.dash._showAppsIcon) {
                const sr = rect(dock.dash._showAppsIcon.icon ?? dock.dash._showAppsIcon);
                if (sr) {
                    await this.moveTo(sr.x + sr.w / 2, sr.y + sr.h / 2, 10);
                    await sleep(900);
                    await this.shot('dock-hover-bottom', dock);
                }
            }
            const leftBtn = Main.panel._leftBox?.get_children?.()
                .map(c => c.child ?? c)
                .find(b => b?.visible && b?.has_style_class_name?.('panel-button'));
            if (leftBtn) {
                const lr = rect(leftBtn);
                if (lr) {
                    await this.moveTo(lr.x + lr.w / 2, lr.y + lr.h / 2, 10);
                    await sleep(700);
                    await this.shot('panel-edge-hover', Main.panel);
                }
            }
            await this.moveTo(r.x + r.w / 2, r.y + r.h / 2, 6);
            await sleep(400);
            target.child.popupMenu();
            await sleep(900);
            await this.shot('dock-menu', target.child._menu?.actor);
            target.child._menu?.close();
            await sleep(400);
            await this.moveTo(1500, 700);
            await sleep(400);
            dock.dash._updateNumberOverlay?.();
            dock.dash.toggleNumberOverlay?.(true);
            await sleep(350);
            await this.shot('dock-numbers', dock);
            const dockBg = rect(dock._dash?._background ?? dock.dash?._background);
            const numLabels = [...walk(dock)].filter(a =>
                a.has_style_class_name?.('number-overlay') && a.is_mapped?.());
            const numBoxes = numLabels.map(a => rect(a)).filter(Boolean);
            const overflowPx = dockBg && numBoxes.length
                ? Math.max(0, ...numBoxes.map(b => Math.max(
                    dockBg.x - b.x,
                    (b.x + b.w) - (dockBg.x + dockBg.w),
                    dockBg.y - b.y,
                    (b.y + b.h) - (dockBg.y + dockBg.h)
                )))
                : null;
            this.metrics.dockNumberOverlay = {
                count: numBoxes.length,
                maxWidth: numBoxes.length ? Math.max(...numBoxes.map(b => b.w)) : 0,
                maxHeight: numBoxes.length ? Math.max(...numBoxes.map(b => b.h)) : 0,
                overflowPx,
                boxes: numBoxes,
            };
            dock.dash.toggleNumberOverlay?.(false);
            await sleep(200);

            // Reproduce autohide dock offscreen-FBO rebuild: hide off-monitor,
            // trigger a redraw while the background slab is still off-monitor
            // (including slide-x = 0.009 so #dash is painted into its FBO at
            // the monitor edge), then slide in without forcing a redraw.
            {
                const bg = dock.dash._background;
                const slider = dock._slider;
                const aura = Main.extensionManager.lookup(AURA_UUID)?.stateObj;
                if (bg && slider) {
                    dock._show();
                    await sleep(250);
                    slider.remove_all_transitions?.();
                    slider.slide_x = 0;
                    await sleep(250);
                    const hiddenBg = rect(bg);
                    const firstItem = this.dockItems(dock)[0];
                    const glow = firstItem?.get_children?.().find(c => c.name === 'bordeaux-aura') ?? null;
                    const origGlowOpacity = glow ? glow.opacity : null;
                    if (glow)
                        glow.opacity = origGlowOpacity === 255 ? 250 : 255;
                    dock.dash.queue_redraw();
                    await sleep(200);
                    slider.slide_x = 0.009;
                    dock.dash.queue_redraw();
                    await sleep(250);
                    const edgeBg = rect(bg);
                    if (glow && origGlowOpacity !== null)
                        glow.opacity = origGlowOpacity;
                    slider.remove_all_transitions?.();
                    slider.slide_x = 1;
                    await sleep(350);
                    await this.shot('dock-autohide-reveal', dock);
                    const revealedBg = rect(bg);
                    const revealItems = this.dockItems(dock);
                    const revealIcons = revealItems
                        .map(i => rect(i.child.icon._iconBin ?? i.child.icon))
                        .filter(Boolean);
                    const revealShowApps = rect(
                        dock.dash._showAppsIcon?.icon?._iconBin ?? dock.dash._showAppsIcon);
                    const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
                    const slabMargin = Math.round(14 * sf);
                    this.metrics.dockAutohideSlab = {
                        hiddenBg,
                        edgeBg,
                        revealedBg,
                        offMonitor: Boolean(hiddenBg && hiddenBg.x + hiddenBg.w <= 0),
                        edgeSlabOffMonitor: Boolean(edgeBg && edgeBg.x + edgeBg.w + slabMargin <= 0),
                        icons: [...revealIcons, ...(revealShowApps ? [revealShowApps] : [])],
                        hasLiquidHost: Boolean(bg.has_style_class_name?.('bordeaux-liquid-host')),
                        hasLiquidSlab: Boolean(aura?._liquid?._slabs?.has(bg)),
                        dashOffscreenRedirect:
                            dock.dash.offscreen_redirect === Clutter.OffscreenRedirect.ALWAYS,
                    };
                    dock._show();
                    await sleep(200);
                }
            }

            // Simulate GNOME Shell rebasing Ubuntu Dock after another extension disables/re-enables:
            // stateObj.disable()/enable() run directly without emitting extension-state-changed.
            const prevDock = dock;
            const dockExt = Main.extensionManager.lookup(DOCK_UUID);
            const aura = Main.extensionManager.lookup(AURA_UUID)?.stateObj;
            if (dockExt?.stateObj?.disable && dockExt?.stateObj?.enable) {
                dockExt.stateObj.disable();
                await dockExt.stateObj.enable();
                await sleep(450);
                dock = await this.dock();
                const bg = dock?.dash?._background ?? null;
                this.metrics.dockRebaseRecovery = {
                    rebuilt: Boolean(dock && dock !== prevDock),
                    hasLiquidHost: Boolean(bg?.has_style_class_name?.('bordeaux-liquid-host')),
                    hasLiquidSlab: Boolean(bg && aura?._liquid?._slabs?.has(bg)),
                    hasDashHook: Boolean(dock?.dash && aura?._dashes?.has(dock.dash)),
                    iconAuraCount: aura?._icons?.size ?? 0,
                };
            }
        });

        await this.scene('left-menu-dock', async () => {
            const liveDock = (await this.dock()) ?? dock;
            if (!liveDock)
                throw new Error('no dock');
            const aura = Main.extensionManager.lookup(AURA_UUID)?.stateObj;
            const leftRec = aura?._liquid?._notches?.get('left') ?? null;

            const directUiChild = actor => {
                for (let a = actor; a; a = a.get_parent?.()) {
                    if (a.get_parent?.() === Main.uiGroup)
                        return a;
                }
                return null;
            };
            const uiOrder = (menuActor = null, extra = null) => {
                const children = Main.uiGroup.get_children();
                const dockTop = directUiChild(liveDock);
                const menuTop = menuActor ? directUiChild(menuActor) : null;
                const extraTop = extra ? directUiChild(extra) : null;
                return {
                    dockIdx: dockTop ? children.indexOf(dockTop) : -1,
                    panelIdx: children.indexOf(Main.layoutManager.panelBox),
                    menuIdx: menuTop ? children.indexOf(menuTop) : -1,
                    topWindowGroupIdx: children.indexOf(global.top_window_group),
                    modalDialogGroupIdx: children.indexOf(Main.layoutManager.modalDialogGroup),
                    screenshotUIGroupIdx: children.indexOf(Main.layoutManager.screenshotUIGroup),
                    keyboardBoxIdx: children.indexOf(Main.layoutManager.keyboardBox),
                    screenShieldGroupIdx: children.indexOf(Main.layoutManager.screenShieldGroup),
                    extraIdx: extraTop ? children.indexOf(extraTop) : -1,
                };
            };
            const waitIdle = async (cond, timeoutMs = 2500) => {
                const deadline = GLib.get_monotonic_time() + timeoutMs * 1000;
                while (GLib.get_monotonic_time() < deadline) {
                    if (cond())
                        return true;
                    await sleep(100);
                }
                return cond();
            };
            const intersect = (a, b) => {
                if (!a || !b)
                    return null;
                const x1 = Math.max(a.x, b.x);
                const y1 = Math.max(a.y, b.y);
                const x2 = Math.min(a.x + a.w, b.x + b.w);
                const y2 = Math.min(a.y + a.h, b.y + b.h);
                if (x2 <= x1 || y2 <= y1)
                    return null;
                return {x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1)};
            };

            const btn = new PanelMenu.Button(0.0, 'BordeauxQaLeftMenu', false);
            btn.add_child(new St.Label({
                text: 'QA Left',
                y_align: Clutter.ActorAlign.CENTER,
            }));
            // Align menu's left edge with the button's left edge so it directly covers
            // the left Ubuntu Dock icons (matching real top-left panel popovers like Espial).
            btn.menu._boxPointer?.setSourceAlignment?.(0.0);
            const content = new St.BoxLayout({
                vertical: true,
                width: 380,
                style: 'padding: 0;',
            });
            content.add_child(new St.Label({
                text: 'Left Notch Stack Test',
                style: 'font-size: 16px; font-weight: 600; padding: 16px 16px 12px 16px;',
            }));
            // Transparent interior overlapping the left Ubuntu Dock icons so pixel occlusion
            // compares unobstructed poured glass over the dock against clean glass beside it.
            const glassProbe = new St.Widget({
                x_expand: true,
                height: 720,
            });
            content.add_child(glassProbe);
            content.add_child(new St.Label({
                text: 'Bottom edge anchor',
                style: 'font-size: 14px; padding: 12px 16px 16px 16px;',
            }));
            const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
            item.actor.style = 'padding: 0; background-color: transparent;';
            item.add_child(content);
            btn.menu.addMenuItem(item);

            try {
                Main.panel.addToStatusArea('bxqa-left-menu', btn, 0, 'left');
                if (Main.panel._leftBox && btn.menu._boxPointer) {
                    btn.menu._boxPointer.setSourceAlignment?.(0.0);
                    btn.menu._boxPointer.setPosition?.(Main.panel._leftBox, 0.0);
                }
                Main.overview.show();
                await sleep(1800);
                liveDock._show();
                await sleep(400);
                await waitIdle(() => !leftRec?.surface?.hasPourBody, 2000);

                const beforeOpen = uiOrder(btn.menu.actor);
                const dockBg = rect(liveDock.dash._background);
                const dockIcons = this.dockItems(liveDock)
                    .map(i => rect(i.child.icon._iconBin ?? i.child.icon))
                    .filter(Boolean);

                btn.menu.open(true);
                await sleep(1500);

                const whileOpen = uiOrder(btn.menu.actor);
                const menuBox = rect(btn.menu.box);
                const probeBox = rect(glassProbe);
                let iconUnion = null;
                let overlappedIconCount = 0;
                for (const ir of dockIcons) {
                    const hit = intersect(ir, probeBox);
                    if (!hit)
                        continue;
                    overlappedIconCount++;
                    iconUnion = iconUnion ? {
                        x1: Math.min(iconUnion.x1, ir.x),
                        y1: Math.min(iconUnion.y1, ir.y),
                        x2: Math.max(iconUnion.x2, ir.x + ir.w),
                        y2: Math.max(iconUnion.y2, ir.y + ir.h),
                    } : {x1: ir.x, y1: ir.y, x2: ir.x + ir.w, y2: ir.y + ir.h};
                }
                const iconUnionRect = iconUnion ? {
                    x: iconUnion.x1,
                    y: iconUnion.y1,
                    w: iconUnion.x2 - iconUnion.x1,
                    h: iconUnion.y2 - iconUnion.y1,
                } : null;
                const insetMenu = menuBox ? {
                    x: menuBox.x + 10,
                    y: menuBox.y + 10,
                    w: Math.max(0, menuBox.w - 20),
                    h: Math.max(0, menuBox.h - 20),
                } : null;
                const overlapBox = intersect(intersect(insetMenu, probeBox), iconUnionRect);
                let cleanBox = null;
                if (overlapBox && insetMenu && dockBg) {
                    const minX = insetMenu.x;
                    const maxX = insetMenu.x + insetMenu.w - overlapBox.w;
                    const wantX = Math.max(dockBg.x + dockBg.w + 40, insetMenu.x + 120);
                    const cx = Math.max(minX, Math.min(maxX, wantX));
                    cleanBox = {x: Math.round(cx), y: overlapBox.y, w: overlapBox.w, h: overlapBox.h};
                }

                const shotEntry = await this.shot('left-menu-dock', btn.menu.box);
                shotEntry.box = menuBox;

                const dummyChrome = new St.Widget({name: 'bxqa-dummy-chrome', width: 1, height: 1});
                let midPourChrome = null;
                try {
                    Main.layoutManager.addChrome(dummyChrome);
                    await sleep(250);
                    midPourChrome = uiOrder(btn.menu.actor, dummyChrome);
                } finally {
                    Main.layoutManager.removeChrome(dummyChrome);
                    dummyChrome.destroy();
                }

                btn.menu.close(true);
                await waitIdle(() => !btn.menu.isOpen && !leftRec?.surface?.hasPourBody, 2500);
                await sleep(200);

                const afterClose = uiOrder(btn.menu.actor);
                const panelRaisedAfterClose = Boolean(aura?._liquid?._panelRaised);

                this.metrics.leftMenuDock = {
                    overviewVisible: Boolean(Main.overview?.visible),
                    dockVisible: Boolean(liveDock.visible && dockBg && dockBg.x >= 0 && dockBg.w > 0),
                    bpLiquid: Boolean(btn.menu._boxPointer?.has_style_class_name?.('bordeaux-liquid-menu')),
                    hasLiquidHost: Boolean(btn.menu.box?.has_style_class_name?.('bordeaux-liquid-host')),
                    dockBg,
                    menuBox,
                    probeBox,
                    overlapBox,
                    cleanBox,
                    overlappedIconCount,
                    beforeOpen,
                    whileOpen,
                    midPourChrome,
                    afterClose,
                    panelRaisedAfterClose,
                };
            } finally {
                try {
                    btn.menu?.close(false);
                } catch {}
                btn.destroy();
                delete Main.panel.statusArea['bxqa-left-menu'];
                Main.overview.hide();
                await sleep(1200);
            }
        });

        await this.scene('aura-cpu', async () => {
            if (!dock)
                throw new Error('no dock');
            const settings = Main.extensionManager.lookup(AURA_UUID)?.stateObj?.getSettings?.();
            dock._show();
            await sleep(500);
            const sweep = async () => {
                const t0 = this.cpu();
                const pts = this.dockItems(dock).map(i => rect(i.child.icon));
                const end = GLib.get_monotonic_time() + 4e6;
                let k = 0;
                while (GLib.get_monotonic_time() < end) {
                    const r = pts[k++ % pts.length];
                    await this.moveTo(r.x + r.w / 2, r.y + r.h / 2, 4);
                    await sleep(60);
                }
                return this.cpu() - t0;
            };
            const idle = async () => {
                const t0 = this.cpu();
                await sleep(4000);
                return this.cpu() - t0;
            };
            await this.moveTo(1500, 700);
            const res = {idleOn: await idle(), sweepOn: await sweep()};
            if (settings) {
                settings.set_boolean('enabled', false);
                await sleep(500);
                await this.moveTo(1500, 700);
                res.idleOff = await idle();
                res.sweepOff = await sweep();
                settings.set_boolean('enabled', true);
                await sleep(800);
            }
            res.ticksPerSecond = 100;
            this.metrics.auraCpu = res;
            await this.moveTo(1500, 700);
        });

        await this.scene('quick-settings', async () => {
            const qs = Main.panel.statusArea.quickSettings;
            qs.menu.open(true);
            await sleep(1400);
            const e = await this.shot('quick-settings', qs.menu.box);
            e.box = rect(qs.menu.box);
            e.activeButton = this.measureActivePanelButton(qs);
            this.metrics.activeButtons['quick-settings'] = e.activeButton;
            const qsBox = e.box;
            let overflowPx = 0;
            let minInset = Infinity;
            let liquidCards = 0;
            for (const c of qs.menu._grid.get_children()) {
                if (!c.visible || !c.mapped || !c.get_style_class_name?.())
                    continue;
                if (c.has_style_class_name('bordeaux-liquid-card'))
                    liquidCards++;
                const r = rect(c);
                if (!r || !qsBox)
                    continue;
                const over = Math.max(
                    0,
                    qsBox.x - r.x,
                    r.x + r.w - (qsBox.x + qsBox.w),
                    qsBox.y - r.y,
                    r.y + r.h - (qsBox.y + qsBox.h),
                );
                overflowPx = Math.max(overflowPx, over);
                minInset = Math.min(
                    minInset,
                    r.x - qsBox.x,
                    qsBox.x + qsBox.w - (r.x + r.w),
                    r.y - qsBox.y,
                    qsBox.y + qsBox.h - (r.y + r.h),
                );
            }
            const bp = qs.menu._boxPointer;
            // Content bounds: union of every mapped child of the slab, so the
            // left/right/top/bottom breathing room can be compared exactly.
            let content = null;
            for (const c of qs.menu.box.get_children()) {
                if (!c.visible || !c.mapped)
                    continue;
                const r = rect(c);
                if (!r || r.w <= 0 || r.h <= 0)
                    continue;
                content = content ? {
                    x1: Math.min(content.x1, r.x), y1: Math.min(content.y1, r.y),
                    x2: Math.max(content.x2, r.x + r.w), y2: Math.max(content.y2, r.y + r.h),
                } : {x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h};
            }
            const panelRight = rect(Main.panel._rightBox);
            this.metrics.qsLayout = {
                box: qsBox,
                bpScale: bp ? [bp.scale_x, bp.scale_y] : null,
                bpLiquid: Boolean(bp?.has_style_class_name?.('bordeaux-liquid-menu')),
                liquidCards,
                overflowPx,
                minInset: Number.isFinite(minInset) ? minInset : null,
                insets: content && qsBox ? {
                    left: content.x1 - qsBox.x,
                    right: qsBox.x + qsBox.w - content.x2,
                    top: content.y1 - qsBox.y,
                    bottom: qsBox.y + qsBox.h - content.y2,
                } : null,
                panelRight,
                panelBox: e.activeButton?.panelBox ?? null,
                buttonBox: e.activeButton?.buttonBox ?? null,
                notchGap: panelRight && qsBox ? qsBox.y - (panelRight.y + panelRight.h) : null,
                rightEdgeDelta: panelRight && qsBox
                    ? (qsBox.x + qsBox.w) - (panelRight.x + panelRight.w) : null,
            };
            // Exercise the real Quick Settings brightness slider via virtual pointer
            // drag and wheel scroll to catch competing D-Bus snap-back and label flick.
            const briItem = qs.menu._grid.get_children().find(c =>
                c._proxy?.g_interface_name === 'org.gnome.SettingsDaemon.Power.Screen' && c.slider);
            if (!briItem) {
                this.metrics.qsBrightnessSlider = {found: false, hasLabel: false};
            } else {
                const briLabel = [...walk(briItem)].find(a =>
                    a.has_style_class_name?.('bordeaux-slider-value')) ?? null;
                const origBrightness = briItem._proxy.Brightness;
                const [sx, sy] = briItem.slider.get_transformed_position();
                const [, sh] = briItem.slider.get_transformed_size();
                const handleR = briItem.slider._handleRadius ?? 7;
                const barW = briItem.slider._barLevelWidth ?? briItem.slider.width;
                const xFor = frac => sx + handleR + frac * (barW - 2 * handleR);
                const yMid = sy + sh / 2;
                const dragSlider = async (fromFrac, toFrac) => {
                    await this.moveTo(xFor(fromFrac), yMid, 4);
                    this.pointer.notify_button(GLib.get_monotonic_time(),
                        Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
                    await sleep(40);
                    await this.moveTo(xFor(toFrac), yMid, 6);
                    await sleep(80);
                    const duringDragPct = Math.round(briItem.slider.value * 100);
                    const duringDragLabel = briLabel?.text ?? null;
                    this.pointer.notify_button(GLib.get_monotonic_time(),
                        Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
                    await sleep(350);
                    return {
                        duringDragPct,
                        duringDragLabel,
                        afterReleasePct: Math.round(briItem.slider.value * 100),
                        afterReleaseProxy: briItem._proxy.Brightness,
                        afterReleaseLabel: briLabel?.text ?? null,
                    };
                };
                try {
                    briItem._proxy.Brightness = 40;
                    await sleep(300);
                    const drag42 = await dragSlider(0.403, 0.423);

                    briItem._proxy.Brightness = 40;
                    await sleep(300);
                    await this.moveTo(xFor(0.403), yMid, 4);
                    await sleep(40);
                    this.pointer.notify_discrete_scroll(GLib.get_monotonic_time(),
                        Clutter.ScrollDirection.UP, Clutter.ScrollSource.WHEEL);
                    await sleep(350);
                    const scroll40 = {
                        pct: Math.round(briItem.slider.value * 100),
                        proxy: briItem._proxy.Brightness,
                        label: briLabel?.text ?? null,
                    };

                    const drag49 = await dragSlider(0.423, 0.493);

                    this.pointer.notify_discrete_scroll(GLib.get_monotonic_time(),
                        Clutter.ScrollDirection.UP, Clutter.ScrollSource.WHEEL);
                    await sleep(350);
                    const scroll49 = {
                        pct: Math.round(briItem.slider.value * 100),
                        proxy: briItem._proxy.Brightness,
                        label: briLabel?.text ?? null,
                    };

                    briItem._proxy.Brightness = 44;
                    await sleep(350);
                    const external44 = {
                        pct: Math.round(briItem.slider.value * 100),
                        proxy: briItem._proxy.Brightness,
                        label: briLabel?.text ?? null,
                    };

                    this.metrics.qsBrightnessSlider = {
                        found: true,
                        hasLabel: Boolean(briLabel),
                        drag42,
                        scroll40,
                        drag49,
                        scroll49,
                        external44,
                    };
                } finally {
                    briItem._proxy.Brightness = origBrightness;
                    await sleep(250);
                    await this.moveTo(1500, 700, 2);
                }
            }
            const sysBox = qs._system?._systemItem;
            this.metrics.qsSystem = sysBox ? [...walk(sysBox)].filter(a => a.get_style_class_name?.())
                .map(a => ({cls: a.get_style_class_name(), box: rect(a)})) : null;
            const toggles = qs.menu._grid.get_children().filter(c => c.visible && c.menu);
            this.metrics.qsToggles = qs.menu._grid.get_children().filter(c => c.visible)
                .map(c => c.title ?? c.constructor.name);
            for (const t of toggles) {
                const slug = (t.title || t.constructor.name).toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                t.menu.open(false);
                await sleep(1100);
                await this.shot(`qs-${slug}`, t.menu.box ?? t.menu.actor);
                t.menu.close(false);
                await sleep(500);
            }
            const sys = qs._system?._systemItem;
            if (sys?.menu) {
                sys.menu.open(false);
                await sleep(1000);
                await this.shot('qs-power-menu', sys.menu.box ?? sys.menu.actor);
                sys.menu.close(false);
                await sleep(400);
            }
            qs.menu.close(false);
            await sleep(600);

            // The Quick Settings screenshot button: the menu closes instantly
            // and the screenshot UI freezes the next frame, which must not
            // still hold the slab pouring back into the notch.
            const shotUI = Main.screenshotUI;
            if (shotUI) {
                qs.menu.open(true);
                await sleep(1200);
                qs.menu.close(0); // PopupAnimation.NONE
                await shotUI.open().catch(logError);
                const notch = [...walk(Main.panel)].find(a => a.name === 'bordeaux-liquid-notch-right');
                this.metrics.qsScreenshot = {
                    notchH: notch ? rect(notch).h : null,
                    panelH: Math.round(Main.panel.height),
                };
                shotUI.close(true);
                await sleep(600);
            }
        });

        await this.scene('liquid-motion', () => this.liquidMotion());

        await this.scene('notifications', async () => {
            const notes = [
                ['Calendar', 'org.gnome.Calendar', 'Tasting at 19:00', 'Cellar room, six vintages from the right bank'],
                ['Files', 'org.gnome.Nautilus', 'Copy complete', '48 photos copied to Pictures'],
                ['Terminal', 'org.gnome.Terminal', 'Build finished', 'tools/build.py --check passed'],
                ['System Monitor', 'org.gnome.SystemMonitor', 'Backup complete', 'Snapshot saved to cellar archive'],
                ['Clocks', 'org.gnome.clocks', 'Timer finished', 'Decanter rest timer ended'],
                ['Disks', 'org.gnome.DiskUtility', 'Drive check passed', 'NVMe smart status healthy'],
                ['Software', 'org.gnome.Software', 'Updates queued', '3 packages waiting for review'],
                ['Logs', 'org.gnome.Logs', 'Session clean', 'No critical errors recorded'],
                ['Calculator', 'org.gnome.Calculator', 'History saved', 'Cellar inventory totals updated'],
                ['Text Editor', 'org.gnome.TextEditor', 'Notes synced', 'Tasting notes written to disk'],
            ];
            const prevBannerBlocked = Main.messageTray.bannerBlocked;
            const measureScrollMetrics = dm => {
                const sv = dm._messageList?._scrollView;
                const vscroll = sv?.vscroll ?? null;
                const vscrollBox = vscroll ? rect(vscroll) : null;
                const vscrollVisible = Boolean(vscroll?.visible && vscroll?.mapped && vscrollBox && vscrollBox.w > 0);
                const cards = [...walk(dm._messageList)]
                    .filter(a => a.has_style_class_name?.('message') && a.is_mapped?.());
                const cardBoxes = cards.map(a => rect(a)).filter(Boolean);
                const svBox = sv ? rect(sv) : null;
                let cardScrollbarOverlapPx = 0;
                let minCardScrollbarGapPx = null;
                if (vscrollVisible && cardBoxes.length) {
                    cardScrollbarOverlapPx = Math.max(0, ...cardBoxes.map(c => (c.x + c.w) - vscrollBox.x));
                    minCardScrollbarGapPx = Math.min(...cardBoxes.map(c => vscrollBox.x - (c.x + c.w)));
                }
                const controls = [...walk(dm._messageList)]
                    .find(a => a.has_style_class_name?.('message-list-controls')) ?? null;
                const controlsBox = controls ? rect(controls) : null;
                const controlsOverlapPx = svBox && controlsBox
                    ? Math.max(0, (svBox.y + svBox.h) - controlsBox.y)
                    : 0;
                return {
                    scrollView: svBox,
                    vscroll: vscrollBox,
                    vscrollVisible,
                    cardCount: cardBoxes.length,
                    cardScrollbarOverlapPx,
                    minCardScrollbarGapPx,
                    controlsBox,
                    controlsOverlapPx,
                };
            };
            try {
                await this.notify(...notes[0]);
                await sleep(1300);
                const bannerChild = Main.messageTray._bannerBin?.get_first_child?.() ?? null;
                const banner = bannerChild ?? Main.messageTray;
                await this.shot('notification-banner', banner);
                this.metrics.notificationBanner = {
                    hasBanner: Boolean(bannerChild),
                    box: rect(banner),
                    mapped: Boolean(banner?.mapped),
                };
                // The shell keeps a banner up while the session is idle, which a headless
                // one always is: block banners so the rest go straight to the list.
                Main.messageTray.bannerBlocked = true;
                Main.messageTray._userActiveWhileNotificationShown = true;
                Main.messageTray._expireNotification?.();
                for (const n of notes.slice(1)) {
                    await this.notify(...n);
                    await sleep(220);
                }
                await sleep(1500);
                const dm = Main.panel.statusArea.dateMenu;
                const unseenIndicatorBox = dm._indicator?.visible ? rect(dm._indicator) : null;
                dm.menu.open(true);
                await sleep(1500);
                const e = await this.shot('calendar', dm.menu.box);
                e.box = rect(dm.menu.box);
                e.activeButton = this.measureActivePanelButton(dm);
                this.metrics.activeButtons.calendar = e.activeButton;
                this.metrics.calLiquidCards = [...walk(dm.menu.box)]
                    .filter(a => a.has_style_class_name?.('bordeaux-liquid-card')).length;
                const calBp = dm.menu._boxPointer;
                const cb = Main.panel._centerBox;
                const cbBox = rect(cb);
                const calScroll = measureScrollMetrics(dm);
                this.metrics.calLayout = {
                    box: e.box,
                    centerBox: cbBox,
                    centerDeltaPx: e.box && cbBox
                        ? Math.round(((e.box.x + e.box.w / 2) - (cbBox.x + cbBox.w / 2)) * 10) / 10
                        : null,
                    notchGap: e.box && cbBox ? e.box.y - (cbBox.y + cbBox.h) : null,
                    bpScale: calBp ? [calBp.scale_x, calBp.scale_y] : null,
                    bpLiquid: Boolean(calBp?.has_style_class_name?.('bordeaux-liquid-menu')),
                    liquidCards: this.metrics.calLiquidCards,
                    panelBox: e.activeButton?.panelBox ?? null,
                    buttonBox: e.activeButton?.buttonBox ?? null,
                    indicatorBox: unseenIndicatorBox ?? (dm._indicator?.visible ? rect(dm._indicator) : null),
                    ...calScroll,
                };
                dm.menu.close(false);
                await sleep(600);

                // Simulate Hippocrene joined in the center notch.
                const mockBtn = new St.Button({
                    style_class: 'panel-button hippocrene-notch-button',
                    reactive: false,
                    can_focus: false,
                    width: 210,
                    child: new St.Label({
                        text: 'Chamber Quartet',
                        style: 'color: #f2f0f0;',
                        y_align: Clutter.ActorAlign.CENTER,
                    }),
                });
                const prevStyle = cb.get_style();
                let joinedMetrics = null;
                try {
                    const children = cb.get_children();
                    const place = children.includes(dm.container) ? children.indexOf(dm.container) + 1 : children.length;
                    cb.insert_child_at_index(mockBtn, place);
                    cb.add_style_class_name('hippocrene-joined');
                    cb.set_style('background-color: rgba(24, 18, 22, 0.92); border-radius: 20px; border: 1px solid rgba(255, 255, 255, 0.12);');
                    await sleep(400);
                    dm.menu.open(true);
                    await sleep(1500);
                    const ej = await this.shot('calendar-joined', dm.menu.box);
                    ej.box = rect(dm.menu.box);
                    ej.activeButton = this.measureActivePanelButton(dm);
                    this.metrics.activeButtons['calendar-joined'] = ej.activeButton;
                    const jCbBox = rect(cb);
                    const jClockBox = rect(dm);
                    const jScroll = measureScrollMetrics(dm);
                    joinedMetrics = {
                        box: ej.box,
                        centerBox: jCbBox,
                        clockBox: jClockBox,
                        centerDeltaPx: ej.box && jCbBox
                            ? Math.round(((ej.box.x + ej.box.w / 2) - (jCbBox.x + jCbBox.w / 2)) * 10) / 10
                            : null,
                        clockDeltaPx: ej.box && jClockBox
                            ? Math.round(((ej.box.x + ej.box.w / 2) - (jClockBox.x + jClockBox.w / 2)) * 10) / 10
                            : null,
                        notchGap: ej.box && jCbBox ? ej.box.y - (jCbBox.y + jCbBox.h) : null,
                        anchoredToCenter: dm.menu._boxPointer?._sourceActor === cb,
                        ...jScroll,
                    };
                    dm.menu.close(false);
                    await sleep(400);
                } finally {
                    cb.remove_style_class_name('hippocrene-joined');
                    cb.set_style(prevStyle ?? null);
                    mockBtn.destroy();
                    await sleep(400);
                }

                // Verify clean anchor restoration after Hippocrene unjoins.
                dm.menu.open(false);
                await sleep(500);
                const rBox = rect(dm.menu.box);
                const rCbBox = rect(cb);
                if (joinedMetrics) {
                    joinedMetrics.restoredAnchor = dm.menu._boxPointer?._sourceActor === dm;
                    joinedMetrics.restoredCenterDeltaPx = rBox && rCbBox
                        ? Math.round(((rBox.x + rBox.w / 2) - (rCbBox.x + rCbBox.w / 2)) * 10) / 10
                        : null;
                    this.metrics.calJoinedLayout = joinedMetrics;
                }
                dm.menu.close(false);
                await sleep(600);
            } finally {
                Main.messageTray.bannerBlocked = prevBannerBlocked;
            }
        });

        await this.scene('osd', async () => {
            Main.osdWindowManager.show(-1, Gio.ThemedIcon.new('audio-volume-medium-symbolic'),
                'Speakers', 0.62, 1);
            await sleep(800);
            const volState = this.osdState();
            const volEntry = await this.shot('osd-volume', Main.uiGroup);
            if (volState?.box)
                volEntry.box = volState.box;
            Main.osdWindowManager.hideAll();
            await sleep(500);
            Main.osdWindowManager.show(-1, Gio.ThemedIcon.new('display-brightness-symbolic'),
                null, 0.7, 1);
            await sleep(800);
            const briState = this.osdState();
            const briEntry = await this.shot('osd-brightness');
            if (briState?.box)
                briEntry.box = briState.box;
            this.metrics.osd = {volume: volState, brightness: briState};
            Main.osdWindowManager.hideAll();
            await sleep(500);
        });

        await this.scene('overview', async () => {
            let minimizedWin = null;
            try {
                // A window on a second workspace, so the overview shows its thumbnails.
                const calc = global.get_window_actors().map(a => a.meta_window)
                    .find(w => /calculator/i.test(w.get_wm_class() ?? ''));
                calc?.change_workspace_by_index(1, true);
                Main.overview.show();
                await sleep(2200);
                await this.shot('overview', Main.overview._overview);
                const clockBox = rect(Main.panel.statusArea.dateMenu);
                const searchBox = rect(Main.overview.searchEntry);
                const monitorWidth = Main.layoutManager.primaryMonitor?.width ?? 0;
                if (clockBox && searchBox && monitorWidth > 0) {
                    const clockCenter = clockBox.x + clockBox.w / 2;
                    const searchCenter = searchBox.x + searchBox.w / 2;
                    const monitorCenter = monitorWidth / 2;
                    this.metrics.overviewSearchAlignment = {
                        clockBox,
                        searchBox,
                        clockCenter,
                        searchCenter,
                        monitorCenter,
                        deltaToClock: Math.round((searchCenter - clockCenter) * 10) / 10,
                        deltaToMonitor: Math.round((searchCenter - monitorCenter) * 10) / 10,
                    };
                }
                await this.moveTo(960, 560, 8);
                await sleep(1200);
                await this.shot('overview-hover', Main.overview._overview);
                const wsDisplay = Main.overview?._overview?._controls?._workspacesDisplay;
                const motion = Main.extensionManager.lookup(AURA_UUID)?.stateObj?._motion;
                if (wsDisplay && motion?._overviewPreviewWatchers) {
                    wsDisplay._updateWorkspacesViews();
                    await sleep(200);
                    const views = wsDisplay._workspacesViews ?? [];
                    const previews = views.flatMap(v =>
                        (v?._workspaces ?? v?._workspacesView?._workspaces ?? [])
                            .flatMap(ws => ws?._windows ?? [])
                    );
                    this.metrics.overviewGestureRecreateCount = previews.length;
                    this.metrics.overviewGestureRecreateWatched = previews.length > 0 &&
                        previews.every(p => motion._overviewPreviewWatchers.has(p));
                }
                Main.overview.searchEntry.set_text('term');
                await sleep(2500);
                await this.shot('search', Main.overview._overview);
                Main.overview.searchEntry.set_text('');
                await sleep(800);
                Main.overview.hide();
                await sleep(1500);
                Main.overview.showApps();
                await sleep(2200);
                await this.shot('app-grid', Main.overview._overview);
                const appDisplay = Main.overview._overview._controls._appDisplay;
                const folder = appDisplay?._orderedItems?.find(i => i.constructor.name.includes('Folder'));
                if (folder) {
                    folder.open();
                    await sleep(1600);
                    await this.shot('app-folder', folder._dialog);
                    folder._dialog?.popdown();
                    await sleep(800);
                }
                Main.overview.hide();
                await sleep(1500);

                // Exercise 3-finger Overview swipe sequence including a minimized window.
                const ws0 = global.workspace_manager.get_workspace_by_index(0);
                minimizedWin = ws0?.list_windows().find(
                    w => !w.minimized && w.window_type === Meta.WindowType.NORMAL
                ) ?? null;
                if (minimizedWin) {
                    minimizedWin.minimize();
                    await sleep(200);
                }
                const tracker = {confirmSwipe() {}};
                const stateAdj = Main.overview._overview?._controls?._stateAdjustment;
                Main.overview._gestureBegin(tracker);
                for (let i = 1; i <= 15; i++) {
                    Main.overview._gestureUpdate(tracker, i / 15);
                    await sleep(16);
                }
                Main.overview._gestureEnd(tracker, 180, 1);
                await sleep(450);
                const enteredPicker = Boolean(
                    Main.overview.visible &&
                    Math.abs((stateAdj?.value ?? -1) - 1) < 0.05
                );

                Main.overview._gestureBegin(tracker);
                for (let i = 1; i <= 15; i++) {
                    Main.overview._gestureUpdate(tracker, 1 + i / 15);
                    await sleep(16);
                }
                Main.overview._gestureEnd(tracker, 180, 2);
                await sleep(450);
                const enteredAppGrid = Boolean(
                    Main.overview.visible &&
                    Math.abs((stateAdj?.value ?? -1) - 2) < 0.05
                );

                Main.overview._gestureBegin(tracker);
                for (let i = 1; i <= 12; i++) {
                    Main.overview._gestureUpdate(tracker, 2 - i / 12);
                    await sleep(16);
                }
                Main.overview._gestureEnd(tracker, 160, 1);
                await sleep(350);

                Main.overview._gestureBegin(tracker);
                for (let i = 1; i <= 12; i++) {
                    Main.overview._gestureUpdate(tracker, 1 - i / 12);
                    await sleep(16);
                }
                Main.overview._gestureEnd(tracker, 180, 0);
                await sleep(450);

                const returnedHidden = Boolean(!Main.overview.visible && !Main.overview.animationInProgress);
                const watchersAfterHide = motion?._overviewPreviewWatchers?.size ?? 0;
                this.metrics.overviewSwipeUp = {
                    enteredPicker,
                    enteredAppGrid,
                    returnedHidden,
                    watchersAfterHide,
                };
            } finally {
                if (minimizedWin?.minimized)
                    minimizedWin.unminimize();
                Main.overview.hide();
                await sleep(1500);
                await this.moveTo(1500, 700);
            }
        });

        await this.scene('alt-tab', async () => {
            const popup = new AltTab.AppSwitcherPopup();
            popup._resetNoModsTimeout = () => {};
            if (popup.show(false, 'switch-applications', 0)) {
                await sleep(1000);
                await this.shot('alt-tab', popup);
                popup._popModal?.();
                popup.destroy();
            } else {
                popup.destroy();
                throw new Error('switcher did not show');
            }
            await sleep(500);
        });

        await this.scene('workspace-switcher', async () => {
            const wm = global.workspace_manager;
            if (wm.n_workspaces < 3)
                wm.append_new_workspace(false, global.get_current_time());
            const p = new WorkspaceSwitcherPopup.WorkspaceSwitcherPopup();
            p.display(1);
            await sleep(250); // it fades out by itself after ~0.75 s
            await this.shot('workspace-switcher');
            await sleep(400);
        });

        await this.scene('run-dialog', async () => {
            Main.openRunDialog();
            await sleep(1000);
            await this.shot('run-dialog', Main.uiGroup);
            await this.key(Clutter.KEY_Escape);
            await sleep(600);
        });

        await this.scene('end-session', async () => {
            const call = (m, v) => Gio.DBus.session.call('org.gnome.Shell',
                '/org/gnome/SessionManager/EndSessionDialog',
                'org.gnome.SessionManager.EndSessionDialog', m, v, null,
                Gio.DBusCallFlags.NONE, 3000, null, null);
            call('Open', new GLib.Variant('(uuuao)', [1, 0, 60, []]));
            await sleep(1800);
            await this.shot('end-session', Main.uiGroup);
            call('Close', null);
            await sleep(900);
        });

        await this.scene('profile-osd', () => this.profileOsd());
        await this.scene('focus-keys', () => this.focusKeys());
        await this.scene('show-desktop', async () => {
            const ext = Main.extensionManager.lookup(FOCUS_UUID)?.stateObj;
            if (!ext?._desktop)
                throw new Error('show desktop is not available');
            const settings = ext.getSettings();
            const previous = settings.get_strv('show-desktop-shortcut');
            const windows = global.display.get_tab_list(Meta.TabList.NORMAL_ALL,
                global.workspace_manager.get_active_workspace())
                .filter(w => !w.minimized && !w.skip_taskbar && w.can_minimize());
            const r = {windows: windows.length, animationFactor: St.Settings.get().slow_down_factor};
            try {
                settings.set_strv('show-desktop-shortcut', ['<Control>F12']);
                await sleep(300);
                await this.combo([Clutter.KEY_Control_L], Clutter.KEY_F12);
                await sleep(600);
                r.hidden = windows.every(w => w.minimized);
                await this.shot('show-desktop');
                await this.combo([Clutter.KEY_Control_L], Clutter.KEY_F12);
                await sleep(600);
                r.restored = windows.every(w => !w.minimized && w.get_compositor_private()?.opacity === 255);
                ext._desktop.toggle();
                ext._desktop.toggle();
                await sleep(600);
                r.interrupted = windows.every(w => !w.minimized && w.get_compositor_private()?.opacity === 255);
                await this.shot('show-desktop-restored');
            } finally {
                ext._desktop.restore();
                settings.set_strv('show-desktop-shortcut', previous);
            }
            this.metrics.desktopToggle = r;
            const tuf = Main.extensionManager.lookup(TUF_UUID);
            if (!tuf)
                return; // Focus Keys is tested without the optional TUF extension.
            const actions = tuf.stateObj?._gestures?._actions;
            if (!actions)
                throw new Error('TUF desktop gesture actions unavailable');
            const clean = () => windows.every(w => !w.minimized && w.get_compositor_private()?.opacity === 255);
            const gesture = {windows: windows.length, actorsBefore: global.window_group.get_n_children()};
            gesture.animationsEnabled = St.Settings.get().enable_animations;
            actions['show-desktop']();
            gesture.transitionCount = windows.filter(w =>
                !!w.get_compositor_private()?.get_transition('opacity')).length;
            await sleep(70);
            gesture.opacityDuring = windows.map(w => w.get_compositor_private()?.opacity);
            gesture.actorsDuring = global.window_group.get_n_children();
            await this.shot('tuf-desktop-fading');
            await sleep(250);
            gesture.hidden = windows.every(w => w.minimized);
            actions['show-desktop']();
            await sleep(300);
            gesture.restored = clean();
            actions['show-desktop']();
            actions['show-desktop']();
            await sleep(300);
            gesture.interrupted = clean();
            Main.overview.show();
            await sleep(500);
            actions['show-desktop']();
            gesture.waitedForOverview = windows.every(w => !w.minimized);
            await sleep(800);
            gesture.deferred = windows.every(w => w.minimized) && !Main.overview.visible;
            actions['show-desktop']();
            await sleep(300);
            gesture.finalRestored = clean();
            await this.shot('tuf-desktop-restored');
            const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
            const animated = iface.get_boolean('enable-animations');
            try {
                iface.set_boolean('enable-animations', false);
                await sleep(100);
                actions['show-desktop']();
                gesture.reducedMotionHide = windows.every(w => w.minimized);
                actions['show-desktop']();
                gesture.reducedMotionRestore = clean();
            } finally {
                iface.set_boolean('enable-animations', animated);
            }
            this.metrics.tufDesktopToggle = gesture;
        });
        await this.scene('gesture-drag', () => this.gestureDrag());
        await this.scene('color-scheme', () => this.colorScheme());

        await this.scene('lock', async () => {
            try {
                Main.screenShield.lock(false);
                await sleep(2000);
                // A manual lock fades to black (monitor off); motion wakes it like a user would.
                await this.moveTo(900, 600, 4);
                await this.moveTo(1000, 650, 4);
                Main.screenShield._longLightbox?.lightOff();
                Main.screenShield._shortLightbox?.lightOff();
                await sleep(1500);
                const lockedAtShot = Boolean(Main.screenShield?.locked);
                const lockBox = rect(Main.screenShield?.actor);
                await this.shot('lock', Main.screenShield.actor);
                Main.screenShield._activateDialog?.();
                await sleep(2200);
                await this.shot('unlock', Main.screenShield.actor);
                this.metrics.lockState = {
                    locked: lockedAtShot,
                    lockBox,
                    dialogActive: Boolean(Main.screenShield?._dialog),
                };
            } finally {
                Main.screenShield.deactivate(false);
                await sleep(500);
            }
        });
    }

    // ---- Light/dark following (Bordeaux Aura): flip color-scheme, check the theme --
    async colorScheme() {
        const aura = Main.extensionManager.lookup(AURA_UUID)?.stateObj;
        if (!aura?._follower)
            throw new Error('bordeaux-aura is not running or has no follower');
        const own = aura._settings;
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const ut = aura._writer.settings('org.gnome.shell.extensions.user-theme');
        const home = GLib.get_home_dir();
        const read = p => {
            try {
                return new TextDecoder().decode(GLib.file_get_contents(p)[1]);
            } catch {
                return null;
            }
        };
        const gtkVariant = v => {
            const cur = read(`${home}/.config/gtk-${v}.0/gtk.css`);
            return ['Bordeaux', 'Oxblood-Noir', 'Merlot-Day'].find(n =>
                read(`${GLib.get_user_data_dir()}/themes/${n}/gtk-${v}.0/gtk.css`) === cur) ?? null;
        };
        const snap = () => ({
            scheme: iface.get_string('color-scheme'), userTheme: ut?.get_string('name') ?? null,
            gtkTheme: iface.get_string('gtk-theme'), accent: own.get_string('accent'),
            stylesheet: Main.getThemeStylesheet?.()?.get_path?.() ?? null,
            gtk4: gtkVariant('4'), gtk3: gtkVariant('3'), applied: aura.lastFollow?.variant ?? null,
        });
        const qsShot = async name => {
            const qs = Main.panel.statusArea.quickSettings;
            qs.menu.open(false);
            await sleep(1300);
            const e = await this.shot(name, qs.menu.box);
            e.box = rect(qs.menu.box);
            e.activeButton = this.measureActivePanelButton(qs);
            this.metrics.activeButtons[name] = e.activeButton;
            qs.menu.close(false);
            await sleep(500);
        };
        const r = {start: snap()};
        const startScheme = r.start.scheme, startDark = own.get_string('dark-variant');
        own.set_boolean('follow-color-scheme', true);
        own.set_string('dark-variant', 'Bordeaux');
        iface.set_string('color-scheme', 'prefer-dark');
        await sleep(1800);
        r.dark = snap();
        await qsShot('scheme-dark');
        // Three quick toggles: one apply, for the last state.
        const before = aura._follower.applied.length;
        for (const s of ['default', 'prefer-dark', 'default']) {
            iface.set_string('color-scheme', s);
        }
        await sleep(1800);
        r.light = {...snap(), appliesForBurst: aura._follower.applied.length - before};
        await qsShot('scheme-light');
        own.set_string('dark-variant', 'Oxblood-Noir');
        iface.set_string('color-scheme', 'prefer-dark');
        await sleep(1800);
        r.noir = snap();
        own.set_string('dark-variant', startDark);
        iface.set_string('color-scheme', startScheme);
        await sleep(1800);
        r.restored = snap();
        own.set_boolean('follow-color-scheme', false);
        await sleep(300);
        this.metrics.colorScheme = r;
    }

    // ---- TUF Control profile OSD: asusd PlatformProfile changes (Fn+F5) ------
    osdState() {
        const w = Main.osdWindowManager._osdWindows?.[0];
        return w ? {visible: w.visible, label: w._label?.visible ? w._label.text : null,
            icon: w._icon?.gicon?.to_string?.() ?? null, box: rect(w._hbox)} : null;
    }

    setAsusdProfile(id) {
        // Same as asusd itself switching: the mock emits PropertiesChanged.
        return new Promise(resolve => Gio.DBus.system.call('xyz.ljones.Asusd', '/xyz/ljones',
            'org.freedesktop.DBus.Properties', 'Set',
            new GLib.Variant('(ssv)', ['xyz.ljones.Platform', 'PlatformProfile', new GLib.Variant('u', id)]),
            null, Gio.DBusCallFlags.NONE, 3000, null, (conn, res) => {
                try {
                    conn.call_finish(res);
                } catch (e) {
                    this.log(`setAsusdProfile: ${e}`);
                }
                resolve();
            }));
    }

    async gestureDrag() {
        const ext = Main.extensionManager.lookup(TUF_UUID)?.stateObj;
        const watcher = ext?._gestures;
        const input = ext?._gestureInput;
        if (!input || !watcher)
            throw new Error('interactive TUF gestures unavailable');

        const settings = watcher._settings;
        const values = {
            'gesture-enabled': new GLib.Variant('b', true),
            'gesture-swipe3-down': new GLib.Variant('s', 'show-desktop'),
            'gesture-swipe3-left': new GLib.Variant('s', 'next-window'),
            'gesture-swipe3-right': new GLib.Variant('s', 'prev-window'),
            'gesture-swipe4-up': new GLib.Variant('s', 'volume-up'),
            'gesture-swipe4-down': new GLib.Variant('s', 'volume-down'),
            'gesture-hold4': new GLib.Variant('s', 'play-pause'),
        };
        const previous = Object.fromEntries(Object.keys(values).map(key => [key, settings.get_value(key)]));
        const native = [Main.overview._swipeTracker._touchpadGesture,
            Main.wm._workspaceAnimation._swipeTracker._touchpadGesture];
        const originalEnabled = native.map(gesture => gesture.enabled);
        const Phase = Clutter.TouchpadGesturePhase;
        const emit = (phase, dx = 0, dy = 0, fingers = 3,
            type = Clutter.EventType.TOUCHPAD_SWIPE,
            time = Math.floor(GLib.get_monotonic_time() / 1000) >>> 0) => {
            const event = {
                type: () => type,
                get_gesture_phase: () => phase,
                get_touchpad_gesture_finger_count: () => fingers,
                get_gesture_motion_delta: () => [dx, dy],
                get_gesture_motion_delta_unaccelerated: () => [dx, dy],
                get_coords: () => [960, 600],
                get_time: () => time,
            };
            // Clutter filters run before the native captured-event handlers.
            if (watcher._event(event) === Clutter.EVENT_STOP)
                return Clutter.EVENT_STOP;
            for (const gesture of native) {
                if (gesture._handleEvent(global.stage, event) === Clutter.EVENT_STOP)
                    return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        };
        const windows = global.display.get_tab_list(Meta.TabList.NORMAL_ALL,
            global.workspace_manager.get_active_workspace()).filter(w =>
            !w.minimized && !w.skip_taskbar && w.can_minimize() && !w.is_on_all_workspaces());
        const metrics = {windows: windows.length};
        if (windows.length < 2)
            throw new Error('need two visible test apps');

        const actors = windows.map(window => window.get_compositor_private());
        const pose = actor => [actor.translation_x, actor.translation_y, actor.opacity, actor.scale_x, actor.scale_y];
        const baseline = actors.map(pose);
        const samePose = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 0.001);
        const clean = () => actors.every((actor, i) => samePose(pose(actor), baseline[i]));
        const actorCount = global.window_group.get_n_children();
        try {
            for (const [key, value] of Object.entries(values))
                settings.set_value(key, value);
            Main.activateWindow(windows[0], global.get_current_time());
            await sleep(150);
            const previousFocus = global.display.focus_window;
            metrics.beginPropagates = emit(Phase.BEGIN) === Clutter.EVENT_PROPAGATE;
            metrics.downOwned = emit(Phase.UPDATE, 0, 80) === Clutter.EVENT_STOP;
            metrics.desktopTracks = actors.every((actor, i) => actor.translation_y > baseline[i][1]
                && actor.opacity < baseline[i][2] && actor.scale_x < baseline[i][3]
                && actor.scale_y < baseline[i][4]) && windows.every(w => !w.minimized);
            const hidingPose = actors.map(pose);
            await this.shot('tuf-desktop-tucking');
            const forward = actors[0].translation_y;
            emit(Phase.UPDATE, 0, -40);
            metrics.reverses = actors[0].translation_y < forward;
            await this.shot('tuf-desktop-tracking');
            emit(Phase.CANCEL);
            await sleep(250);
            metrics.cancelRestores = clean() && windows.every(w => !w.minimized);
            metrics.nativeReleased = native.every((gesture, i) => gesture.enabled === originalEnabled[i]);

            emit(Phase.BEGIN);
            emit(Phase.UPDATE, 0, 105);
            emit(Phase.END);
            await sleep(250);
            metrics.hidden = clean() && windows.every(w => w.minimized);
            emit(Phase.BEGIN);
            emit(Phase.UPDATE, 0, 120);
            emit(Phase.END);
            await sleep(250);
            metrics.downStaysHidden = clean() && windows.every(w => w.minimized);
            emit(Phase.BEGIN);
            metrics.upOwned = emit(Phase.UPDATE, 0, -120) === Clutter.EVENT_STOP;
            metrics.sameReturnPath = actors.every((actor, i) => samePose(pose(actor), hidingPose[i]));
            await this.shot('tuf-desktop-reopening');
            const partial = actors[0].scale_x;
            emit(Phase.UPDATE, 0, 50);
            metrics.returnReverses = actors[0].scale_x < partial;
            emit(Phase.CANCEL);
            await sleep(250);
            metrics.cancelReturn = clean() && windows.every(w => w.minimized);
            emit(Phase.BEGIN);
            emit(Phase.UPDATE, 0, -120);
            emit(Phase.END);
            await sleep(250);
            metrics.returned = clean() && windows.every(w => !w.minimized);
            metrics.focusRestored = global.display.focus_window === previousFocus;
            metrics.sameActors = global.window_group.get_n_children() === actorCount;

            const manager = global.workspace_manager;
            const workspace = manager.get_active_workspace();
            const time = global.get_current_time();
            const other = manager.get_workspace_by_index(workspace.index() + 1) ??
                manager.append_new_workspace(false, time);
            emit(Phase.BEGIN);
            emit(Phase.UPDATE, 0, 120);
            emit(Phase.END);
            await sleep(250);
            const hiddenBeforeSwitch = windows.every(w => w.minimized);
            other.activate(global.get_current_time());
            await sleep(450);
            metrics.workspaceIsolated = hiddenBeforeSwitch && clean() &&
                manager.get_active_workspace() === other && windows.every(w => !w.minimized);
            workspace.activate(global.get_current_time());
            await sleep(450);
            // Keep later checks independent when this one fails against an older build.
            input.prepareOverview();
            Main.activateWindow(windows[0], global.get_current_time());

            const focused = global.display.focus_window;
            emit(Phase.BEGIN);
            emit(Phase.UPDATE, -120, 0);
            metrics.appTracks = !clean() && global.display.focus_window === focused;
            emit(Phase.END);
            await sleep(250);
            metrics.appSwitched = clean() && global.display.focus_window !== focused;
            emit(Phase.BEGIN);
            emit(Phase.UPDATE, 120, 0);
            Main.overview.show();
            await sleep(550);
            metrics.overviewSettled = clean() && !Main.overview.animationInProgress && Main.overview.visible;
            const previews = [];
            const visit = actor => {
                if (!actor.is_mapped())
                    return;
                if (actor instanceof WindowPreview && windows.includes(actor.metaWindow))
                    previews.push(rect(actor));
                for (const child of actor.get_children())
                    visit(child);
            };
            visit(Main.layoutManager.overviewGroup);
            metrics.previews = previews;
            metrics.overlap = previews.some((a, i) => previews.slice(i + 1).some(b =>
                Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 3 &&
                Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 3));
            await this.shot('overview-after-gesture');
            Main.overview.hide();
            await sleep(450);
            emit(Phase.BEGIN);
            emit(Phase.UPDATE, 0, -120);
            emit(Phase.UPDATE, 0, -160);
            emit(Phase.END);
            await sleep(500);
            metrics.nativeUpSettled = Main.overview.visible && !Main.overview.animationInProgress;
            // Exercise media dispatch with fake sinks in this private session.
            const media = [];
            const actions = watcher._actions;
            const keys = ['volume-up', 'volume-down', 'play-pause'];
            const original = keys.map(key => actions[key]);
            try {
                for (const key of keys)
                    actions[key] = () => media.push(key);
                emit(Phase.BEGIN, 0, 0, 4, Clutter.EventType.TOUCHPAD_HOLD, 100);
                emit(Phase.BEGIN, 0, 0, 4);
                emit(Phase.UPDATE, 0, -58, 4);
                emit(Phase.UPDATE, 0, 28, 4);
                emit(Phase.END, 0, 0, 4);
                emit(Phase.END, 0, 0, 4, Clutter.EventType.TOUCHPAD_HOLD, 340);
                emit(Phase.BEGIN, 0, 0, 4, Clutter.EventType.TOUCHPAD_HOLD, 500);
                emit(Phase.END, 0, 0, 4, Clutter.EventType.TOUCHPAD_HOLD, 750);
            } finally {
                keys.forEach((key, index) => { actions[key] = original[index]; });
            }
            metrics.media = media;
            this.metrics.tufGestureDrag = metrics;
        } finally {
            watcher.cancel();
            input.prepareOverview();
            Main.overview.hide();
            for (const [key, value] of Object.entries(previous))
                settings.set_value(key, value);
        }
    }

    async profileOsd() {
        const ann = Main.extensionManager.lookup(TUF_UUID)?.stateObj?._announcer;
        if (!ann)
            throw new Error('tuf-control-quick is not running or has no profile announcer');
        Main.osdWindowManager.hideAll();
        await sleep(400);
        const r = {shownAtStart: ann.shown, atStart: this.osdState()};
        // Three quick presses (asusd ids: 0 Balanced, 1 Performance, 2 Quiet).
        for (const id of [1, 2, 1]) {
            await this.setAsusdProfile(id);
            await sleep(60);
        }
        r.duringBurst = {shown: ann.shown - r.shownAtStart, osd: this.osdState()};
        await sleep(500);
        r.afterBurst = {shown: ann.shown - r.shownAtStart, osd: this.osdState()};
        const e = await this.shot('osd-profile-performance');
        e.box = r.afterBurst.osd?.box ?? null;
        Main.osdWindowManager.hideAll();
        await sleep(400);
        await this.setAsusdProfile(2);
        await sleep(600);
        r.single = {shown: ann.shown - r.shownAtStart, osd: this.osdState()};
        const q = await this.shot('osd-profile-quiet');
        q.box = r.single.osd?.box ?? null;
        Main.osdWindowManager.hideAll();
        await this.setAsusdProfile(0);
        await sleep(600);
        Main.osdWindowManager.hideAll();
        this.metrics.profileOsd = r;
        await sleep(300);
    }

    // ---- Focus Keys: raise-or-launch on real key presses ---------------------
    async focusKeys() {
        const ext = () => Main.extensionManager.lookup(FOCUS_UUID)?.stateObj;
        if (!ext()?._core)
            throw new Error('focus-keys is not running');
        const r = {};
        const wins = () => global.get_window_actors().map(a => a.meta_window)
            .filter(w => w.get_window_type() === Meta.WindowType.NORMAL);
        const find = re => wins().find(w => re.test(w.get_wm_class() ?? ''));
        const state = () => ({focus: global.display.focus_window?.get_wm_class() ?? null,
            workspace: global.workspace_manager.get_active_workspace_index()});
        const ctrl = [Clutter.KEY_Control_L];

        ext()._settings.set_strv('bindings', ['<Control>F9=org.gnome.Calculator.desktop',
            '<Control>F10=org.gnome.Characters.desktop', '<Control>F11=not-installed.desktop',
            'Bogus=org.gnome.Calculator.desktop']);
        await sleep(300);
        r.grabbed = ext()._core.grabbed.map(g => g.accel);

        // Calculator on the second workspace, Terminal focused on the first.
        const wm = global.workspace_manager;
        if (wm.n_workspaces < 2)
            wm.append_new_workspace(false, global.get_current_time());
        const calc = find(/calculator/i), term = find(/terminal/i);
        if (!calc || !term)
            throw new Error(`need Calculator and Terminal windows, have ${wins().map(w => w.get_wm_class())}`);
        calc.change_workspace_by_index(1, false);
        Main.activateWindow(term);
        await sleep(900);
        r.before = state();
        await this.combo(ctrl, Clutter.KEY_F9);
        await sleep(1200);
        r.raised = state();
        await this.shot('focus-keys-raised');
        await this.combo(ctrl, Clutter.KEY_F9);
        await sleep(600);
        r.again = state();

        // Not running: the shell starts it and it gets the focus (no "is ready").
        await this.combo(ctrl, Clutter.KEY_F10);
        for (let i = 0; i < 30 && !find(/characters/i); i++)
            await sleep(500);
        await sleep(1500);
        r.launched = {...state(), window: !!find(/characters/i),
            notifications: Main.messageTray.getSources?.()
                .flatMap(s => (s.notifications ?? []).map(n => `${s.title}: ${n.title}`)) ?? null};
        // Pressed again while it is focused: stays (one window).
        await this.combo(ctrl, Clutter.KEY_F10);
        await sleep(600);
        r.launchedAgain = state();

        Main.osdWindowManager.hideAll();
        await this.combo(ctrl, Clutter.KEY_F11);
        await sleep(500);
        r.missing = this.osdState();
        Main.osdWindowManager.hideAll();

        // Lifecycle in the real shell: disable releases every grab, enable takes them back.
        // The extension's own disable()/enable() are called directly: going through
        // extensionManager.disableExtension() would also cycle every extension enabled
        // after it, this harness included.
        const fk = ext();
        const names = [...fk._core._grabs.keys()].map(a => Meta.external_binding_name_for_action(a));
        fk.disable();
        try {
            await sleep(400);
            r.disabled = {coreGone: fk._core === null, allowed: names.map(n => Main.wm._allowedKeybindings[n] ?? null)};
            Main.activateWindow(term);
            await sleep(600);
            await this.combo(ctrl, Clutter.KEY_F9);
            await sleep(600);
            r.pressWhileDisabled = state();
        } finally {
            if (!fk._core)
                fk.enable();
        }
        await sleep(400);
        r.reenabled = {state: Main.extensionManager.lookup(FOCUS_UUID)?.state,
            grabbed: fk._core?.grabbed.map(g => g.accel) ?? null};
        this.metrics.focusKeys = r;
        r.prefs = await this.prefsWindow(FOCUS_UUID, 'focus-keys-prefs');
    }

    // The extension's preferences window, opened like the Extensions app does.
    async prefsWindow(uuid, shotName) {
        const ext = Main.extensionManager.lookup(uuid);
        const script = GLib.build_filenamev([GLib.path_get_dirname(
            GLib.filename_from_uri(import.meta.url)[0]), 'prefs_smoke.js']);
        const report = `${OUT}/${shotName}.json`;
        // The prefs runtime (like gnome-extensions-app) needs the shell's private Shew library.
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDERR_MERGE});
        launcher.set_stdout_file_path(`${OUT}/${shotName}.log`);
        launcher.setenv('GI_TYPELIB_PATH', '/usr/lib/gnome-shell/girepository-1.0', true);
        launcher.setenv('LD_LIBRARY_PATH', '/usr/lib/gnome-shell', true);
        const proc = launcher.spawnv(['gjs', '-m', script, ext.path, report]);
        let procExited = false;
        proc.wait_async(null, () => {
            procExited = true;
        });
        let res = null;
        let win = null;
        try {
            for (let i = 0; i < 100 && !res; i++) {
                await sleep(250);
                if (GLib.file_test(report, GLib.FileTest.EXISTS))
                    res = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(report)[1]));
                else if (procExited)
                    break;
            }
            win = global.get_window_actors().map(a => a.meta_window)
                .find(w => w.get_title() === ext.metadata.name) ?? null;
            if (win) {
                win.move_resize_frame(true, 560, 140, 800, 860);
                win.activate(global.get_current_time());
                await sleep(900);
                const e = await this.shot(shotName);
                e.box = rect(global.get_window_actors().find(a => a.meta_window === win));
            }
        } finally {
            proc.force_exit();
        }
        await sleep(300);
        return {...res ?? {ok: false, error: procExited ? 'prefs exited before writing report' : 'no report'}, window: !!win};
    }

    cpu() {
        const [, raw] = GLib.file_get_contents('/proc/self/stat');
        const f = new TextDecoder().decode(raw).split(') ')[1].split(' ');
        return Number(f[11]) + Number(f[12]); // utime + stime, clock ticks
    }

    notify(app, icon, summary, body) {
        return new Promise(resolve => Gio.DBus.session.call('org.freedesktop.Notifications',
            '/org/freedesktop/Notifications', 'org.freedesktop.Notifications', 'Notify',
            new GLib.Variant('(susssasa{sv}i)', [app, 0, icon, summary, body, [], {}, -1]),
            null, Gio.DBusCallFlags.NONE, 3000, null, (conn, res) => {
                try {
                    conn.call_finish(res);
                } catch (e) {
                    this.log(`notify: ${e}`);
                }
                resolve();
            }));
    }

    measureActivePanelButton(btn) {
        if (!btn)
            return null;
        const parent = btn.get_parent();
        return {
            panelBox: rect(Main.panel),
            islandBox: rect(parent),
            buttonBox: rect(btn),
            cls: btn.get_style_class_name?.() ?? '',
            notchLiquid: Boolean(parent?.has_style_class_name?.('bordeaux-liquid-notch')),
        };
    }

    measurePanel() {
        const p = Main.panel;
        const clock = p.statusArea.dateMenu._clockDisplay;
        const boxes = {};
        const islands = {};
        for (const [k, box] of [['left', p._leftBox], ['center', p._centerBox], ['right', p._rightBox]]) {
            islands[k] = rect(box);
            boxes[k] = box.get_children().filter(c => c.visible).map(c => {
                const btn = c.child ?? c;
                return {cls: btn.get_style_class_name?.() ?? '', box: rect(btn),
                    radius: btn.get_theme_node?.().get_border_radius(St.Corner.TOPLEFT)};
            });
        }
        return {height: p.height, clockPx: fontPx(clock), clockBox: rect(clock), islands, boxes, labels: labels(p)};
    }

    async liquidMotion() {
        const aura = Main.extensionManager.lookup(AURA_UUID)?.stateObj;
        const liquidMgr = aura?._liquid;
        const rightRec = liquidMgr?._notches?.get('right');
        const centerRec = liquidMgr?._notches?.get('center');
        const qs = Main.panel.statusArea.quickSettings;
        const dm = Main.panel.statusArea.dateMenu;
        if (!rightRec?.surface || !centerRec?.surface || !qs?.menu || !dm?.menu)
            throw new Error('bordeaux-aura liquid notch surfaces unavailable for liquid-motion trace');

        let activeAlign = 'right';
        let rightProbe = null;
        let centerProbe = null;
        const sampleSurface = () => {
            const isRight = activeAlign === 'right';
            const rec = isRight ? rightRec : centerRec;
            const probe = isRight ? rightProbe : centerProbe;
            const menu = isRight ? qs.menu : dm.menu;
            const surface = rec.surface;
            const u = probe?.uniforms ?? {};
            const liquidActor = stageRect(surface?.actor);
            const drawnNotch = liquidActor && Number.isFinite(u.u_notch_w) ? {
                x: r2(liquidActor.x + u.u_notch_x),
                y: r2(liquidActor.y + u.u_notch_y),
                w: r2(u.u_notch_w),
                h: r2(u.u_notch_h),
                r: r2(u.u_notch_radius ?? (u.u_notch_h * 0.5)),
            } : null;
            const drawnBody = liquidActor && Number.isFinite(u.u_body_w) ? {
                x: r2(liquidActor.x + u.u_body_x),
                y: r2(liquidActor.y + u.u_body_y),
                w: r2(u.u_body_w),
                h: r2(u.u_body_h),
                r: r2(u.u_body_radius ?? Math.min(22, Math.min(u.u_body_w, u.u_body_h) * 0.5)),
            } : null;
            const body = surface?._body;
            return {
                bx: {
                    align: activeAlign,
                    holderVis: Boolean(rec.holder?.visible),
                    anchor: stageRect(rec.anchor),
                    liquidActor,
                    liquidAlloc: allocSize(surface?.actor),
                    uSize: Number.isFinite(u.u_size_x) ? [r2(u.u_size_x), r2(u.u_size_y)] : null,
                    drawnNotch,
                    drawnBody,
                    hasBody: Number.isFinite(u.u_has_body) ? u.u_has_body >= 0.5 : null,
                    springBody: body ? {
                        x: r2(body.pos[0]),
                        y: r2(body.pos[1]),
                        w: r2(body.pos[2]),
                        h: r2(body.pos[3]),
                    } : null,
                    springVel: body ? [r2(body.vel[0]), r2(body.vel[1]), r2(body.vel[2]), r2(body.vel[3])] : null,
                    springTarget: body ? [r2(body.target[0]), r2(body.target[1]), r2(body.target[2]), r2(body.target[3])] : null,
                    motion: r3(u.u_motion ?? surface?._motion ?? 0),
                    since: r3(surface?._since),
                    isOpen: Boolean(surface?.isOpen),
                    settled: Boolean(body?.settled),
                    driver: driverOf(surface),
                    pacerFps: pacerFpsOf(surface),
                    drawCount: probe?.draws ?? 0,
                    resizeCount: probe?.resizes ?? 0,
                    paintCount: probe?.paints ?? 0,
                },
                menu: {
                    isOpen: Boolean(menu.isOpen),
                    mapped: Boolean(menu.box?.mapped),
                    hasAlloc: Boolean(menu.box?.has_allocation?.()),
                    rect: stageRect(menu.box),
                },
            };
        };

        const tracer = new FrameTracer({actor: Main.panel, sample: sampleSurface});
        rightProbe = tracer.probeLiquid('right', rightRec.surface);
        centerProbe = tracer.probeLiquid('center', centerRec.surface);

        try {
            qs.menu.close(false);
            dm.menu.close(false);
            await sleep(900);
            rightRec.surface.refreshMetrics?.();
            centerRec.surface.refreshMetrics?.();

            activeAlign = 'right';
            tracer.begin('qs-open');
            tracer.mark('open');
            qs.menu.open(true);
            await sleep(1100);
            tracer.end();

            tracer.begin('qs-close');
            tracer.mark('close');
            qs.menu.close(true);
            await sleep(1100);
            tracer.end();

            qs.menu.open(true);
            await sleep(1000);
            tracer.begin('qs-open-while-closing');
            tracer.mark('close');
            qs.menu.close(true);
            await sleep(110);
            tracer.mark('reopen');
            qs.menu.open(true);
            await sleep(1100);
            tracer.end();

            qs.menu.close(false);
            await sleep(1000);
            tracer.begin('qs-close-while-opening');
            tracer.mark('open');
            qs.menu.open(true);
            await sleep(110);
            tracer.mark('reclose');
            qs.menu.close(true);
            await sleep(1100);
            tracer.end();

            activeAlign = 'center';
            tracer.begin('cal-open');
            tracer.mark('open');
            dm.menu.open(true);
            await sleep(1100);
            tracer.end();

            tracer.begin('cal-close');
            tracer.mark('close');
            dm.menu.close(true);
            await sleep(1100);
            tracer.end();

            tracer.save(`${OUT}/trace.json`);
            this.metrics.liquidTrace = {
                segments: Object.keys(tracer._segments),
                frameCounts: tracer.frameCounts(),
            };
        } finally {
            tracer.destroy();
            qs.menu.close(false);
            dm.menu.close(false);
            await sleep(400);
        }
    }

    // Open the configured apps and lay their windows out away from the dock, so
    // intellihide keeps the dock up and the overview has windows to show.
    async openWindows() {
        const sys = Shell.AppSystem.get_default();
        for (const id of APPS) {
            const app = sys.lookup_app(id);
            if (!app) {
                this.log(`no app ${id}`);
                continue;
            }
            try {
                app.open_new_window(-1);
            } catch (e) {
                this.log(`launch ${id}: ${e}`);
            }
            await sleep(1500);
        }
        const normal = () => global.get_window_actors().map(a => a.meta_window)
            .filter(w => w.get_window_type() === Meta.WindowType.NORMAL);
        for (let i = 0; i < 40 && normal().length < APPS.length; i++)
            await sleep(500);
        await sleep(1500);
        const layout = [[430, 250, 980, 640], [760, 130, 960, 560], [1480, 560, 380, 560]];
        // Launch order can differ from stacking order on a cold session.
        const order = w => {
            const name = w.get_wm_class() ?? '';
            return /nautilus/i.test(name) ? 0 : /terminal/i.test(name) ? 1 : 2;
        };
        const wins = normal().sort((a, b) => order(a) - order(b));
        this.metrics.windows = wins.map(w => w.get_wm_class());
        wins.forEach((w, i) => {
            const [x, y, width, height] = layout[i % layout.length];
            if (w.maximized_horizontally || w.maximized_vertically)
                w.unmaximize(Meta.MaximizeFlags.BOTH);
            w.move_resize_frame(true, x, y, width, height);
        });
        await sleep(800);
        const term = wins.find(w => /terminal/i.test(w.get_wm_class() ?? '')) ?? wins[0];
        term?.activate(global.get_current_time());
        await sleep(800);
    }
}
