// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure formatting & bevel calculations for Atelier chrome (no gi imports).

export function formatPercent(value, maxValue = null) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0)
        return '0%';
    const max = Number(maxValue);
    // PulseAudio/PipeWire over-amplification tops out at +11 dB (~1.5262),
    // which naively rounds to 153%. Rescale (1.0..max] smoothly onto 100%..150%.
    if (n > 1.0 && Number.isFinite(max) && max > 1.0 && max <= 1.6) {
        const pct = 100 + Math.round(((n - 1.0) / (max - 1.0)) * 50);
        return `${Math.min(150, pct)}%`;
    }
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
