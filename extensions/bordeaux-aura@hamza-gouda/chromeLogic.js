// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure formatting & bevel calculations for Atelier chrome (no gi imports).

export function snapNearStep(pct, step = 5, tolerance = 1) {
    if (!Number.isFinite(pct) || pct <= 0)
        return 0;
    const nearest = Math.round(pct / step) * step;
    if (nearest > 0 && Math.abs(pct - nearest) <= tolerance)
        return nearest;
    return pct;
}

export function clampOverampVolume(volume, maxNorm, maxPercent = 150) {
    const v = Number(volume);
    const norm = Number(maxNorm);
    if (!Number.isFinite(v) || !Number.isFinite(norm) || norm <= 0)
        return null;
    const cap = Math.round((norm * maxPercent) / 100);
    return v > cap ? cap : null;
}

export function snapVolumeToStep(volume, maxNorm, stepPercent = 5, maxPercent = 150) {
    const v = Number(volume);
    const norm = Number(maxNorm);
    if (!Number.isFinite(v) || !Number.isFinite(norm) || norm <= 0)
        return null;
    const pct = (v / norm) * 100;
    if (pct > maxPercent)
        return Math.round((norm * maxPercent) / 100);
    const target = Math.min(
        maxPercent,
        Math.max(0, Math.round(pct / stepPercent) * stepPercent),
    );
    if (Math.abs(pct - target) >= 1.2)
        return Math.round((norm * target) / 100);
    return null;
}

export function snapBrightnessPercent(currentPct, prevPct = null, step = 5) {
    if (!Number.isFinite(currentPct))
        return null;
    const cur = Math.min(100, Math.max(0, Math.round(currentPct)));
    const nearest = Math.round(cur / step) * step;
    // Allow +/-1% hardware backlight quantization (e.g. 49/51 around 50%) without write loops.
    if (Math.abs(cur - nearest) < 2)
        return null;
    if (Number.isFinite(prevPct)) {
        if (cur > prevPct)
            return Math.min(100, Math.ceil(cur / step) * step);
        if (cur < prevPct)
            return Math.max(0, Math.floor(cur / step) * step);
    }
    return Math.min(100, Math.max(0, nearest));
}

export const DEFAULT_SLIDER_ECHO_WINDOW_MS = 600;

export function formatPercent(value, opts = null) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0)
        return '0%';
    const cfg = opts && typeof opts === 'object' ? opts : {};
    const maxPercent = Number.isFinite(cfg.maxPercent) ? cfg.maxPercent : 150;
    const snapStep = Number.isFinite(cfg.snapStep) ? cfg.snapStep : 5;
    const tolerance = Number.isFinite(cfg.tolerance) ? cfg.tolerance : 1;
    const raw = Math.max(0, Math.min(maxPercent, Math.round(n * 100)));
    const pct = snapStep > 1 && tolerance > 0 ? snapNearStep(raw, snapStep, tolerance) : raw;
    return `${pct}%`;
}

/**
 * Resolve a Quick Settings slider readout label without flicking on release.
 *
 * Manual interaction (drag, scroll, keyboard) keeps exact 1% formatting until an
 * external/hardware update arrives outside the short D-Bus echo window, so
 * span-99 backlight Fn-key steps (e.g. 49/51/44) still display clean 5% steps.
 */
export function resolveSliderReadout(prevState, {
    value,
    isDragging = false,
    userInput = false,
    nowMs = 0,
    echoWindowMs = DEFAULT_SLIDER_ECHO_WINDOW_MS,
    maxPercent = 150,
} = {}) {
    const n = Number(value);
    const rawPct = Number.isFinite(n) && n > 0
        ? Math.max(0, Math.min(maxPercent, Math.round(n * 100)))
        : 0;
    const now = Number.isFinite(nowMs) ? nowMs : 0;

    if (isDragging || userInput) {
        return {
            text: formatPercent(value, {maxPercent, snapStep: 0}),
            state: {manualExact: true, manualPct: rawPct, manualAtMs: now},
        };
    }

    if (prevState?.manualExact && Number.isFinite(prevState.manualPct)) {
        const prevAt = Number.isFinite(prevState.manualAtMs) ? prevState.manualAtMs : -Infinity;
        const unchanged = rawPct === prevState.manualPct;
        const withinEcho = Math.abs(rawPct - prevState.manualPct) <= 1 &&
            now >= prevAt && (now - prevAt) <= echoWindowMs;
        if (unchanged || withinEcho) {
            return {
                text: formatPercent(value, {maxPercent, snapStep: 0}),
                state: {manualExact: true, manualPct: rawPct, manualAtMs: prevAt},
            };
        }
    }

    return {
        text: formatPercent(value, {maxPercent}),
        state: {manualExact: false, manualPct: null, manualAtMs: -Infinity},
    };
}

const CONTINUOUS_OSD_ICON_RE =
    /(?:^|[/\\])(audio-volume|microphone-sensitivity|audio-input-microphone|display-brightness|keyboard-brightness)/i;

export function shouldShowOsdPercent({levelVisible, labelVisible = false, iconNames = []} = {}) {
    if (!levelVisible)
        return false;
    const names = Array.isArray(iconNames)
        ? iconNames.map(n => String(n ?? '').trim()).filter(Boolean)
        : [];
    if (names.some(n => CONTINUOUS_OSD_ICON_RE.test(n)))
        return true;
    if (names.length > 0)
        return false;
    return !labelVisible;
}

/**
 * Where the painted `slab` sits inside `target` (itself or an ancestor), from their
 * allocations, so arrow space and CSS margins around the slab are accounted for and
 * running animations are not. Null when `target` does not contain `slab`.
 *
 * Reads the `allocation` property on purpose: get_allocation_box() forces a relayout
 * when one is pending, and doing that from a repaint crashes the Shell.
 */
export function slabInset(slab, target) {
    if (!slab || !target)
        return null;
    const own = slab.allocation;
    let x = 0;
    let y = 0;
    let actor = slab;
    for (; actor && actor !== target; actor = actor.get_parent()) {
        const box = actor.allocation;
        x += box.x1;
        y += box.y1;
    }
    return actor ? {x, y, width: own.x2 - own.x1} : null;
}

export function bevelSpec(isLight, radius = 22) {
    return {
        radius: Math.max(4, Number(radius) || 22),
        // Dark: warm champagne-ivory top edge catchlight; Light: bright porcelain catchlight.
        topRgba: isLight ? [1.0, 1.0, 1.0, 0.90] : [1.0, 0.941, 0.910, 0.16],
    };
}
