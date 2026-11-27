// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure formatting & bevel calculations for Atelier chrome (no gi imports).

const VARIANT_LABELS = {
    'Bordeaux': 'QUIET WINE',
    'Oxblood-Noir': 'OBSIDIAN OXBLOOD',
    'Merlot-Day': 'IVORY MERLOT',
};

export function formatPercent(value) {
    const n = Number(value);
    if (!Number.isFinite(n))
        return '0%';
    const pct = Math.max(0, Math.min(200, Math.round(n * 100)));
    return `${pct}%`;
}

export function bevelSpec(isLight, radius = 22) {
    return {
        radius: Math.max(4, Number(radius) || 22),
        // Dark: warm champagne-ivory top edge catchlight; Light: bright porcelain catchlight.
        topRgba: isLight ? [1.0, 1.0, 1.0, 0.90] : [1.0, 0.941, 0.910, 0.16],
    };
}

export function footerMetadata(variantName) {
    return {
        monogram: 'BORDEAUX ATELIER',
        subtitle: VARIANT_LABELS[variantName] ?? String(variantName || 'BORDEAUX').toUpperCase(),
    };
}
