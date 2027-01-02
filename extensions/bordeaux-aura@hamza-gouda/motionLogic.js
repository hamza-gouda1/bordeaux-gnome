// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure timing presets & geometry helpers for the Bordeaux Atelier Motion Engine (no gi imports).

export const MOTION_PROFILES = {
    liquid: {
        map: 235,
        destroy: 170,
        minimize: 265,
        unminimize: 235,
        size: 205,
        workspace: 250,
        popupOpen: 210,
        popupClose: 145,
        subMenu: 195,
        osdShow: 190,
        osdHide: 145,
        osdLevel: 125,
        dockLift: 150,
        scaleIn: 0.975,
        popupScale: 0.975,
        liftHover: 1.05,
        liftPress: 0.96,
        slideY: 8,
        popupSlideY: 5,
        openMode: 'quart',
        closeMode: 'cubic',
        popupMode: 'quart',
        liftMode: 'quart',
        useSpring: true,
    },
    silk: {
        map: 230,
        destroy: 170,
        minimize: 270,
        unminimize: 240,
        size: 210,
        workspace: 250,
        popupOpen: 195,
        popupClose: 140,
        subMenu: 190,
        osdShow: 185,
        osdHide: 145,
        osdLevel: 130,
        dockLift: 150,
        scaleIn: 0.965,
        popupScale: 0.965,
        liftHover: 1.06,
        liftPress: 0.95,
        slideY: 10,
        popupSlideY: 8,
        openMode: 'quart',
        closeMode: 'cubic',
        popupMode: 'quart',
        liftMode: 'quart',
    },
    spring: {
        map: 265,
        destroy: 185,
        minimize: 300,
        unminimize: 270,
        size: 230,
        workspace: 280,
        popupOpen: 230,
        popupClose: 155,
        subMenu: 220,
        osdShow: 215,
        osdHide: 155,
        osdLevel: 145,
        dockLift: 195,
        scaleIn: 0.95,
        popupScale: 0.95,
        liftHover: 1.08,
        liftPress: 0.93,
        slideY: 12,
        popupSlideY: 10,
        openMode: 'quart',
        closeMode: 'cubic',
        popupMode: 'back',
        liftMode: 'back',
    },
    cinema: {
        map: 330,
        destroy: 240,
        minimize: 370,
        unminimize: 330,
        size: 290,
        workspace: 360,
        popupOpen: 270,
        popupClose: 195,
        subMenu: 260,
        osdShow: 255,
        osdHide: 195,
        osdLevel: 170,
        dockLift: 205,
        scaleIn: 0.94,
        popupScale: 0.94,
        liftHover: 1.07,
        liftPress: 0.94,
        slideY: 16,
        popupSlideY: 12,
        openMode: 'quint',
        closeMode: 'quint',
        popupMode: 'quint',
        liftMode: 'quint',
    },
    atelier: {
        map: 360,
        destroy: 280,
        minimize: 420,
        unminimize: 360,
        size: 340,
        workspace: 380,
        popupOpen: 310,
        popupClose: 220,
        subMenu: 290,
        osdShow: 300,
        osdHide: 230,
        osdLevel: 190,
        dockLift: 220,
        scaleIn: 0.92,
        popupScale: 0.93,
        liftHover: 1.08,
        liftPress: 0.94,
        slideY: 20,
        popupSlideY: 16,
        openMode: 'expo',
        closeMode: 'quint',
        popupMode: 'expo',
        liftMode: 'expo',
    },
    velvet: {
        map: 460,
        destroy: 360,
        minimize: 540,
        unminimize: 460,
        size: 430,
        workspace: 480,
        popupOpen: 400,
        popupClose: 280,
        subMenu: 370,
        osdShow: 380,
        osdHide: 290,
        osdLevel: 240,
        dockLift: 280,
        scaleIn: 0.90,
        popupScale: 0.91,
        liftHover: 1.09,
        liftPress: 0.93,
        slideY: 26,
        popupSlideY: 20,
        openMode: 'expo',
        closeMode: 'quint',
        popupMode: 'expo',
        liftMode: 'expo',
    },
    crisp: {
        map: 260,
        destroy: 200,
        minimize: 300,
        unminimize: 260,
        size: 240,
        workspace: 270,
        popupOpen: 220,
        popupClose: 160,
        subMenu: 210,
        osdShow: 220,
        osdHide: 170,
        osdLevel: 140,
        dockLift: 160,
        scaleIn: 0.95,
        popupScale: 0.95,
        liftHover: 1.06,
        liftPress: 0.95,
        slideY: 12,
        popupSlideY: 10,
        openMode: 'expo',
        closeMode: 'quint',
        popupMode: 'expo',
        liftMode: 'expo',
    },
};

