// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure formatting & bevel calculations for Atelier chrome (no gi imports).

export function clampOverampVolume(volume, maxNorm, maxPercent = 150) {
    const v = Number(volume);
    const norm = Number(maxNorm);
    if (!Number.isFinite(v) || !Number.isFinite(norm) || norm <= 0)
        return null;
    const cap = Math.round((norm * maxPercent) / 100);
    return v > cap ? cap : null;
}

export function formatPercent(value, _maxValue = null) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0)
        return '0%';
    const pct = Math.max(0, Math.min(150, Math.round(n * 100)));
    return `${pct}%`;
}

export function bevelSpec(isLight, radius = 22) {
    return {
        radius: Math.max(4, Number(radius) || 22),
        // Dark: warm champagne-ivory top edge catchlight; Light: bright porcelain catchlight.
        topRgba: isLight ? [1.0, 1.0, 1.0, 0.90] : [1.0, 0.941, 0.910, 0.16],
    };
}
