// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Lock-screen (unlock-dialog) dynamic stylesheet loader using St.Theme.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {lockStylesheetPaths} from './lockscreenLogic.js';

export {lockStylesheetPaths};

export class LockScreenTheme {
    constructor({dataDir = GLib.get_user_data_dir(), getVariant, getCeremonial} = {}) {
        this._themesDir = `${dataDir}/themes`;
        this._getVariant = getVariant;
        this._getCeremonial = getCeremonial;
        this._loaded = [];
        this._themeChangedId = 0;
        this._reloading = false;
    }

    _theme() {
        return St.ThemeContext.get_for_stage(global.stage)?.get_theme() ?? null;
    }

    enable() {
        this.reload();
        if (!this._themeChangedId) {
            const ctx = St.ThemeContext.get_for_stage(global.stage);
            this._themeChangedId = ctx?.connect('changed', () => this.reload()) ?? 0;
        }
    }

    reload() {
        if (this._reloading)
            return;
        this._reloading = true;
        try {
            this._unloadAll();
            const theme = this._theme();
            if (!theme)
                return;
            const variant = this._getVariant?.() ?? 'Bordeaux';
            const ceremonial = Boolean(this._getCeremonial?.());
            for (const path of lockStylesheetPaths(this._themesDir, variant, ceremonial)) {
                const file = Gio.File.new_for_path(path);
                if (!file.query_exists(null))
                    continue;
                try {
                    theme.load_stylesheet(file);
                    this._loaded.push(file);
                } catch (e) {
                    console.warn(`[bordeaux-aura] lock stylesheet ${path}: ${e.message}`);
                }
            }
        } finally {
            this._reloading = false;
        }
    }

    _unloadAll() {
        const theme = this._theme();
        for (const file of this._loaded.splice(0)) {
            try {
                theme?.unload_stylesheet(file);
            } catch {
                // Stylesheet already unloaded or theme replaced.
            }
        }
    }

    destroy() {
        if (this._themeChangedId) {
            try {
                St.ThemeContext.get_for_stage(global.stage)?.disconnect(this._themeChangedId);
            } catch {
                // Stage gone.
            }
            this._themeChangedId = 0;
        }
        this._unloadAll();
    }
}
