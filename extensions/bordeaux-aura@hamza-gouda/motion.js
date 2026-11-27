// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Thick Atelier Motion Engine: weighted EASE_OUT_EXPO / EASE_OUT_QUINT
// deceleration for GNOME Shell windows, workspace slides, BoxPointer popups,
// Quick Settings accordion menus, and OSD overlays.

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BoxPointer, PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {OsdWindow} from 'resource:///org/gnome/shell/ui/osdWindow.js';

import {motionTimings} from './motionLogic.js';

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

export class MotionEngine {
    constructor({getCfg}) {
        this._getCfg = getCfg;
        this._enabled = false;
        this._wmIds = [];
        this._overviewWaiters = [];
        this._trackedActors = new Set();
        this._origBpOpen = null;
        this._origBpClose = null;
        this._origOsdShow = null;
        this._origOsdHide = null;
        this._origOsdSetLevel = null;
        this._origWsSwitch = null;
        this._qtMenuProto = null;
        this._origQtOpen = null;
        this._origQtClose = null;
        this._qsGridId = 0;
        this._wsAnimObj = null;
    }

    _active() {
        const cfg = this._getCfg?.();
        return Boolean(this._enabled && cfg?.enabled && cfg?.thickAnimations && St.Settings.get().enable_animations);
    }

    _timings() {
        return motionTimings(this._getCfg?.()?.animationProfile);
    }

