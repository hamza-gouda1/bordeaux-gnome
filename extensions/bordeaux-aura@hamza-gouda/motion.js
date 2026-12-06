// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Thick Atelier Motion Engine: fluid quart/cubic/quint/expo/back deceleration
// for GNOME Shell windows, workspace slides, BoxPointer popups, Quick Settings
// accordion menus, OSD overlays, and flush tiled-resize seam snapping.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BoxPointer, PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {OsdWindow} from 'resource:///org/gnome/shell/ui/osdWindow.js';

import {FramePacer, SpringValue, clamp} from './liquidLogic.js';
import {clutterModeFor, computeSeamSnap, enableUnredirect, hasOsdLevel, motionTimings} from './motionLogic.js';

function slideVector(side, distance) {
    switch (side) {
    case St.Side.TOP:
        return [0, -distance];
    case St.Side.BOTTOM:
        return [0, distance];
    case St.Side.LEFT:
        return [-distance, 0];
    case St.Side.RIGHT:
        return [distance, 0];
    default:
        return [0, -distance];
    }
}

function grabDirections(grabOp) {
    const op = grabOp & ~1024; // strip META_GRAB_OP_WINDOW_FLAG_UNCONSTRAINED
    const dirs = [];
    if (op === Meta.GrabOp.RESIZING_N || op === Meta.GrabOp.RESIZING_NW || op === Meta.GrabOp.RESIZING_NE)
        dirs.push('N');
    if (op === Meta.GrabOp.RESIZING_S || op === Meta.GrabOp.RESIZING_SW || op === Meta.GrabOp.RESIZING_SE)
        dirs.push('S');
    if (op === Meta.GrabOp.RESIZING_E || op === Meta.GrabOp.RESIZING_NE || op === Meta.GrabOp.RESIZING_SE)
        dirs.push('E');
    if (op === Meta.GrabOp.RESIZING_W || op === Meta.GrabOp.RESIZING_NW || op === Meta.GrabOp.RESIZING_SW)
        dirs.push('W');
    return dirs;
}

export class MotionEngine {
    constructor({getCfg, onOsdPulse = null}) {
        this._getCfg = getCfg;
        this._onOsdPulse = onOsdPulse;
        this._enabled = false;
        this._wmIds = [];
        this._grabEndId = 0;
        this._seamIdleId = 0;
        this._tilingSettings = null;
        this._overviewWaiters = [];
        this._overviewIdles = new Set();
        this._overviewClipIds = [];
        this._overviewClipState = new Map();
        this._overviewContainers = new Map();
        this._trackedActors = new Map();
        this._springAnims = new Set();
        this._origBpOpen = null;
        this._origBpClose = null;
        this._wrapBpOpen = null;
        this._wrapBpClose = null;
        this._origOsdShow = null;
        this._origOsdHide = null;
        this._origOsdSetLevel = null;
        this._wrapOsdShow = null;
        this._wrapOsdHide = null;
        this._wrapOsdSetLevel = null;
        this._hidingOsds = new Set();
        this._origWsSwitch = null;
        this._wrapWsSwitch = null;
        this._qtMenuProto = null;
        this._origQtOpen = null;
        this._origQtClose = null;
        this._wrapQtOpen = null;
        this._wrapQtClose = null;
        this._qsGridId = 0;
        this._wsAnimObj = null;
    }

    _runSpring(actor, {from, to, stiffness = 320, damping = 0.70, onStep, onComplete}) {
        actor?.__bxSpringCancel?.();
        if (!actor || !this._enabled) {
            onStep?.(to);
            onComplete?.();
            return;
        }
        const spring = new SpringValue(from);
        spring.aim(to);
        const pacer = new FramePacer(60);
        const timeline = new Clutter.Timeline({actor, duration: 1000, repeat_count: -1});
        let done = false;
        let frameId = 0;
        let destroyId = 0;
        const cancel = () => {
            if (done)
                return;
            done = true;
            this._springAnims.delete(cancel);
            if (actor.__bxSpringCancel === cancel)
                delete actor.__bxSpringCancel;
            try {
                timeline.stop();
                if (frameId)
                    timeline.disconnect(frameId);
                timeline.actor = null;
            } catch {
                // Timeline already gone.
            }
            try {
                if (destroyId)
                    actor.disconnect(destroyId);
            } catch {
                // Actor already gone.
            }
        };
        actor.__bxSpringCancel = cancel;
        this._springAnims.add(cancel);
        destroyId = actor.connect('destroy', cancel);
        frameId = timeline.connect('new-frame', () => {
            if (done || !this._enabled || !St.Settings.get().enable_animations) {
                if (!done && !St.Settings.get().enable_animations) {
                    onStep?.(to);
                    cancel();
                    onComplete?.();
                } else {
                    cancel();
                }
                return;
            }
            const dt = pacer.tick(GLib.get_monotonic_time());
            if (dt === 0)
                return;
            spring.step(dt, stiffness, damping);
            if (spring.settled) {
                onStep?.(to);
                cancel();
                onComplete?.();
                return;
            }
            onStep?.(spring.pos);
        });
        onStep?.(from);
        timeline.start();
    }