export function motionTimings(profile = 'silk') {
    const base = MOTION_PROFILES[profile] ?? MOTION_PROFILES.silk;
    return {...base};
}

export function clutterModeFor(Clutter, name) {
    const M = Clutter.AnimationMode;
    switch (name) {
    case 'cubic':
        return M.EASE_OUT_CUBIC;
    case 'quart':
        return M.EASE_OUT_QUART;
    case 'quint':
        return M.EASE_OUT_QUINT;
    case 'back':
        return M.EASE_OUT_BACK ?? M.EASE_OUT_EXPO;
    case 'expo':
    default:
        return M.EASE_OUT_EXPO;
    }
}

/**
 * Re-enable fullscreen unredirection. GNOME 48 moved it from Meta to the compositor.
 * Returns false when neither API exists.
 */
export function enableUnredirect(Meta, global) {
    if (typeof global?.compositor?.enable_unredirect === 'function')
        global.compositor.enable_unredirect();
    else if (typeof Meta?.enable_unredirect_for_display === 'function')
        Meta.enable_unredirect_for_display(global.display);
    else
        return false;
    return true;
}

export function hasOsdLevel(value) {
    return value != null && Number.isFinite(Number(value));
}

/**
 * Compute flush partner rectangles to eliminate tiny (1..maxGap px) seams
 * left between adjacent tiled windows after an interactive resize ends
 * (commonly caused by CSD min-width rounding or Ubuntu Tiling Assistant race).
 *
 * Each candidate is `{id, rect: {x, y, width, height}}`.
 * `grabDirs` is a list containing any of `'N'`, `'S'`, `'E'`, `'W'`.
 * Returns `[{id, rect: {x, y, width, height}}]` updates.
 */
export function computeSeamSnap(resizedRect, grabDirs, candidates, {maxGap = 12, minOverlap = 80} = {}) {
    if (!resizedRect || !Array.isArray(grabDirs) || !grabDirs.length || !Array.isArray(candidates))
        return [];
    const rx1 = resizedRect.x;
    const ry1 = resizedRect.y;
    const rx2 = rx1 + resizedRect.width;
    const ry2 = ry1 + resizedRect.height;
    const out = [];

    for (const c of candidates) {
        const r = c?.rect;
        if (!r || r.width <= 0 || r.height <= 0)
            continue;
        let nx = r.x;
        let ny = r.y;
        let nw = r.width;
        let nh = r.height;
        let changed = false;

        const vOverlap = Math.min(ry2, r.y + r.height) - Math.max(ry1, r.y);
        const hOverlap = Math.min(rx2, r.x + r.width) - Math.max(rx1, r.x);

        if (vOverlap >= minOverlap) {
            if (grabDirs.includes('E')) {
                const gap = r.x - rx2;
                if (gap > 0 && gap <= maxGap && nw + gap > 120) {
                    nx = rx2;
                    nw += gap;
                    changed = true;
                }
            }
            if (grabDirs.includes('W')) {
                const gap = rx1 - (r.x + r.width);
                if (gap > 0 && gap <= maxGap && nw + gap > 120) {
                    nw += gap;
                    changed = true;
                }
            }
        }
        if (hOverlap >= minOverlap) {
            if (grabDirs.includes('S')) {
                const gap = ny - ry2;
                if (gap > 0 && gap <= maxGap && nh + gap > 120) {
                    ny = ry2;
                    nh += gap;
                    changed = true;
                }
            }
            if (grabDirs.includes('N')) {
                const gap = ry1 - (ny + nh);
                if (gap > 0 && gap <= maxGap && nh + gap > 120) {
                    nh += gap;
                    changed = true;
                }
            }
        }

        if (changed)
            out.push({id: c.id, rect: {x: nx, y: ny, width: nw, height: nh}});
    }
    return out;
}

export function resolvePreviewSurfaceRect(
    bufferRect,
    {
        cloneSize = null,
        actorSize = null,
        subsurfaceSize = null,
        maximizedH = false,
        maximizedV = false,
        workarea = null,
    } = {}
) {
    if (!bufferRect)
        return null;
    const x = Number(bufferRect.x);
    const y = Number(bufferRect.y);
    let bw = Number(bufferRect.width);
    let bh = Number(bufferRect.height);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(bw > 0) || !(bh > 0))
        return null;

    for (const sz of [cloneSize, actorSize, subsurfaceSize]) {
        if (!sz)
            continue;
        const w = Number(sz.width ?? sz[0]);
        const h = Number(sz.height ?? sz[1]);
        if (Number.isFinite(w) && w > bw)
            bw = w;
        if (Number.isFinite(h) && h > bh)
            bh = h;
    }

    if (workarea) {
        const ww = Number(workarea.width);
        const wh = Number(workarea.height);
        if (maximizedH && Number.isFinite(ww) && ww > bw)
            bw = ww;
        if (maximizedH && maximizedV && Number.isFinite(wh) && wh > bh)
            bh = wh;
    }

    return {x, y, width: bw, height: bh};
}

