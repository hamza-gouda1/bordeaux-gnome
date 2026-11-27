// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure stylesheet path resolver for lock screen / unlock-dialog (no gi imports).

export function lockStylesheetPaths(themesDir, variant, ceremonial = false) {
    const base = `${themesDir}/${variant}/gnome-shell`;
    const list = [`${base}/gnome-shell.css`];
    if (ceremonial)
        list.push(`${base}/lock-ceremonial.css`);
    return list;
}