    _active() {
        const cfg = this._getCfg?.();
        return Boolean(this._enabled && cfg?.enabled && cfg?.thickAnimations && St.Settings.get().enable_animations);
    }

    _timings() {
        return motionTimings(this._getCfg?.()?.animationProfile);
    }

    _mode(name) {
        return clutterModeFor(Clutter, name);
    }

    _trackActor(actor) {
        if (!actor || this._trackedActors.has(actor))
            return;
        const rec = {destroyId: 0, dead: false};
        rec.destroyId = actor.connect?.('destroy', () => {
            rec.dead = true;
            this._trackedActors.delete(actor);
        }) ?? 0;
        this._trackedActors.set(actor, rec);
    }

    _isActorDead(actor) {
        const rec = this._trackedActors.get(actor);
        return rec ? rec.dead : false;
    }

    _untrackActor(actor) {
        const rec = this._trackedActors.get(actor);
        if (!rec)
            return;
        this._trackedActors.delete(actor);
        if (rec.destroyId && !rec.dead) {
            try {
                actor.disconnect?.(rec.destroyId);
            } catch {
                // Actor already destroyed.
            }
        }
    }

    enable() {
        if (this._enabled)
            return;
        this._enabled = true;
        this._hookWindowManager();
        this._hookWorkspaceSwitch();
        this._hookResizeSeamSnap();
        this._hookOverviewClip();
        this._patchBoxPointer();
        this._patchOsd();
        this._tryPatchQuickToggleMenu();
    }

    _hookOverviewClip() {
        if (this._overviewClipIds.length || !Main.overview?.connect)
            return;
        this._overviewClipIds.push(
            Main.overview.connect('showing', () => this._clipOverviewWindows()),
            Main.overview.connect('hidden', () => this._unclipOverviewWindows())
        );
        if (Main.overview.visible)
            this._clipOverviewWindows();
    }

    _clipPreview(preview) {
        const wc = preview?.window_container;
        if (!wc || this._overviewClipState.has(wc))
            return;
        const prev = Boolean(wc.clip_to_allocation);
        const did = wc.connect('destroy', () => this._overviewClipState.delete(wc));
        this._overviewClipState.set(wc, {prev, did});
        wc.clip_to_allocation = true;
    }

    _clipOverviewWindows() {
        if (!this._active())
            return;
        const views = Main.overview?._overview?._controls?._workspacesDisplay?._workspacesViews ?? [];
        for (const view of views) {
            for (const ws of view?._workspaces ?? []) {
                for (const preview of ws?._windows ?? [])
                    this._clipPreview(preview);
                const c = ws?._container;
                if (c && !this._overviewContainers.has(c)) {
                    const cid = c.connect('child-added', (_c, child) => this._clipPreview(child));
                    const did = c.connect('destroy', () => this._overviewContainers.delete(c));
                    this._overviewContainers.set(c, [cid, did]);
                }
            }
        }
    }

    _unclipOverviewWindows() {
        for (const [c, ids] of this._overviewContainers.entries()) {
            for (const id of ids) {
                try {
                    c.disconnect(id);
                } catch {
                    // Container already destroyed.
                }
            }
        }
        this._overviewContainers.clear();
        for (const [wc, rec] of this._overviewClipState.entries()) {
            try {
                wc.disconnect(rec.did);
                wc.clip_to_allocation = rec.prev;
            } catch {
                // Actor already destroyed.
            }
        }
        this._overviewClipState.clear();
    }

    _hookWindowManager() {
        const shellwm = global.window_manager;
        const wm = Main.wm;
        if (!shellwm || !wm)
            return;

        this._wmIds.push(shellwm.connect_after('map', (_s, actor) => this._onMap(wm, actor)));
        this._wmIds.push(shellwm.connect_after('destroy', (_s, actor) => this._onDestroy(wm, actor)));
        this._wmIds.push(shellwm.connect_after('minimize', (_s, actor) => this._onMinimize(wm, actor)));
        this._wmIds.push(shellwm.connect_after('unminimize', (_s, actor) => this._onUnminimize(wm, actor)));
        this._wmIds.push(shellwm.connect_after('size-changed', (_s, actor) => this._onSizeChanged(wm, actor)));
    }

