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
        this._themesDirs = [
            `${dataDir}/themes`,
            GLib.build_filenamev([GLib.get_home_dir(), '.themes']),
            ...GLib.get_system_data_dirs().map(d => GLib.build_filenamev([d, 'themes'])),
        ];
        this._getVariant = getVariant;
        this._getCeremonial = getCeremonial;
        this._loaded = [];
        this._loadedTheme = null;
        this._loadedKey = '';
        this._themeChangedId = 0;
        this._idleId = 0;
        this._reloading = false;
        this._destroyed = false;
    }

    _theme() {
        return St.ThemeContext.get_for_stage(global.stage)?.get_theme() ?? null;
    }

    enable() {
        this._scheduleReload();
        if (!this._themeChangedId) {
            const ctx = St.ThemeContext.get_for_stage(global.stage);
            this._themeChangedId = ctx?.connect('changed', () => this._scheduleReload()) ?? 0;
        }
    }

    _scheduleReload() {
        if (this._destroyed || this._idleId || this._reloading)
            return;
        // Coalesce sessionMode lock transition + user-theme teardown into a single pass.
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = 0;
            if (!this._destroyed)
                this.reload();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._idleId, '[bordeaux-aura] lockscreen theme');
    }

    _resolvePaths(variant, ceremonial) {
        for (const dir of this._themesDirs) {
            const candidate = lockStylesheetPaths(dir, variant, ceremonial);
            if (Gio.File.new_for_path(candidate[0]).query_exists(null))
                return candidate;
        }
        return lockStylesheetPaths(this._themesDirs[0], variant, ceremonial);
    }

    reload() {
        if (this._destroyed || this._reloading)
            return;
        const theme = this._theme();
        if (!theme)
            return;
        const variant = this._getVariant?.() ?? 'Bordeaux';
        const ceremonial = Boolean(this._getCeremonial?.());
        const paths = this._resolvePaths(variant, ceremonial);
        const key = paths.join('|');
        if (this._loadedTheme === theme && this._loadedKey === key)
            return;

        this._reloading = true;
        try {
            this._unloadAll();
            const nextLoaded = [];
            for (const path of paths) {
                const file = Gio.File.new_for_path(path);
                if (!file.query_exists(null))
                    continue;
                try {
                    theme.load_stylesheet(file);
                    nextLoaded.push(file);
                } catch (e) {
                    console.warn(`[bordeaux-aura] lock stylesheet ${path}: ${e.message}`);
                }
            }
            this._loaded = nextLoaded;
            this._loadedTheme = nextLoaded.length ? theme : null;
            this._loadedKey = nextLoaded.length ? key : '';
        } finally {
            this._reloading = false;
        }
    }

    _unloadAll() {
        const theme = this._loadedTheme ?? this._theme();
        for (const file of this._loaded.splice(0)) {
            try {
                theme?.unload_stylesheet(file);
            } catch {
                // Stylesheet already unloaded or theme replaced.
            }
        }
        this._loadedTheme = null;
        this._loadedKey = '';
    }

    destroy() {
        this._destroyed = true;
        if (this._idleId) {
            GLib.source_remove(this._idleId);
            this._idleId = 0;
        }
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