    enable() {
        if (this._enabled)
            return;
        this._enabled = true;
        this._hookWindowManager();
        this._hookWorkspaceSwitch();
        this._patchBoxPointer();
        this._patchOsd();
        this._tryPatchQuickToggleMenu();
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

    async _onMap(wm, actor) {
        if (!this._active() || !actor)
            return;
        if (Main.overview?.visible) {
            await new Promise(resolve => {
                const waiter = {resolve, id: 0};
                waiter.id = Main.overview.connect('hidden', () => {
                    try {
                        Main.overview.disconnect(waiter.id);
                    } catch {
                        // Overview already gone.
                    }
                    const idx = this._overviewWaiters.indexOf(waiter);
                    if (idx >= 0)
                        this._overviewWaiters.splice(idx, 1);
                    resolve();
                });
                this._overviewWaiters.push(waiter);
            });
        }
        await Promise.resolve();
        if (!this._active() || actor.is_destroyed?.() || !wm._mapping?.has(actor))
            return;

        const t = this._timings();
        // Take over safely: removing while absent from _mapping suppresses early completed_map().
        wm._mapping.delete(actor);
        actor.remove_all_transitions();
        wm._mapping.add(actor);
        this._trackedActors.add(actor);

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
            mode: Clutter.AnimationMode.EASE_OUT_EXPO,
            onStopped: () => {
                this._trackedActors.delete(actor);
                wm._mapWindowDone(global.window_manager, actor);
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
        this._trackedActors.add(actor);

        actor.set_pivot_point(0.5, 0.5);
        actor.ease({
            scale_x: t.scaleIn,
            scale_y: t.scaleIn,
            translation_y: Math.round(t.slideY * 0.75),
            opacity: 0,
            duration: t.destroy,
            mode: Clutter.AnimationMode.EASE_OUT_QUINT,
            onStopped: () => {
                this._trackedActors.delete(actor);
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
        if (this._retuneActor(actor, t.minimize, Clutter.AnimationMode.EASE_OUT_EXPO))
            return;
        wm._minimizing.delete(actor);
        actor.remove_all_transitions();
        wm._minimizing.add(actor);
        this._trackedActors.add(actor);

        actor.set_pivot_point(0.5, 1.0);
        actor.ease({
            scale_x: 0.86,
            scale_y: 0.86,
            translation_y: Math.round(t.slideY * 1.4),
            opacity: 0,
            duration: t.minimize,
            mode: Clutter.AnimationMode.EASE_OUT_EXPO,
            onStopped: () => {
                this._trackedActors.delete(actor);
                wm._minimizeWindowDone(global.window_manager, actor);
            },
        });
    }

    _onUnminimize(wm, actor) {
        if (!this._active() || !actor || !wm._unminimizing?.has(actor))
            return;
        const t = this._timings();
        if (this._retuneActor(actor, t.unminimize, Clutter.AnimationMode.EASE_OUT_EXPO))
            return;
        wm._unminimizing.delete(actor);
        actor.remove_all_transitions();
        wm._unminimizing.add(actor);
        this._trackedActors.add(actor);

        actor.set_pivot_point(0.5, 1.0);
        actor.scale_x = 0.88;
        actor.scale_y = 0.88;
        actor.translation_y = Math.round(t.slideY * 1.2);
        actor.opacity = 0;
        actor.ease({
            scale_x: 1,
            scale_y: 1,
            translation_y: 0,
            opacity: 255,
            duration: t.unminimize,
            mode: Clutter.AnimationMode.EASE_OUT_EXPO,
            onStopped: () => {
                this._trackedActors.delete(actor);
                wm._unminimizeWindowDone(global.window_manager, actor);
            },
        });
    }

    _onSizeChanged(wm, actor) {
        if (!this._active() || !actor || !wm._resizing?.has(actor))
            return;
        const t = this._timings();
        const mode = Clutter.AnimationMode.EASE_OUT_EXPO;
        this._retuneActor(actor.__animationInfo?.clone, t.size, mode);
        if (this._retuneActor(actor, t.size, mode))
            return;
        wm._resizing.delete(actor);
        actor.remove_all_transitions();
        wm._resizing.add(actor);
        this._trackedActors.add(actor);

        actor.ease({
            scale_x: 1,
            scale_y: 1,
            translation_x: 0,
            translation_y: 0,
            opacity: 255,
            duration: t.size,
            mode,
            onStopped: () => {
                this._trackedActors.delete(actor);
                wm._sizeChangeWindowDone(global.window_manager, actor);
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
        wsAnim.animateSwitch = function (from, to, direction, onComplete) {
            orig.call(this, from, to, direction, onComplete);
            if (!engine._active())
                return;
            const dur = Math.round(engine._timings().workspace * (St.Settings.get().slow_down_factor || 1));
            for (const group of this._monitorGroups ?? []) {
                const tr = group?.get_transition?.('progress');
                if (tr) {
                    tr.set_duration(dur);
                    tr.set_progress_mode(Clutter.AnimationMode.EASE_OUT_EXPO);
                }
            }
        };
    }

    _patchBoxPointer() {
        if (this._origBpOpen)
            return;
        const engine = this;
        this._origBpOpen = BoxPointer.prototype.open;
        this._origBpClose = BoxPointer.prototype.close;

        BoxPointer.prototype.open = function (animate, onComplete) {
            if (!engine._active() || animate === PopupAnimation.NONE)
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
                mode: Clutter.AnimationMode.EASE_OUT_EXPO,
                onStopped: () => {
                    this._muteKeys = false;
                    this._muteInput = false;
                    onComplete?.();
                },
            });
        };

        BoxPointer.prototype.close = function (animate, onComplete) {
            if (!engine._active() || animate === PopupAnimation.NONE)
                return engine._origBpClose.call(this, animate, onComplete);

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
                mode: Clutter.AnimationMode.EASE_OUT_QUINT,
                onStopped: () => {
                    this.hide();
                    this.opacity = 255;
                    this.set_scale(1, 1);
                    this.translation_x = 0;
                    this.translation_y = 0;
                    onComplete?.();
                },
            });
        };
    }

    _patchOsd() {
        if (this._origOsdShow)
            return;
        const engine = this;
        this._origOsdShow = OsdWindow.prototype.show;
        this._origOsdHide = OsdWindow.prototype._hide;
        this._origOsdSetLevel = OsdWindow.prototype.setLevel;

        OsdWindow.prototype.show = function () {
            const wasVisible = this.visible;
            engine._origOsdShow.call(this);
            if (!engine._active() || wasVisible || !this.visible || !this._hbox)
                return;
            const t = engine._timings();
            this._hbox.remove_all_transitions();
            this._hbox.set_pivot_point(0.5, 1.0);
            this._hbox.opacity = 0;
            this._hbox.translation_y = t.popupSlideY;
            this._hbox.set_scale(0.92, 0.92);
            this._hbox.ease({
                opacity: 255,
                translation_y: 0,
                scale_x: 1,
                scale_y: 1,
                duration: t.osdShow,
                mode: Clutter.AnimationMode.EASE_OUT_EXPO,
            });
        };

        OsdWindow.prototype._hide = function () {
            if (!engine._active() || !this._hbox)
                return engine._origOsdHide.call(this);
            this._hideTimeoutId = 0;
            this._hbox.remove_all_transitions();
            this._hbox.ease({
                opacity: 0,
                translation_y: Math.round(engine._timings().popupSlideY * 0.7),
                scale_x: 0.94,
                scale_y: 0.94,
                duration: engine._timings().osdHide,
                mode: Clutter.AnimationMode.EASE_OUT_QUINT,
                onComplete: () => {
                    this._hbox.set_scale(1, 1);
                    this._hbox.translation_y = 0;
                    this._reset();
                    Meta.enable_unredirect_for_display(global.display);
                },
            });
        };

        OsdWindow.prototype.setLevel = function (value) {
            if (!engine._active() || !this._level)
                return engine._origOsdSetLevel.call(this, value);
            this._level.visible = value !== undefined;
            if (value !== undefined) {
                this._level.ease_property('value', value, {
                    duration: engine._timings().osdLevel,
                    mode: Clutter.AnimationMode.EASE_OUT_EXPO,
                });
            }
        };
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

        proto.open = function (animate) {
            if (!engine._active() || animate === PopupAnimation.NONE || this.isOpen)
                return engine._origQtOpen.call(this, animate);

            this.actor.show();
            this.isOpen = true;
            this.emit('open-state-changed', true);

            const t = engine._timings();
            const [, natHeight] = this.actor.get_preferred_height(-1);
            this.actor.height = 0;
            this.actor.opacity = 0;
            this.actor.translation_y = -6;
            this.actor.ease({
                height: natHeight,
                opacity: 255,
                translation_y: 0,
                duration: t.subMenu,
                mode: Clutter.AnimationMode.EASE_OUT_EXPO,
                onComplete: () => {
                    this.actor.height = -1;
                },
            });
        };

        proto.close = function (animate) {
            if (!engine._active() || animate === PopupAnimation.NONE || !this.isOpen)
                return engine._origQtClose.call(this, animate);

            this.isOpen = false;
            this.emit('open-state-changed', false);

            const t = engine._timings();
            this.actor.ease({
                height: 0,
                opacity: 0,
                translation_y: -6,
                duration: Math.round(t.subMenu * 0.78),
                mode: Clutter.AnimationMode.EASE_OUT_QUINT,
                onComplete: () => {
                    this.actor.hide();
                    this.actor.height = -1;
                    this.actor.opacity = 255;
                    this.actor.translation_y = 0;
                    this.emit('menu-closed');
                },
            });
        };
    }

    destroy() {
        this._enabled = false;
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
            try {
                Main.overview?.disconnect(waiter.id);
            } catch {
                // Overview already gone.
            }
            waiter.resolve();
        }

        if (this._qsGridId) {
            try {
                Main.panel?.statusArea?.quickSettings?.menu?._grid?.disconnect(this._qsGridId);
            } catch {
                // Already gone.
            }
            this._qsGridId = 0;
        }

        for (const actor of [...this._trackedActors]) {
            try {
                actor.remove_all_transitions();
            } catch {
                // Actor already destroyed.
            }
        }
        this._trackedActors.clear();

        if (this._wsAnimObj && this._origWsSwitch) {
            this._wsAnimObj.animateSwitch = this._origWsSwitch;
            this._wsAnimObj = null;
            this._origWsSwitch = null;
        }

        if (this._origBpOpen) {
            BoxPointer.prototype.open = this._origBpOpen;
            BoxPointer.prototype.close = this._origBpClose;
            this._origBpOpen = null;
            this._origBpClose = null;
        }

        if (this._origOsdShow) {
            OsdWindow.prototype.show = this._origOsdShow;
            OsdWindow.prototype._hide = this._origOsdHide;
            OsdWindow.prototype.setLevel = this._origOsdSetLevel;
            this._origOsdShow = null;
            this._origOsdHide = null;
            this._origOsdSetLevel = null;
        }
        for (const osd of Main.osdWindowManager?._osdWindows ?? []) {
            if (osd?._hbox) {
                osd._hbox.remove_all_transitions();
                osd._hbox.set_scale(1, 1);
                osd._hbox.translation_y = 0;
            }
        }

        if (this._qtMenuProto && this._origQtOpen) {
            this._qtMenuProto.open = this._origQtOpen;
            this._qtMenuProto.close = this._origQtClose;
            this._qtMenuProto = null;
            this._origQtOpen = null;
            this._origQtClose = null;
        }
    }
}