    _onMap(wm, actor) {
        if (!this._active() || !actor)
            return;
        if (Main.overview?.visible) {
            const waiter = {actor, id: 0, destroyId: 0, dead: false};
            const cleanup = () => {
                if (waiter.id) {
                    try {
                        Main.overview?.disconnect(waiter.id);
                    } catch {
                        // Overview already gone.
                    }
                    waiter.id = 0;
                }
                if (waiter.destroyId && !waiter.dead) {
                    try {
                        actor.disconnect(waiter.destroyId);
                    } catch {
                        // Actor already gone.
                    }
                    waiter.destroyId = 0;
                }
                const idx = this._overviewWaiters.indexOf(waiter);
                if (idx >= 0)
                    this._overviewWaiters.splice(idx, 1);
            };
            waiter.destroyId = actor.connect('destroy', () => {
                waiter.dead = true;
                waiter.destroyId = 0;
                cleanup();
            });
            waiter.id = Main.overview.connect('hidden', () => {
                waiter.id = 0;
                cleanup();
                if (waiter.dead || !this._active())
                    return;
                const idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    this._overviewIdles.delete(idleId);
                    if (!waiter.dead && this._active() && wm._mapping?.has(actor))
                        this._applyMapEase(wm, actor);
                    return GLib.SOURCE_REMOVE;
                });
                GLib.Source.set_name_by_id(idleId, '[bordeaux-aura] overview-map');
                this._overviewIdles.add(idleId);
            });
            this._overviewWaiters.push(waiter);
            return;
        }
        if (wm._mapping?.has(actor))
            this._applyMapEase(wm, actor);
    }

    _applyMapEase(wm, actor) {
        if (!this._active() || actor.is_destroyed?.() || !wm._mapping?.has(actor))
            return;
        const t = this._timings();
        // Take over synchronously: removing while absent from _mapping suppresses early completed_map().
        wm._mapping.delete(actor);
        actor.remove_all_transitions();
        wm._mapping.add(actor);
        this._trackActor(actor);

        actor.set_pivot_point(0.5, 0.5);
        actor.scale_x = t.scaleIn;
        actor.scale_y = t.scaleIn;
        actor.translation_y = t.slideY;
        actor.opacity = 0;
        actor.ease({
            scale_x: 1,
            scale_y: 1,
            translation_y: 0,
            opacity: 255,
            duration: t.map,
            mode: this._mode(t.openMode),
            onStopped: () => {
                const dead = this._isActorDead(actor);
                this._untrackActor(actor);
                if (!dead) {
                    actor.set_pivot_point?.(0, 0);
                    actor.set_scale?.(1, 1);
                    actor.set_translation?.(0, 0, 0);
                    wm._mapWindowDone(global.window_manager, actor);
                }
            },
        });
    }

    _onDestroy(wm, actor) {
        if (!this._active() || !actor || !wm._destroying?.has(actor))
            return;
        const t = this._timings();
        wm._destroying.delete(actor);
        actor.remove_all_transitions();
        wm._destroying.add(actor);
        this._trackActor(actor);

        actor.set_pivot_point(0.5, 0.5);
        actor.ease({
            scale_x: t.scaleIn,
            scale_y: t.scaleIn,
            translation_y: Math.round(t.slideY * 0.75),
            opacity: 0,
            duration: t.destroy,
            mode: this._mode(t.closeMode),
            onStopped: () => {
                const dead = this._isActorDead(actor);
                this._untrackActor(actor);
                if (!dead)
                    wm._destroyWindowDone(global.window_manager, actor);
            },
        });
    }

    _retuneActor(actor, durationMs, mode) {
        if (!actor)
            return false;
        const dur = Math.round(durationMs * (St.Settings.get().slow_down_factor || 1));
        let touched = false;
        for (const prop of ['x', 'y', 'scale-x', 'scale-y', 'translation-x', 'translation-y', 'opacity']) {
            const tr = actor.get_transition?.(prop);
            if (tr) {
                tr.set_duration(dur);
                tr.set_progress_mode(mode);
                touched = true;
            }
        }
        return touched;
    }

    _onMinimize(wm, actor) {
        if (!this._active() || !actor || !wm._minimizing?.has(actor))
            return;
        const t = this._timings();
        const mode = this._mode(t.openMode);
        if (this._retuneActor(actor, t.minimize, mode))
            return;
        wm._minimizing.delete(actor);
        actor.remove_all_transitions();
        wm._minimizing.add(actor);
        this._trackActor(actor);

        actor.set_pivot_point(0.5, 1.0);
        actor.ease({
            scale_x: 0.88,
            scale_y: 0.88,
            translation_y: Math.round(t.slideY * 1.4),
            opacity: 0,
            duration: t.minimize,
            mode,
            onStopped: () => {
                const dead = this._isActorDead(actor);
                this._untrackActor(actor);
                if (!dead)
                    wm._minimizeWindowDone(global.window_manager, actor);
            },
        });
    }

    _onUnminimize(wm, actor) {
        if (!this._active() || !actor || !wm._unminimizing?.has(actor))
            return;
        const t = this._timings();
        const mode = this._mode(t.openMode);
        if (this._retuneActor(actor, t.unminimize, mode))
            return;
        wm._unminimizing.delete(actor);
        actor.remove_all_transitions();
        wm._unminimizing.add(actor);
        this._trackActor(actor);

        actor.set_pivot_point(0.5, 1.0);
        actor.scale_x = 0.90;
        actor.scale_y = 0.90;
        actor.translation_y = Math.round(t.slideY * 1.2);
        actor.opacity = 0;
        actor.ease({
            scale_x: 1,
            scale_y: 1,
            translation_y: 0,
            opacity: 255,
            duration: t.unminimize,
            mode,
            onStopped: () => {
                const dead = this._isActorDead(actor);
                this._untrackActor(actor);
                if (!dead) {
                    actor.set_pivot_point?.(0, 0);
                    actor.set_scale?.(1, 1);
                    actor.set_translation?.(0, 0, 0);
                    wm._unminimizeWindowDone(global.window_manager, actor);
                }
            },
        });
    }

    _onSizeChanged(wm, actor) {
        if (!this._active() || !actor || !wm._resizing?.has(actor))
            return;
        const t = this._timings();
        const mode = this._mode(t.openMode);
        this._retuneActor(actor.__animationInfo?.clone, t.size, mode);
        if (this._retuneActor(actor, t.size, mode))
            return;
        wm._resizing.delete(actor);
        actor.remove_all_transitions();
        wm._resizing.add(actor);
        this._trackActor(actor);

        actor.ease({
            scale_x: 1,
            scale_y: 1,
            translation_x: 0,
            translation_y: 0,
            opacity: 255,
            duration: t.size,
            mode,
            onStopped: () => {
                const dead = this._isActorDead(actor);
                this._untrackActor(actor);
                if (!dead) {
                    actor.set_pivot_point?.(0, 0);
                    actor.set_scale?.(1, 1);
                    actor.set_translation?.(0, 0, 0);
                    wm._sizeChangeWindowDone(global.window_manager, actor);
                }
            },
        });
    }

    _hookWorkspaceSwitch() {
        const wsAnim = Main.wm?._workspaceAnimation;
        if (!wsAnim?.animateSwitch || this._origWsSwitch)
            return;
        const engine = this;
        const orig = wsAnim.animateSwitch;
        this._wsAnimObj = wsAnim;
        this._origWsSwitch = orig;
        this._wrapWsSwitch = function (from, to, direction, onComplete) {
            orig.call(this, from, to, direction, onComplete);
            if (!engine._active())
                return;
            const t = engine._timings();
            const dur = Math.round(t.workspace * (St.Settings.get().slow_down_factor || 1));
            const mode = engine._mode(t.openMode);
            for (const group of this._monitorGroups ?? []) {
                const tr = group?.get_transition?.('progress');
                if (tr) {
                    tr.set_duration(dur);
                    tr.set_progress_mode(mode);
                }
            }
        };
        wsAnim.animateSwitch = this._wrapWsSwitch;
    }

    _windowGapZero() {
        if (!this._tilingSettings) {
            const schema = Gio.SettingsSchemaSource.get_default()?.lookup('org.gnome.shell.extensions.tiling-assistant', true);
            if (schema)
                this._tilingSettings = new Gio.Settings({settings_schema: schema});
        }
        if (!this._tilingSettings)
            return true;
        try {
            return this._tilingSettings.get_int('window-gap') === 0;
        } catch {
            return true;
        }
    }

    _hookResizeSeamSnap() {
        if (this._grabEndId || !global.display)
            return;
        this._grabEndId = global.display.connect('grab-op-end', (_d, win, grabOp) => {
            const cfg = this._getCfg?.();
            if (!this._enabled || !cfg?.enabled || !cfg?.fixTiledResizeGap || !win)
                return;
            const dirs = grabDirections(grabOp);
            if (!dirs.length || !this._windowGapZero())
                return;
            if (this._seamIdleId) {
                GLib.source_remove(this._seamIdleId);
                this._seamIdleId = 0;
            }
            this._seamIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._seamIdleId = 0;
                this._snapSeamFor(win, dirs);
                return GLib.SOURCE_REMOVE;
            });
            GLib.Source.set_name_by_id(this._seamIdleId, '[bordeaux-aura] seam-snap');
        });
    }

    _snapSeamFor(win, dirs) {
        try {
            if (!win || win.minimized)
                return;
            const isTiled = Boolean(win.tiledRect || win.get_tile_match?.() ||
                win.get_maximized?.() === Meta.MaximizeFlags.VERTICAL);
            if (!isTiled)
                return;
            const ws = win.get_workspace?.() ?? global.workspace_manager?.get_active_workspace?.();
            const mon = win.get_monitor?.();
            const r = win.get_frame_rect();
            const resizedRect = {x: r.x, y: r.y, width: r.width, height: r.height};
            const byId = new Map();
            const candidates = [];
            for (const other of ws?.list_windows?.() ?? []) {
                if (!other || other === win || other.minimized)
                    continue;
                if (other.get_monitor?.() !== mon || other.window_type !== Meta.WindowType.NORMAL)
                    continue;
                const fr = other.get_frame_rect();
                const id = other.get_id();
                byId.set(id, other);
                candidates.push({id, rect: {x: fr.x, y: fr.y, width: fr.width, height: fr.height}});
            }
            const updates = computeSeamSnap(resizedRect, dirs, candidates);
            for (const u of updates) {
                const partner = byId.get(u.id);
                partner?.move_resize_frame?.(false, u.rect.x, u.rect.y, u.rect.width, u.rect.height);
            }
        } catch {
            // Window closed before idle ran.
        }
    }

    _patchBoxPointer() {
        if (this._origBpOpen)
            return;
        const engine = this;
        this._origBpOpen = BoxPointer.prototype.open;
        this._origBpClose = BoxPointer.prototype.close;

        this._wrapBpOpen = function (animate, onComplete) {
            const cfg = engine._getCfg?.();
            const isLiquidMenu = Boolean(
                this.has_style_class_name?.('bordeaux-liquid-menu') &&
                engine._enabled && cfg?.enabled && cfg?.liquidSurfaces && cfg?.liquidNotches);
            const isFallbackSlab = Boolean(this.bin?.child?.has_style_class_name?.('bordeaux-liquid-slab'));
            if (isLiquidMenu && !isFallbackSlab) {
                this.remove_all_transitions();
                this.set_scale(1, 1);
                this.translation_x = 0;
                this.translation_y = 0;
                this.opacity = 255;
                engine._origBpOpen.call(this, PopupAnimation.NONE, onComplete);
                if (this.bin) {
                    this.bin.remove_transition('opacity');
                    if (animate !== PopupAnimation.NONE && St.Settings.get().enable_animations) {
                        const isSwitch = animate === PopupAnimation.FADE;
                        const delay = isSwitch ? 45 : 105;
                        const duration = isSwitch ? 120 : 145;
                        this.bin.opacity = 0;
                        this.bin.ease({
                            opacity: 255,
                            delay,
                            duration,
                            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                        });
                    } else {
                        this.bin.opacity = 255;
                    }
                }
                return;
            }
            if (!engine._active() || animate === PopupAnimation.NONE ||
                (this.has_style_class_name?.('bordeaux-liquid-menu') && !isFallbackSlab) ||
                this.has_style_class_name?.('hippocrene-menu'))
                return engine._origBpOpen.call(this, animate, onComplete);

            const t = engine._timings();
            const [dx, dy] = slideVector(this._arrowSide, t.popupSlideY);
            this.remove_all_transitions();
            this.set_pivot_point(0.5, this._arrowSide === St.Side.BOTTOM ? 1.0 : 0.0);
            this.opacity = 0;
            this.translation_x = dx;
            this.translation_y = dy;
            this.set_scale(t.popupScale, t.popupScale);
            this._muteKeys = true;
            this._muteInput = true;
            this.show();

            this.ease({
                opacity: 255,
                scale_x: 1,
                scale_y: 1,
                translation_x: 0,
                translation_y: 0,
                duration: t.popupOpen,
                mode: engine._mode(t.popupMode),
                onStopped: () => {
                    this._muteKeys = false;
                    this._muteInput = false;
                    onComplete?.();
                },
            });
        };

        this._wrapBpClose = function (animate, onComplete) {
            const cfg = engine._getCfg?.();
            const isLiquidMenu = Boolean(
                this.has_style_class_name?.('bordeaux-liquid-menu') &&
                engine._enabled && cfg?.enabled && cfg?.liquidSurfaces && cfg?.liquidNotches);
            const isFallbackSlab = Boolean(this.bin?.child?.has_style_class_name?.('bordeaux-liquid-slab'));
            if (isLiquidMenu && !isFallbackSlab) {
                if (this.bin) {
                    this.bin.remove_transition('opacity');
                    this.bin.opacity = 255;
                }
                return engine._origBpClose.call(this, PopupAnimation.NONE, onComplete);
            }
            if (!engine._active() || animate === PopupAnimation.NONE ||
                animate === PopupAnimation.FADE ||
                (this.has_style_class_name?.('bordeaux-liquid-menu') && !isFallbackSlab) ||
                this.has_style_class_name?.('hippocrene-menu'))
                return engine._origBpClose.call(
                    this, animate === PopupAnimation.FADE ? PopupAnimation.NONE : animate, onComplete);

            if (!this.visible) {
                onComplete?.();
                return;
            }
            const t = engine._timings();
            const [dx, dy] = slideVector(this._arrowSide, Math.round(t.popupSlideY * 0.75));
            this.remove_all_transitions();
            this._muteKeys = true;
            this._muteInput = true;

            this.ease({
                opacity: 0,
                scale_x: t.popupScale,
                scale_y: t.popupScale,
                translation_x: dx,
                translation_y: dy,
                duration: t.popupClose,
                mode: engine._mode(t.closeMode),
                onStopped: () => {
                    this._muteKeys = false;
                    this._muteInput = false;
                    this.hide();
                    this.opacity = 255;
                    this.set_scale(1, 1);
                    this.translation_x = 0;
                    this.translation_y = 0;
                    onComplete?.();
                },
            });
        };

        BoxPointer.prototype.open = this._wrapBpOpen;
        BoxPointer.prototype.close = this._wrapBpClose;
    }

    _patchOsd() {
        if (this._origOsdShow)
            return;
        const engine = this;
        this._origOsdShow = OsdWindow.prototype.show;
        this._origOsdHide = OsdWindow.prototype._hide;
        this._origOsdSetLevel = OsdWindow.prototype.setLevel;

        this._wrapOsdShow = function () {
            const wasVisible = this.visible;
            // Shown again while fading out: drop the fade so its end cannot hide the new OSD.
            const revived = engine._hidingOsds.delete(this);
            if (revived)
                this._hbox?.remove_all_transitions();
            engine._origOsdShow.call(this);
            if (revived && !engine._active())
                engine._resetOsdBox(this);
            if (!engine._active() || (wasVisible && !revived) || !this.visible || !this._hbox)
                return;
            const t = engine._timings();
            this._hbox.__bxSpringCancel?.();
            this._hbox.remove_all_transitions();
            this._hbox.set_pivot_point(0.5, 1.0);
            if (t.useSpring && !revived) {
                engine._runSpring(this._hbox, {
                    from: 0,
                    to: 1,
                    stiffness: 340,
                    damping: 0.68,
                    onStep: v => {
                        const s = 0.92 + 0.08 * v;
                        this._hbox.set_scale(s, s);
                        this._hbox.translation_y = t.popupSlideY * (1 - v);
                        this._hbox.opacity = Math.round(clamp(v * 255, 0, 255));
                    },
                });
                return;
            }
            if (!revived) {
                this._hbox.opacity = 0;
                this._hbox.translation_y = t.popupSlideY;
                this._hbox.set_scale(0.94, 0.94);
            }
            this._hbox.ease({
                opacity: 255,
                translation_y: 0,
                scale_x: 1,
                scale_y: 1,
                duration: t.osdShow,
                mode: engine._mode(t.popupMode),
            });
        };

        this._wrapOsdHide = function () {
            if (!engine._active() || !this._hbox)
                return engine._origOsdHide.call(this);
            const t = engine._timings();
            this._hideTimeoutId = 0;
            engine._hidingOsds.add(this);
            this._hbox.__bxSpringCancel?.();
            this._hbox.remove_all_transitions();
            this._hbox.ease({
                opacity: 0,
                translation_y: Math.round(t.popupSlideY * 0.7),
                scale_x: 0.95,
                scale_y: 0.95,
                duration: t.osdHide,
                mode: engine._mode(t.closeMode),
                onStopped: () => engine._finishOsdHide(this),
            });
            return GLib.SOURCE_REMOVE;
        };

        this._wrapOsdSetLevel = function (value) {
            if (!engine._active() || !this._level)
                return engine._origOsdSetLevel.call(this, value);
            const t = engine._timings();
            const show = hasOsdLevel(value);
            this._level.visible = show;
            if (show) {
                if (this.visible) {
                    engine._onOsdPulse?.(this);
                    this._level.ease_property('value', value, {
                        duration: t.osdLevel,
                        mode: engine._mode(t.openMode),
                    });
                } else {
                    this._level.value = value;
                }
            }
            this._updateBoxVisibility?.();
        };

        OsdWindow.prototype.show = this._wrapOsdShow;
        OsdWindow.prototype._hide = this._wrapOsdHide;
        OsdWindow.prototype.setLevel = this._wrapOsdSetLevel;
    }

    _resetOsdBox(osd) {
        osd._hbox.__bxSpringCancel?.();
        osd._hbox.remove_all_transitions();
        osd._hbox.opacity = 255;
        osd._hbox.set_scale(1, 1);
        osd._hbox.translation_y = 0;
    }

    _finishOsdHide(osd) {
        if (!this._hidingOsds.delete(osd))
            return;
        this._resetOsdBox(osd);
        osd._reset();
        enableUnredirect(Meta, global);
    }

    _tryPatchQuickToggleMenu() {
        const qs = Main.panel?.statusArea?.quickSettings;
        if (!qs?.menu?._grid)
            return;
        const attachFromGrid = () => {
            if (this._qtMenuProto)
                return true;
            for (const child of qs.menu._grid.get_children()) {
                if (child?.menu?.open && child?.menu?.close) {
                    this._patchQuickToggleMenuProto(Object.getPrototypeOf(child.menu));
                    return true;
                }
            }
            return false;
        };
        if (!attachFromGrid() && !this._qsGridId) {
            this._qsGridId = qs.menu._grid.connect('child-added', () => {
                if (attachFromGrid() && this._qsGridId) {
                    try {
                        qs.menu._grid.disconnect(this._qsGridId);
                    } catch {
                        // Grid destroyed during disable.
                    }
                    this._qsGridId = 0;
                }
            });
        }
    }

    _patchQuickToggleMenuProto(proto) {
        if (!proto || this._qtMenuProto)
            return;
        const engine = this;
        this._qtMenuProto = proto;
        this._origQtOpen = proto.open;
        this._origQtClose = proto.close;

        this._wrapQtOpen = function (animate) {
            if (!engine._active() || animate === PopupAnimation.NONE || this.isOpen)
                return engine._origQtOpen.call(this, animate);

            this.actor.__bxSpringCancel?.();
            this.actor.remove_all_transitions();
            this.actor.height = -1;
            if (this.box) {
                this.box.remove_all_transitions?.();
                this.box.opacity = 255;
            }
            this.actor.show();
            this.isOpen = true;
            this.emit('open-state-changed', true);

            const t = engine._timings();
            const [, natHeight] = this.actor.get_preferred_height(-1);
            const prevClip = this.actor.clip_to_allocation;
            this.actor.clip_to_allocation = true;
            if (t.useSpring && natHeight > 0) {
                engine._runSpring(this.actor, {
                    from: 0,
                    to: 1,
                    stiffness: 310,
                    damping: 0.72,
                    onStep: v => {
                        this.actor.height = Math.max(0, Math.round(natHeight * v));
                        this.actor.opacity = Math.round(clamp(v * 255, 0, 255));
                        this.actor.translation_y = -6 * (1 - v);
                    },
                    onComplete: () => {
                        this.actor.clip_to_allocation = prevClip;
                        this.actor.height = -1;
                        this.actor.opacity = 255;
                        this.actor.translation_y = 0;
                    },
                });
                return;
            }
            this.actor.height = 0;
            this.actor.opacity = 0;
            this.actor.translation_y = -6;
            this.actor.ease({
                height: natHeight,
                opacity: 255,
                translation_y: 0,
                duration: t.subMenu,
                mode: engine._mode(t.openMode),
                onStopped: () => {
                    this.actor.clip_to_allocation = prevClip;
                    this.actor.height = -1;
                    this.actor.opacity = 255;
                    this.actor.translation_y = 0;
                },
            });
        };

        this._wrapQtClose = function (animate) {
            if (!engine._active() || animate === PopupAnimation.NONE || !this.isOpen)
                return engine._origQtClose.call(this, animate);

            this.isOpen = false;
            this.emit('open-state-changed', false);

            const t = engine._timings();
            this.actor.__bxSpringCancel?.();
            this.actor.remove_all_transitions();
            const prevClip = this.actor.clip_to_allocation;
            this.actor.clip_to_allocation = true;
            this.actor.ease({
                height: 0,
                opacity: 0,
                translation_y: -6,
                duration: Math.round(t.subMenu * 0.78),
                mode: engine._mode(t.closeMode),
                onStopped: () => {
                    this.actor.clip_to_allocation = prevClip;
                    this.actor.hide();
                    this.actor.height = -1;
                    this.actor.opacity = 255;
                    this.actor.translation_y = 0;
                    this.emit('menu-closed');
                },
            });
        };

        proto.open = this._wrapQtOpen;
        proto.close = this._wrapQtClose;
    }

    destroy() {
        this._enabled = false;
        for (const cancel of [...this._springAnims])
            cancel();
        this._springAnims.clear();
        for (const id of this._overviewIdles)
            GLib.source_remove(id);
        this._overviewIdles.clear();
        if (this._seamIdleId) {
            GLib.source_remove(this._seamIdleId);
            this._seamIdleId = 0;
        }
        if (this._grabEndId) {
            try {
                global.display?.disconnect(this._grabEndId);
            } catch {
                // Already disconnected.
            }
            this._grabEndId = 0;
        }
        this._tilingSettings = null;
        const shellwm = global.window_manager;
        for (const id of this._wmIds) {
            try {
                shellwm?.disconnect(id);
            } catch {
                // Already disconnected.
            }
        }
        this._wmIds = [];
        for (const waiter of this._overviewWaiters.splice(0)) {
            waiter.dead = true;
            try {
                if (waiter.id)
                    Main.overview?.disconnect(waiter.id);
            } catch {
                // Overview already gone.
            }
            try {
                if (waiter.destroyId)
                    waiter.actor?.disconnect(waiter.destroyId);
            } catch {
                // Actor already gone.
            }
        }

        if (this._qsGridId) {
            try {
                Main.panel?.statusArea?.quickSettings?.menu?._grid?.disconnect(this._qsGridId);
            } catch {
                // Already gone.
            }
            this._qsGridId = 0;
        }

        this._unclipOverviewWindows();
        for (const id of this._overviewClipIds.splice(0)) {
            try {
                Main.overview?.disconnect(id);
            } catch {
                // Overview already gone.
            }
        }
        for (const [actor, rec] of [...this._trackedActors.entries()]) {
            try {
                if (rec.destroyId && !rec.dead)
                    actor.disconnect?.(rec.destroyId);
                if (!rec.dead) {
                    actor.remove_all_transitions();
                    actor.set_pivot_point?.(0, 0);
                    actor.set_scale?.(1, 1);
                    actor.set_translation?.(0, 0, 0);
                }
            } catch {
                // Actor already destroyed.
            }
        }
        this._trackedActors.clear();

        if (this._wsAnimObj && this._origWsSwitch) {
            if (this._wsAnimObj.animateSwitch === this._wrapWsSwitch)
                this._wsAnimObj.animateSwitch = this._origWsSwitch;
            this._wsAnimObj = null;
            this._origWsSwitch = null;
            this._wrapWsSwitch = null;
        }

        if (this._origBpOpen) {
            if (BoxPointer.prototype.open === this._wrapBpOpen)
                BoxPointer.prototype.open = this._origBpOpen;
            if (BoxPointer.prototype.close === this._wrapBpClose)
                BoxPointer.prototype.close = this._origBpClose;
            this._origBpOpen = null;
            this._origBpClose = null;
            this._wrapBpOpen = null;
            this._wrapBpClose = null;
        }

        if (this._origOsdShow) {
            if (OsdWindow.prototype.show === this._wrapOsdShow)
                OsdWindow.prototype.show = this._origOsdShow;
            if (OsdWindow.prototype._hide === this._wrapOsdHide)
                OsdWindow.prototype._hide = this._origOsdHide;
            if (OsdWindow.prototype.setLevel === this._wrapOsdSetLevel)
                OsdWindow.prototype.setLevel = this._origOsdSetLevel;
            this._origOsdShow = null;
            this._origOsdHide = null;
            this._origOsdSetLevel = null;
            this._wrapOsdShow = null;
            this._wrapOsdHide = null;
            this._wrapOsdSetLevel = null;
        }
        for (const osd of Main.osdWindowManager?._osdWindows ?? []) {
            if (!osd?._hbox)
                continue;
            // Stopping a fade-out skips its onStopped, which would leave the OSD on
            // screen and unredirection off, so finish the hide here.
            if (this._hidingOsds.has(osd))
                this._finishOsdHide(osd);
            else
                this._resetOsdBox(osd);
        }
        this._hidingOsds.clear();

        if (this._qtMenuProto && this._origQtOpen) {
            if (this._qtMenuProto.open === this._wrapQtOpen)
                this._qtMenuProto.open = this._origQtOpen;
            if (this._qtMenuProto.close === this._wrapQtClose)
                this._qtMenuProto.close = this._origQtClose;
            this._qtMenuProto = null;
            this._origQtOpen = null;
            this._origQtClose = null;
            this._wrapQtOpen = null;
            this._wrapQtClose = null;
        }
    }
}
