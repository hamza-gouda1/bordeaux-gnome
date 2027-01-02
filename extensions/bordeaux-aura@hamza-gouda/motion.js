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
import {Workspace} from 'resource:///org/gnome/shell/ui/workspace.js';

import {
    FramePacer,
    SpringValue,
    clamp,
    liquidRevealState,
    liquidRevealTimings,
    pourTimingsForProfile,
} from './liquidLogic.js';
import {
    clutterModeFor,
    computePreviewBufferFix,
    computeSeamSnap,
    computeSymmetricOverviewHorizontal,
    enableUnredirect,
    hasOsdLevel,
    motionTimings,
    resolvePreviewSurfaceRect,
    shouldDeferOverviewRelayout,
    shouldStartOnDesktop,
} from './motionLogic.js';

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
        this._monitorsId = 0;
        this._seamIdleId = 0;
        this._tilingSettings = null;
        this._overviewWaiters = [];
        this._overviewIdles = new Set();
        this._overviewPreviewIds = [];
        this._overviewPreviewFixes = new Map();
        this._overviewPreviewWatchers = new Map();
        this._overviewAdj = null;
        this._overviewAdjId = 0;
        this._origAddWindowClone = null;
        this._wrapAddWindowClone = null;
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
        this._origStartupAnim = null;
        this._wrapStartupAnim = null;
        this._startupCompleteId = 0;
        this._startupRepairIdleId = 0;
        this._controlsLayoutProto = null;
        this._origControlsAllocate = null;
        this._wrapControlsAllocate = null;
    }

    _runSpring(actor, {from, to, stiffness = 320, damping = 0.70, posEps, velEps, onStep, onComplete, onCancel}) {
        actor?.__bxSpringCancel?.();
        if (!actor || !this._enabled) {
            onStep?.(to);
            onComplete?.();
            return;
        }
        const span = Math.abs(to - from);
        const spring = new SpringValue(from, {
            posEps: posEps ?? (span <= 2 ? 0.002 : 0.05),
            velEps: velEps ?? (span <= 2 ? 0.02 : 0.5),
        });
        spring.aim(to);
        const pacer = new FramePacer(60);
        const timeline = new Clutter.Timeline({actor, duration: 1000, repeat_count: -1});
        let done = false;
        let frameId = 0;
        let destroyId = 0;
        const cleanup = () => {
            if (done)
                return false;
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
            return true;
        };
        const cancel = () => {
            if (cleanup())
                onCancel?.();
        };
        actor.__bxSpringCancel = cancel;
        this._springAnims.add(cancel);
        destroyId = actor.connect('destroy', cancel);
        frameId = timeline.connect('new-frame', () => {
            if (done || !this._enabled || !St.Settings.get().enable_animations) {
                if (!done && !St.Settings.get().enable_animations) {
                    onStep?.(to);
                    cleanup();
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
                cleanup();
                onComplete?.();
                return;
            }
            onStep?.(spring.pos);
        });
        onStep?.(from);
        timeline.start();
    }

    _runLiquidReveal(bin, {delayMs = 0, durationMs = 180, slidePx = 3} = {}) {
        bin?.__bxRevealCancel?.();
        if (!bin || !this._enabled) {
            if (bin)
                bin.opacity = 255;
            return;
        }
        const contentBox = bin.child ?? null;
        const children = contentBox?.get_children?.() ?? [];
        const deadChildren = new Set();
        const childDestroyIds = [];
        let binDead = false;
        let done = false;
        let frameId = 0;
        let binDestroyId = 0;
        const pacer = new FramePacer(60);
        const startUs = GLib.get_monotonic_time();
        const timeline = new Clutter.Timeline({actor: bin, duration: 1000, repeat_count: -1});

        const restore = () => {
            if (!binDead) {
                try {
                    bin.opacity = 255;
                } catch {
                    // Bin already disposed.
                }
            }
            for (const child of children) {
                if (deadChildren.has(child))
                    continue;
                try {
                    child.translation_y = 0;
                } catch {
                    // Child already disposed.
                }
            }
        };
        const cleanup = () => {
            if (done)
                return false;
            done = true;
            this._springAnims.delete(cancel);
            if (bin.__bxRevealCancel === cancel)
                delete bin.__bxRevealCancel;
            try {
                timeline.stop();
                if (frameId)
                    timeline.disconnect(frameId);
                timeline.actor = null;
            } catch {
                // Timeline already gone.
            }
            if (binDestroyId && !binDead) {
                try {
                    bin.disconnect(binDestroyId);
                } catch {
                    // Bin already gone.
                }
            }
            for (const [child, id] of childDestroyIds) {
                if (!id || deadChildren.has(child))
                    continue;
                try {
                    child.disconnect(id);
                } catch {
                    // Child already gone.
                }
            }
            return true;
        };
        const cancel = () => {
            if (cleanup())
                restore();
        };
        bin.__bxRevealCancel = cancel;
        this._springAnims.add(cancel);
        binDestroyId = bin.connect('destroy', () => {
            binDead = true;
            cancel();
        });
        for (const child of children) {
            if (child?.connect) {
                childDestroyIds.push([child, child.connect('destroy', () => {
                    deadChildren.add(child);
                })]);
            }
        }
        const apply = st => {
            if (!binDead)
                bin.opacity = st.opacity;
            for (const child of children) {
                if (!deadChildren.has(child))
                    child.translation_y = st.translationY;
            }
        };
        frameId = timeline.connect('new-frame', () => {
            if (done || binDead || !this._enabled) {
                cancel();
                return;
            }
            if (!St.Settings.get().enable_animations) {
                cancel();
                return;
            }
            const dt = pacer.tick(GLib.get_monotonic_time());
            if (dt === 0)
                return;
            const slow = St.Settings.get().slow_down_factor || 1;
            const elapsedMs = (GLib.get_monotonic_time() - startUs) / (1000 * Math.max(slow, 0.01));
            const st = liquidRevealState(elapsedMs, {delayMs, durationMs, slidePx});
            if (st.done) {
                restore();
                cleanup();
                return;
            }
            apply(st);
        });
        apply(liquidRevealState(0, {delayMs, durationMs, slidePx}));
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
        this._hookStartupDesktop();
        this._hookWindowManager();
        this._hookWorkspaceSwitch();
        this._hookResizeSeamSnap();
        this._hookOverviewPreviews();
        this._hookOverviewAlignment();
        this._patchBoxPointer();
        this._patchOsd();
        this._tryPatchQuickToggleMenu();
        if (!this._monitorsId && Main.layoutManager) {
            this._monitorsId = Main.layoutManager.connect('monitors-changed', () => {
                if (!this._enabled || this._hidingOsds.size === 0)
                    return;
                for (const osd of [...this._hidingOsds])
                    this._finishOsdHide(osd);
            });
        }
    }

    _lookupExtSettings(schemaId, extUuids) {
        try {
            const defaultSource = Gio.SettingsSchemaSource.get_default();
            let schema = defaultSource?.lookup(schemaId, true) ?? null;
            if (!schema) {
                for (const uuid of extUuids) {
                    const schemasDir = Main.extensionManager?.lookup?.(uuid)?.dir?.get_child?.('schemas');
                    if (schemasDir?.query_exists?.(null)) {
                        const src = Gio.SettingsSchemaSource.new_from_directory(
                            schemasDir.get_path(), defaultSource, false);
                        schema = src?.lookup(schemaId, false) ?? null;
                        if (schema)
                            break;
                    }
                }
            }
            return schema ? new Gio.Settings({settings_schema: schema}) : null;
        } catch {
            return null;
        }
    }

    _readStartupPrefs() {
        let justPerfectionStatus = null;
        let dockDisableOverview = null;
        const jp = this._lookupExtSettings(
            'org.gnome.shell.extensions.just-perfection',
            ['just-perfection-desktop@just-perfection']);
        if (jp) {
            try {
                justPerfectionStatus = jp.get_int('startup-status');
            } catch {
                justPerfectionStatus = null;
            }
        }
        const dock = this._lookupExtSettings(
            'org.gnome.shell.extensions.dash-to-dock',
            ['dash-to-dock@micxgx.gmail.com', 'ubuntu-dock@ubuntu.com']);
        if (dock) {
            try {
                dockDisableOverview = dock.get_boolean('disable-overview-on-startup');
            } catch {
                dockDisableOverview = null;
            }
        }
        return {justPerfectionStatus, dockDisableOverview};
    }

    _restoreStartupAnim() {
        if (this._origStartupAnim && Main.overview) {
            if (Main.overview.runStartupAnimation === this._wrapStartupAnim)
                Main.overview.runStartupAnimation = this._origStartupAnim;
        }
        this._origStartupAnim = null;
        this._wrapStartupAnim = null;
    }

    _hookStartupDesktop() {
        if (!Main.layoutManager?._startingUp || !Main.overview)
            return;
        if (!shouldStartOnDesktop(this._readStartupPrefs()))
            return;

        if (!Main.overview.visible && !Main.overview._shown &&
            typeof Main.overview.runStartupAnimation === 'function' && !this._origStartupAnim) {
            const orig = Main.overview.runStartupAnimation;
            const engine = this;
            this._origStartupAnim = orig;
            this._wrapStartupAnim = function (callback) {
                engine._restoreStartupAnim();
                const uiGroup = Main.layoutManager?.uiGroup;
                if (uiGroup) {
                    uiGroup.opacity = 255;
                    uiGroup.set_scale?.(1, 1);
                }
                callback?.();
            };
            Main.overview.runStartupAnimation = this._wrapStartupAnim;
        } else if (Main.overview.visible || Main.overview._shown) {
            Main.overview.hide?.();
        }

        if (!this._startupCompleteId) {
            this._startupCompleteId = Main.layoutManager.connect('startup-complete', () => {
                if (this._startupCompleteId) {
                    try {
                        Main.layoutManager.disconnect(this._startupCompleteId);
                    } catch {
                        // LayoutManager already gone.
                    }
                    this._startupCompleteId = 0;
                }
                this._restoreStartupAnim();
                if (Main.overview?.visible || Main.overview?._shown)
                    Main.overview.hide?.();
                if (!this._startupRepairIdleId) {
                    this._startupRepairIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                        this._startupRepairIdleId = 0;
                        if (this._enabled && !Main.sessionMode?.isLocked && !Main.sessionMode?.isGreeter &&
                            !Main.overview?.isDummy && Main.sessionMode?.hasOverview === false)
                            Main.sessionMode.hasOverview = true;
                        return GLib.SOURCE_REMOVE;
                    });
                    GLib.Source.set_name_by_id(this._startupRepairIdleId, '[bordeaux-aura] startup-repair');
                }
            });
        }
    }

    _unhookStartupDesktop() {
        this._restoreStartupAnim();
        if (this._startupCompleteId) {
            try {
                Main.layoutManager?.disconnect(this._startupCompleteId);
            } catch {
                // LayoutManager already gone.
            }
            this._startupCompleteId = 0;
        }
        if (this._startupRepairIdleId) {
            GLib.source_remove(this._startupRepairIdleId);
            this._startupRepairIdleId = 0;
        }
    }

    _overviewFixActive() {
        const cfg = this._getCfg?.();
        return Boolean(this._enabled && cfg?.enabled);
    }

    _overviewStateAdjustment() {
        return Main.overview?._overview?._controls?._stateAdjustment ?? null;
    }

    _overviewTransitionBusy(wsLayout = null, hasAllocation = true) {
        return shouldDeferOverviewRelayout({
            animationInProgress: Boolean(Main.overview?.animationInProgress),
            gestureInProgress: Boolean(this._overviewStateAdjustment()?.gestureInProgress),
            layoutFrozen: Boolean(wsLayout?.layout_frozen),
            hasAllocation,
        });
    }

    _flushDeferredOverviewFixes() {
        if (!this._overviewFixActive() || !Main.overview?.visible || this._overviewTransitionBusy(null, true))
            return;
        for (const [preview, rec] of this._overviewPreviewWatchers.entries()) {
            if (rec.deferred && !rec.previewState.dead) {
                rec.deferred = false;
                this._scheduleOverviewPreviewFix(preview, rec.ws);
            }
        }
    }

    _makeActorState(obj, {isActor = true, ownerDead = null} = {}) {
        const state = {obj, isActor, ownerDead, dead: false, destroyId: 0, ids: []};
        if (isActor && obj?.connect) {
            state.destroyId = obj.connect('destroy', () => {
                state.dead = true;
                state.destroyId = 0;
                state.ids.length = 0;
            });
        }
        return state;
    }

    _disconnectActorStates(states) {
        for (const st of states) {
            if (!st || st.dead || st.ownerDead?.() || !st.obj) {
                if (st) {
                    st.ids.length = 0;
                    st.destroyId = 0;
                }
                continue;
            }
            for (const id of st.ids.splice(0)) {
                try {
                    if (id)
                        st.obj.disconnect(id);
                } catch {
                    // Signal already removed.
                }
            }
            if (st.destroyId) {
                const did = st.destroyId;
                st.destroyId = 0;
                try {
                    st.obj.disconnect(did);
                } catch {
                    // Actor already disposed.
                }
            }
        }
    }

    _hookOverviewPreviews() {
        if (!this._origAddWindowClone && typeof Workspace?.prototype?._addWindowClone === 'function') {
            const orig = Workspace.prototype._addWindowClone;
            const engine = this;
            const wrap = function (metaWindow, ...rest) {
                const preview = orig.call(this, metaWindow, ...rest);
                if (preview && engine._overviewFixActive())
                    engine._watchOverviewPreview(preview, this);
                return preview;
            };
            this._origAddWindowClone = orig;
            this._wrapAddWindowClone = wrap;
            Workspace.prototype._addWindowClone = wrap;
        }
        if (!this._overviewPreviewIds.length && Main.overview?.connect) {
            this._overviewPreviewIds.push(
                Main.overview.connect('showing', () => this._sweepExistingOverviewPreviews()),
                Main.overview.connect('shown', () => this._flushDeferredOverviewFixes()),
                Main.overview.connect('hidden', () => this._restoreOverviewPreviews())
            );
        }
        const stateAdj = this._overviewStateAdjustment();
        if (!this._overviewAdjId && stateAdj?.connect) {
            this._overviewAdj = stateAdj;
            this._overviewAdjId = stateAdj.connect('notify::gesture-in-progress', () => {
                if (!stateAdj.gestureInProgress)
                    this._flushDeferredOverviewFixes();
            });
        }
        if (Main.overview?.visible)
            this._sweepExistingOverviewPreviews();
    }

    _hookOverviewAlignment() {
        const layout = Main.overview?._overview?._controls?.layout_manager;
        const proto = layout?.constructor?.prototype;
        if (!this._origControlsAllocate && proto && typeof proto.vfunc_allocate === 'function') {
            const orig = proto.vfunc_allocate;
            const engine = this;
            const wrap = function (container, box) {
                if (engine._overviewFixActive() && box) {
                    const monitor = (this._container
                        ? Main.layoutManager.findMonitorForActor(this._container)
                        : null) ?? Main.layoutManager.primaryMonitor;
                    const sym = monitor
                        ? computeSymmetricOverviewHorizontal(box.x1, box.x2, monitor.width)
                        : null;
                    if (sym) {
                        box.x1 = sym.x1;
                        box.x2 = sym.x2;
                    }
                }
                return orig.call(this, container, box);
            };
            this._controlsLayoutProto = proto;
            this._origControlsAllocate = orig;
            this._wrapControlsAllocate = wrap;
            proto.vfunc_allocate = wrap;
            layout.layout_changed?.();
        }
    }

    _unhookOverviewAlignment() {
        if (this._controlsLayoutProto && this._origControlsAllocate) {
            if (this._controlsLayoutProto.vfunc_allocate === this._wrapControlsAllocate)
                this._controlsLayoutProto.vfunc_allocate = this._origControlsAllocate;
        }
        this._controlsLayoutProto = null;
        this._origControlsAllocate = null;
        this._wrapControlsAllocate = null;
        Main.overview?._overview?._controls?.layout_manager?.layout_changed?.();
    }

    _unwatchOverviewPreview(preview) {
        const rec = this._overviewPreviewWatchers.get(preview);
        if (!rec)
            return;
        this._overviewPreviewWatchers.delete(preview);
        if (rec.idleId) {
            GLib.source_remove(rec.idleId);
            rec.idleId = 0;
        }
        this._disconnectActorStates(rec.actorStates);
    }

    _scheduleOverviewPreviewFix(preview, ws) {
        const rec = this._overviewPreviewWatchers.get(preview);
        if (!rec || rec.previewState.dead || rec.idleId)
            return;
        rec.idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            rec.idleId = 0;
            if (!this._overviewFixActive() || !this._overviewPreviewWatchers.has(preview) ||
                rec.previewState.dead || rec.wcState.dead || rec.cloneState.dead)
                return GLib.SOURCE_REMOVE;
            const wsLayout = ws?._container?.layout_manager ?? null;
            const hasAlloc = Boolean(preview.has_allocation?.());
            if (this._overviewTransitionBusy(wsLayout, hasAlloc)) {
                rec.deferred = true;
                return GLib.SOURCE_REMOVE;
            }
            rec.deferred = false;
            this._fixOverviewPreview(preview, ws, {allowRelayout: true});
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(rec.idleId, '[bordeaux-aura] preview-fix');
    }

    _findPreviewClone(wc, metaWin) {
        const winActor = metaWin?.get_compositor_private?.() ?? null;
        if (winActor && wc?.get_children) {
            for (const child of wc.get_children()) {
                if (child?.source === winActor)
                    return child;
            }
        }
        return wc?.get_first_child?.() ?? null;
    }

    _measureActorSize(actor) {
        if (!actor || actor.is_destroyed?.())
            return null;
        let maxW = 0;
        let maxH = 0;
        try {
            const [, , natW, natH] = actor.get_preferred_size?.() ?? [];
            if (Number.isFinite(natW) && natW > maxW)
                maxW = natW;
            if (Number.isFinite(natH) && natH > maxH)
                maxH = natH;
        } catch {
            // Actor has no measurable preferred size yet.
        }
        const aw = Number(actor.width ?? 0);
        const ah = Number(actor.height ?? 0);
        if (Number.isFinite(aw) && aw > maxW)
            maxW = aw;
        if (Number.isFinite(ah) && ah > maxH)
            maxH = ah;
        try {
            const c = actor.content;
            if (c?.get_preferred_size) {
                const [ok, cw, ch] = c.get_preferred_size();
                if (ok) {
                    if (Number.isFinite(cw) && cw > maxW)
                        maxW = cw;
                    if (Number.isFinite(ch) && ch > maxH)
                        maxH = ch;
                }
            }
        } catch {
            // Content preferred size unavailable.
        }
        return maxW > 0 || maxH > 0 ? {width: maxW, height: maxH} : null;
    }

    _measureSubsurfaceSize(actor, depth = 0) {
        if (!actor || depth > 3 || actor.is_destroyed?.() || actor.visible === false)
            return null;
        let maxW = 0;
        let maxH = 0;
        try {
            for (const child of actor.get_children?.() ?? []) {
                if (!child || child.visible === false || child.is_destroyed?.())
                    continue;
                const sz = this._measureActorSize(child);
                if (sz) {
                    const cx = Math.max(0, Number(child.x ?? 0));
                    const cy = Math.max(0, Number(child.y ?? 0));
                    if (cx + sz.width > maxW)
                        maxW = cx + sz.width;
                    if (cy + sz.height > maxH)
                        maxH = cy + sz.height;
                }
                const nested = this._measureSubsurfaceSize(child, depth + 1);
                if (nested) {
                    const cx = Math.max(0, Number(child.x ?? 0));
                    const cy = Math.max(0, Number(child.y ?? 0));
                    if (cx + nested.width > maxW)
                        maxW = cx + nested.width;
                    if (cy + nested.height > maxH)
                        maxH = cy + nested.height;
                }
            }
        } catch {
            // Subsurface traversal failed cleanly.
        }
        return maxW > 0 || maxH > 0 ? {width: maxW, height: maxH} : null;
    }

    _watchOverviewPreview(preview, ws) {
        if (!preview)
            return;
        const existing = this._overviewPreviewWatchers.get(preview);
        if (existing) {
            if (!existing.previewState.dead)
                this._scheduleOverviewPreviewFix(preview, ws);
            return;
        }
        const wc = preview.window_container;
        const layout = wc?.layout_manager;
        const metaWin = preview.metaWindow;
        const winActor = metaWin?.get_compositor_private?.() ?? null;
        const clone = this._findPreviewClone(wc, metaWin);

        const previewState = this._makeActorState(preview, {isActor: false});
        const wcState = this._makeActorState(wc, {isActor: true});
        const cloneState = this._makeActorState(clone, {isActor: true});
        const layoutState = this._makeActorState(layout, {
            isActor: false,
            ownerDead: () => previewState.dead || wcState.dead,
        });
        const metaWinState = this._makeActorState(metaWin, {isActor: false});
        const winActorState = this._makeActorState(winActor, {isActor: true});

        previewState.ids.push(preview.connect('destroy', () => {
            previewState.dead = true;
            wcState.dead = true;
            cloneState.dead = true;
            previewState.ids.length = 0;
            this._unwatchOverviewPreview(preview);
            this._dropPreviewFix(preview, false);
        }));
        if (layout) {
            layoutState.ids.push(
                layout.connect_after('notify::bounding-box', () => {
                    if (!this._overviewFixActive() || previewState.dead)
                        return;
                    const fixRec = this._overviewPreviewFixes.get(preview);
                    if (fixRec?.updating)
                        return;
                    this._scheduleOverviewPreviewFix(preview, ws);
                })
            );
        }
        if (metaWin) {
            metaWinState.ids.push(
                metaWin.connect('size-changed', () => {
                    if (this._overviewFixActive() && !previewState.dead)
                        this._scheduleOverviewPreviewFix(preview, ws);
                })
            );
        }
        if (winActor) {
            const onActorChange = () => {
                if (this._overviewFixActive() && !previewState.dead && !winActorState.dead)
                    this._scheduleOverviewPreviewFix(preview, ws);
            };
            for (const sig of ['notify::width', 'notify::height', 'child-added', 'child-removed'])
                winActorState.ids.push(winActor.connect(sig, onActorChange));
        }

        const rec = {
            preview,
            ws,
            previewState,
            wcState,
            cloneState,
            winActorState,
            actorStates: [previewState, wcState, cloneState, layoutState, metaWinState, winActorState],
            idleId: 0,
            deferred: false,
        };
        this._overviewPreviewWatchers.set(preview, rec);
        if (!preview.has_allocation?.())
            this._fixOverviewPreview(preview, ws, {allowRelayout: false});
        this._scheduleOverviewPreviewFix(preview, ws);
    }

    _sweepExistingOverviewPreviews() {
        if (!this._overviewFixActive())
            return;
        const views = Main.overview?._overview?._controls?._workspacesDisplay?._workspacesViews ?? [];
        for (const view of views) {
            const workspaces = view?._workspaces ?? view?._workspacesView?._workspaces ?? [];
            for (const ws of workspaces) {
                for (const preview of ws?._windows ?? [])
                    this._watchOverviewPreview(preview, ws);
            }
        }
    }

    _dropPreviewFix(preview, restoreActors = true) {
        const rec = this._overviewPreviewFixes.get(preview);
        if (!rec)
            return;
        this._overviewPreviewFixes.delete(preview);
        this._disconnectActorStates(rec.actorStates);
        if (restoreActors && !rec.previewState.dead && rec.origBox) {
            try {
                preview._cachedBoundingBox = {...rec.origBox};
            } catch {
                // Preview already disposed.
            }
        }
        if (restoreActors && !rec.wcState.dead && rec.wc) {
            try {
                if (rec.origNatWidthSet)
                    rec.wc.natural_width = rec.origNatWidth;
                else
                    rec.wc.natural_width_set = false;
                if (rec.origNatHeightSet)
                    rec.wc.natural_height = rec.origNatHeight;
                else
                    rec.wc.natural_height_set = false;
                if (Main.overview?.visible && !this._overviewTransitionBusy(rec.wsLayout, true))
                    rec.wc.queue_relayout?.();
            } catch {
                // Container already disposed.
            }
        }
        if (restoreActors && !rec.cloneState.dead && rec.clone) {
            try {
                rec.clone.set_pivot_point?.(rec.origPivotX, rec.origPivotY);
                rec.clone.set_scale?.(rec.origScaleX, rec.origScaleY);
                rec.clone.set_translation?.(rec.origTransX, rec.origTransY, rec.origTransZ);
            } catch {
                // Clone already disposed.
            }
        }
        if (restoreActors && rec.wsLayout && !rec.previewState.dead &&
            Main.overview?.visible && !this._overviewTransitionBusy(rec.wsLayout, true)) {
            try {
                rec.wsLayout._needsLayout = true;
                rec.wsLayout.layout_changed();
            } catch {
                // Workspace layout already disposed.
            }
        }
    }

    _applyPreviewFix(preview, ws, fix, {allowRelayout = true} = {}) {
        const wc = preview?.window_container;
        const layout = wc?.layout_manager;
        const clone = this._findPreviewClone(wc, preview?.metaWindow);
        if (!wc || !layout || !clone)
            return;

        let rec = this._overviewPreviewFixes.get(preview);
        if (!rec) {
            const origPivot = clone.get_pivot_point?.();
            const previewState = this._makeActorState(preview, {isActor: false});
            const wcState = this._makeActorState(wc, {isActor: false});
            const cloneState = this._makeActorState(clone, {isActor: false});
            rec = {
                preview,
                wc,
                clone,
                layout,
                wsLayout: ws?._container?.layout_manager ?? null,
                origBox: preview._cachedBoundingBox ? {...preview._cachedBoundingBox} : null,
                origNatWidth: wc.natural_width ?? -1,
                origNatWidthSet: Boolean(wc.natural_width_set),
                origNatHeight: wc.natural_height ?? -1,
                origNatHeightSet: Boolean(wc.natural_height_set),
                origPivotX: origPivot?.x ?? 0,
                origPivotY: origPivot?.y ?? 0,
                origScaleX: clone.scale_x ?? 1,
                origScaleY: clone.scale_y ?? 1,
                origTransX: clone.translation_x ?? 0,
                origTransY: clone.translation_y ?? 0,
                origTransZ: clone.translation_z ?? 0,
                fix,
                appliedKey: '',
                pivotApplied: false,
                previewState,
                wcState,
                cloneState,
                actorStates: [previewState, wcState, cloneState],
                updating: false,
            };
            previewState.ids.push(preview.connect('destroy', () => {
                previewState.dead = true;
                wcState.dead = true;
                cloneState.dead = true;
                previewState.ids.length = 0;
                this._dropPreviewFix(preview, false);
            }));
            wcState.ids.push(
                wc.connect('destroy', () => {
                    wcState.dead = true;
                    cloneState.dead = true;
                    wcState.ids.length = 0;
                    this._dropPreviewFix(preview, false);
                }),
                wc.connect('notify::allocation', () => {
                    if (wcState.dead || cloneState.dead || !rec.fix)
                        return;
                    if (rec.fix.offsetRatioX === 0 && rec.fix.offsetRatioY === 0 &&
                        Math.abs(rec.clone.translation_x ?? 0) <= 0.25 &&
                        Math.abs(rec.clone.translation_y ?? 0) <= 0.25)
                        return;
                    const [w, h] = rec.wc.has_allocation?.() && rec.wc.allocation
                        ? rec.wc.allocation.get_size()
                        : [rec.wc.width ?? 0, rec.wc.height ?? 0];
                    const tx = rec.fix.offsetRatioX * w;
                    const ty = rec.fix.offsetRatioY * h;
                    if (Math.abs((rec.clone.translation_x ?? 0) - tx) > 0.25 ||
                        Math.abs((rec.clone.translation_y ?? 0) - ty) > 0.25)
                        rec.clone.set_translation(tx, ty, 0);
                })
            );
            cloneState.ids.push(clone.connect('destroy', () => {
                cloneState.dead = true;
                cloneState.ids.length = 0;
                this._dropPreviewFix(preview, false);
            }));
            this._overviewPreviewFixes.set(preview, rec);
        }

        if (rec.previewState.dead || rec.wcState.dead || rec.cloneState.dead)
            return;

        const key = `${fix.boundingBox.x},${fix.boundingBox.y},${fix.boundingBox.width},${fix.boundingBox.height}` +
            `|${fix.scaleX},${fix.scaleY}|${fix.offsetRatioX},${fix.offsetRatioY}`;
        const curBox = preview._cachedBoundingBox;
        const boxDrifted = !curBox ||
            Math.abs((curBox.x ?? 0) - fix.boundingBox.x) > 0.5 ||
            Math.abs((curBox.y ?? 0) - fix.boundingBox.y) > 0.5 ||
            Math.abs((curBox.width ?? 0) - fix.boundingBox.width) > 0.5 ||
            Math.abs((curBox.height ?? 0) - fix.boundingBox.height) > 0.5;
        rec.fix = fix;
        rec.updating = true;
        try {
            if (boxDrifted)
                preview._cachedBoundingBox = {...fix.boundingBox};
            if (!wc.natural_width_set || Math.abs((wc.natural_width ?? -1) - fix.boundingBox.width) > 0.5)
                wc.natural_width = fix.boundingBox.width;
            if (!wc.natural_height_set || Math.abs((wc.natural_height ?? -1) - fix.boundingBox.height) > 0.5)
                wc.natural_height = fix.boundingBox.height;
            if (!rec.pivotApplied) {
                clone.set_pivot_point(0, 0);
                rec.pivotApplied = true;
            }
            if (Math.abs((clone.scale_x ?? 1) - fix.scaleX) > 1e-4 ||
                Math.abs((clone.scale_y ?? 1) - fix.scaleY) > 1e-4)
                clone.set_scale(fix.scaleX, fix.scaleY);
            const [wcW, wcH] = wc.has_allocation?.() && wc.allocation
                ? wc.allocation.get_size()
                : [wc.width ?? 0, wc.height ?? 0];
            const tx = fix.offsetRatioX * wcW;
            const ty = fix.offsetRatioY * wcH;
            if (Math.abs((clone.translation_x ?? 0) - tx) > 0.25 ||
                Math.abs((clone.translation_y ?? 0) - ty) > 0.25)
                clone.set_translation(tx, ty, 0);

            if (rec.appliedKey !== key || boxDrifted) {
                const hasAlloc = Boolean(preview.has_allocation?.());
                if (allowRelayout && this._overviewTransitionBusy(rec.wsLayout, hasAlloc)) {
                    const watcher = this._overviewPreviewWatchers.get(preview);
                    if (watcher)
                        watcher.deferred = true;
                    return;
                }
                rec.appliedKey = key;
                if (allowRelayout) {
                    wc.queue_relayout?.();
                    preview.queue_relayout?.();
                    if (rec.wsLayout) {
                        rec.wsLayout._needsLayout = true;
                        rec.wsLayout.layout_changed();
                    }
                }
            }
        } finally {
            rec.updating = false;
        }
    }

    _fixOverviewPreview(preview, ws, {allowRelayout = true} = {}) {
        const watcherRec = this._overviewPreviewWatchers.get(preview);
        if (watcherRec && (watcherRec.previewState.dead || watcherRec.wcState.dead || watcherRec.cloneState.dead))
            return;
        const metaWin = preview?.metaWindow;
        const wc = preview?.window_container;
        const layout = wc?.layout_manager;
        if (!metaWin || !wc || !layout)
            return;
        if ((layout.get_windows?.().length ?? 0) !== 1) {
            this._dropPreviewFix(preview, true);
            return;
        }
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const clone = this._findPreviewClone(wc, metaWin);
        const winActor = watcherRec?.winActorState?.dead ? null : metaWin.get_compositor_private?.() ?? null;
        const maximizedH = Boolean(metaWin.maximized_horizontally);
        const maximizedV = Boolean(metaWin.maximized_vertically);
        const workarea = metaWin.get_work_area_current_monitor?.() ?? null;
        const effectiveBuffer = resolvePreviewSurfaceRect(metaWin.get_buffer_rect?.(), {
            cloneSize: this._measureActorSize(clone),
            actorSize: this._measureActorSize(winActor),
            subsurfaceSize: this._measureSubsurfaceSize(winActor),
            maximizedH,
            maximizedV,
            workarea,
        });
        const fix = computePreviewBufferFix(metaWin.get_frame_rect?.(), effectiveBuffer, sf);
        if (!fix) {
            this._dropPreviewFix(preview, true);
            return;
        }
        this._applyPreviewFix(preview, ws, fix, {allowRelayout});
    }

    _restoreOverviewPreviews() {
        for (const preview of [...this._overviewPreviewWatchers.keys()])
            this._unwatchOverviewPreview(preview);
        for (const preview of [...this._overviewPreviewFixes.keys()])
            this._dropPreviewFix(preview, true);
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
            scale_x: 0.93,
            scale_y: 0.93,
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
        actor.scale_x = 0.94;
        actor.scale_y = 0.94;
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
            this._tilingSettings = this._lookupExtSettings(
                'org.gnome.shell.extensions.tiling-assistant',
                ['tiling-assistant@leleat-on-github', 'tiling-assistant@ubuntu.com']);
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
            const isVertMax = Boolean(win.maximized_vertically && !win.maximized_horizontally);
            const isTiled = Boolean(win.tiledRect || win.get_tile_match?.() || isVertMax);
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
                    this.bin.__bxRevealCancel?.();
                    this.bin.remove_transition('opacity');
                    if (animate !== PopupAnimation.NONE && St.Settings.get().enable_animations) {
                        const isSwitch = animate === PopupAnimation.FADE;
                        const timing = pourTimingsForProfile(cfg.animationProfile);
                        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
                        const spec = liquidRevealTimings(timing, {
                            isSwitch,
                            pourEnabled: cfg.liquidPour !== false,
                            scale: sf,
                        });
                        engine._runLiquidReveal(this.bin, spec);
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
                    this.bin.__bxRevealCancel?.();
                    this.bin.remove_transition('opacity');
                    this.bin.opacity = 255;
                }
                return engine._origBpClose.call(this, PopupAnimation.NONE, onComplete);
            }
            if (!engine._active() || animate === PopupAnimation.NONE ||
                (this.has_style_class_name?.('bordeaux-liquid-menu') && !isFallbackSlab) ||
                this.has_style_class_name?.('hippocrene-menu'))
                return engine._origBpClose.call(this, animate, onComplete);
            if (animate === PopupAnimation.FADE)
                return engine._origBpClose.call(this, PopupAnimation.NONE, onComplete);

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
                    stiffness: 420,
                    damping: 0.90,
                    onStep: v => {
                        const s = 0.96 + 0.04 * v;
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
        const box = osd?._hbox;
        if (!box || box.is_destroyed?.())
            return;
        box.__bxSpringCancel?.();
        box.remove_all_transitions();
        box.opacity = 255;
        box.set_scale(1, 1);
        box.translation_y = 0;
    }

    _finishOsdHide(osd) {
        if (!this._hidingOsds.delete(osd))
            return;
        this._resetOsdBox(osd);
        try {
            osd?._reset?.();
        } catch {
            // OSD window already destroyed during hotplug.
        }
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
                const resetQtActor = () => {
                    try {
                        this.actor.clip_to_allocation = prevClip;
                        this.actor.height = -1;
                        this.actor.opacity = 255;
                        this.actor.translation_y = 0;
                    } catch {
                        // Actor already destroyed.
                    }
                };
                engine._runSpring(this.actor, {
                    from: 0,
                    to: 1,
                    stiffness: 380,
                    damping: 0.92,
                    onStep: v => {
                        this.actor.height = Math.max(0, Math.round(natHeight * v));
                        this.actor.opacity = Math.round(clamp(v * 255, 0, 255));
                        this.actor.translation_y = -4 * (1 - v);
                    },
                    onComplete: resetQtActor,
                    onCancel: resetQtActor,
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
        this._unhookStartupDesktop();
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
        if (this._monitorsId) {
            try {
                Main.layoutManager?.disconnect(this._monitorsId);
            } catch {
                // Already disconnected.
            }
            this._monitorsId = 0;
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

        this._restoreOverviewPreviews();
        this._unhookOverviewAlignment();
        if (this._origAddWindowClone) {
            if (Workspace.prototype._addWindowClone === this._wrapAddWindowClone)
                Workspace.prototype._addWindowClone = this._origAddWindowClone;
            this._origAddWindowClone = null;
            this._wrapAddWindowClone = null;
        }
        for (const id of this._overviewPreviewIds.splice(0)) {
            try {
                Main.overview?.disconnect(id);
            } catch {
                // Overview already gone.
            }
        }
        if (this._overviewAdjId) {
            try {
                this._overviewAdj?.disconnect(this._overviewAdjId);
            } catch {
                // Adjustment already gone.
            }
            this._overviewAdjId = 0;
        }
        this._overviewAdj = null;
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