/**
 * Correct Overview WindowPreview geometry when an Electron/Wayland surface's
 * buffer_rect grossly exceeds its frame_rect (Mutter CSD/bounding_box desync).
 * Normal CSD shadow deltas (typically <= ~100px per side) return null.
 */
export function computePreviewBufferFix(frameRect, bufferRect, scale = 1) {
    if (!frameRect || !bufferRect)
        return null;
    const fx = Number(frameRect.x);
    const fy = Number(frameRect.y);
    const fw = Number(frameRect.width);
    const fh = Number(frameRect.height);
    const bx = Number(bufferRect.x);
    const by = Number(bufferRect.y);
    const bw = Number(bufferRect.width);
    const bh = Number(bufferRect.height);
    if (!Number.isFinite(fx) || !Number.isFinite(fy) || !(fw > 0) || !(fh > 0) ||
        !Number.isFinite(bx) || !Number.isFinite(by) || !(bw > 0) || !(bh > 0))
        return null;

    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const threshold = 120 * sf;
    const sideThreshold = 100 * sf;
    const dw = bw - fw;
    const dh = bh - fh;
    const leftOver = Math.max(0, fx - bx);
    const rightOver = Math.max(0, (bx + bw) - (fx + fw));
    const topOver = Math.max(0, fy - by);
    const bottomOver = Math.max(0, (by + bh) - (fy + fh));
    const wideAnomaly = dw > threshold && (bw / fw) > 1.15 && Math.max(leftOver, rightOver) > sideThreshold;
    const tallAnomaly = dh > threshold && (bh / fh) > 1.15 && Math.max(topOver, bottomOver) > sideThreshold;
    if (!wideAnomaly && !tallAnomaly)
        return null;

    const targetW = wideAnomaly ? bw : fw;
    const targetH = tallAnomaly ? bh : fh;
    const targetX = wideAnomaly ? bx : fx;
    const targetY = tallAnomaly ? by : fy;
    return {
        boundingBox: {x: targetX, y: targetY, width: targetW, height: targetH},
        scaleX: fw / targetW,
        scaleY: fh / targetH,
        offsetRatioX: wideAnomaly ? (fx - bx) / fw : 0,
        offsetRatioY: tallAnomaly ? (fy - by) / fh : 0,
    };
}

/**
 * Return true when forcing WorkspaceLayout._needsLayout / queue_relayout on an
 * already-allocated WindowPreview would disrupt an in-progress Overview
 * animation, touchpad swipe gesture, or frozen workspace layout.
 */
export function shouldDeferOverviewRelayout({
    animationInProgress = false,
    gestureInProgress = false,
    layoutFrozen = false,
    hasAllocation = false,
} = {}) {
    return Boolean(hasAllocation && (animationInProgress || gestureInProgress || layoutFrozen));
}

/**
 * Determine whether the session should land on the empty desktop instead of
 * opening Activities Overview during login startup.
 */
export function shouldStartOnDesktop({justPerfectionStatus = null, dockDisableOverview = null} = {}) {
    return justPerfectionStatus === 0 || dockDisableOverview === true;
}

/**
 * Symmetrize horizontal Overview allocation bounds around the monitor's center
 * so a single-sided dock inset does not shift the search bar and content off the
 * top clock axis.
 */
export function computeSymmetricOverviewHorizontal(x1, x2, monitorWidth, minWidth = 480) {
    const lx = Number(x1);
    const rx = Number(x2);
    const mw = Number(monitorWidth);
    const mwMin = Number(minWidth);
    if (!Number.isFinite(lx) || !Number.isFinite(rx) || !Number.isFinite(mw) || !Number.isFinite(mwMin))
        return null;
    if (mw <= 0 || rx <= lx)
        return null;
    const leftInset = Math.max(0, lx);
    const rightInset = Math.max(0, mw - rx);
    if (Math.abs(leftInset - rightInset) < 1)
        return null;
    const inset = Math.max(leftInset, rightInset);
    const width = mw - 2 * inset;
    if (width < mwMin)
        return null;
    return {x1: inset, x2: mw - inset, width};
}
