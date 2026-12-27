// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// OKLCH per-icon aura extended to the Overview App Grid, App Folders, and
// Alt-Tab / Window Switcher popups.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as Colour from './colour.js';
import {AuraGlowEffect} from './auraShader.js';
import {computeIconAuraMetrics} from './liquidLogic.js';
import {clutterModeFor, motionTimings} from './motionLogic.js';

const EASE_MS = 200;
const REF_GRID_ICON = 96;

function safeDisconnect(obj, id) {
    try {
        if (obj && id)
            obj.disconnect(id);
    } catch {
        // Object already destroyed.
    }
}

export class SurfaceAura {
    constructor({cache, getCfg}) {
        this._cache = cache;
        this._getCfg = getCfg;
        this._enabled = false;
        this._grids = new Map();
        this._gridIcons = new Map();
        this._overviewShowId = 0;
        this._appGridIdleId = 0;
        this._uiGroupId = 0;
        this._scaleId = 0;
        this._switchers = new Map();
        this._switcherItems = new Map();
    }

    enable() {
        if (this._enabled)
            return;
        this._enabled = true;
        const tc = St.ThemeContext.get_for_stage(global.stage);
        this._scaleId = tc?.connect('notify::scale-factor', () => this._onScaleChanged()) ?? 0;
        this.refresh();
    }

    _onScaleChanged() {
        if (!this._enabled)
            return;
        for (const rec of this._gridIcons.values()) {
            if (!rec.dead && rec.colour !== undefined)
                this._styleGridIcon(rec);
        }
        for (const rec of this._switcherItems.values()) {
            if (!rec.dead && rec.colour !== undefined)
                this._updateSwitcherState(rec);
        }
    }

    refresh() {
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        if (cfg.enabled && cfg.appGridAura)
            this._syncAppGrid();
        else
            this._clearAppGrid();

        if (cfg.enabled && cfg.altTabAura)
            this._syncAltTab();
        else
            this._clearAltTab();
    }

    recolour() {
        if (!this._enabled)
            return;
        for (const rec of this._gridIcons.values())
            this._requestGridColour(rec);
        for (const rec of this._switcherItems.values())
            this._requestSwitcherColour(rec);
    }

    // ---- App Grid & App Folders -------------------------------------------

    _scheduleAppGridHook() {
        if (this._appGridIdleId || this._grids.size > 0)
            return;
        this._appGridIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._appGridIdleId = 0;
            if (this._enabled && this._getCfg?.()?.appGridAura)
                this._hookAppGridNow();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._appGridIdleId, '[bordeaux-aura] app-grid-aura');
    }

    _syncAppGrid() {
        if (this._grids.size > 0)
            return;
        if (!Main.overview?.visible && Main.overview?.connect) {
            if (!this._overviewShowId) {
                this._overviewShowId = Main.overview.connect('shown', () => {
                    safeDisconnect(Main.overview, this._overviewShowId);
                    this._overviewShowId = 0;
                    if (this._enabled && this._getCfg?.()?.appGridAura)
                        this._scheduleAppGridHook();
                });
            }
            return;
        }
        this._scheduleAppGridHook();
    }

    _hookAppGridNow() {
        const appDisplay = Main.overview?._overview?._controls?._appDisplay ??
            Main.overview?._overview?.controls?.appDisplay;
        const rootGrid = appDisplay?._grid;
        if (rootGrid)
            this._hookGrid(rootGrid);
    }

    _hookGrid(grid) {
        if (!grid || this._grids.has(grid))
            return;
        const rec = {grid, ids: []};
        rec.ids.push(grid.connect('child-added', (_g, child) => this._hookGridChild(child)));
        rec.ids.push(grid.connect('destroy', () => this._unhookGrid(grid)));
        this._grids.set(grid, rec);
        for (const child of grid.get_children())
            this._hookGridChild(child);
    }

    _hookGridChild(child) {
        if (!child || !this._enabled)
            return;
        if (child.view?._grid)
            this._hookGrid(child.view._grid);
        const isFolder = Boolean(!child.app && child.view && child._iconContainer);
        if ((!child.app && !isFolder) || !child._iconContainer || this._gridIcons.has(child))
            return;

        const glow = new St.Widget({
            name: 'bordeaux-grid-aura',
            reactive: false,
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
        });
        child._iconContainer.insert_child_at_index(glow, 0);

        const rec = {
            appIcon: child,
            isFolder,
            glow,
            auraEffect: null,
            ids: [],
            appIds: [],
            colour: undefined,
            base: 0,
            peak: 0,
            dead: false,
        };
        const upd = () => this._updateGridState(rec, true);
        for (const sig of ['notify::hover', 'notify::has-key-focus', 'notify::pressed']) {
            try {
                rec.ids.push(child.connect(sig, upd));
            } catch {
                // Signal unavailable.
            }
        }
        if (child.app) {
            try {
                rec.appIds.push(child.app.connect('notify::state', upd));
            } catch {
                // App mock or unavailable.
            }
        }
        rec.ids.push(child.connect('destroy', () => {
            rec.dead = true;
            this._unhookGridIcon(child);
        }));
        this._gridIcons.set(child, rec);
        this._requestGridColour(rec);
    }

    _unhookGrid(grid) {
        const rec = this._grids.get(grid);
        if (!rec)
            return;
        this._grids.delete(grid);
        for (const id of rec.ids)
            safeDisconnect(grid, id);
    }

    _unhookGridIcon(appIcon) {
        const rec = this._gridIcons.get(appIcon);
        if (!rec)
            return;
        this._gridIcons.delete(appIcon);
        rec.dead = true;
        for (const id of rec.ids)
            safeDisconnect(appIcon, id);
        for (const id of rec.appIds)
            safeDisconnect(appIcon.app, id);
        const actor = appIcon.icon;
        if (actor) {
            actor.remove_all_transitions?.();
            actor.set_scale?.(1, 1);
        }
        if (rec.auraEffect) {
            rec.auraEffect.release();
            try {
                if (rec.auraEffect.get_actor?.() === rec.glow)
                    rec.glow?.remove_effect?.(rec.auraEffect);
            } catch {
                // Glow already destroyed.
            }
            rec.auraEffect = null;
        }
        if (rec.glow?.get_parent?.())
            rec.glow.destroy();
        rec.glow = null;
        rec.appIcon = null;
    }

    _clearAppGrid() {
        if (this._appGridIdleId) {
            GLib.source_remove(this._appGridIdleId);
            this._appGridIdleId = 0;
        }
        if (this._overviewShowId) {
            safeDisconnect(Main.overview, this._overviewShowId);
            this._overviewShowId = 0;
        }
        for (const grid of [...this._grids.keys()])
            this._unhookGrid(grid);
        for (const icon of [...this._gridIcons.keys()])
            this._unhookGridIcon(icon);
    }

    _requestGridColour(rec) {
        if (rec.isFolder || !rec.appIcon?.app) {
            rec.colour = null;
            this._styleGridIcon(rec);
            this._updateGridState(rec, false);
            return;
        }
        this._cache.request(rec.appIcon.app, colour => {
            if (rec.dead || !this._enabled)
                return;
            rec.colour = colour;
            this._styleGridIcon(rec);
            this._updateGridState(rec, false);
        }, rec);
    }

    _styleGridIcon(rec) {
        const cfg = this._getCfg();
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const size = rec.appIcon.icon?.iconSize || REF_GRID_ICON;
        const pxSize = size * sf;
        const k = pxSize / 48;
        const aura = Colour.auraColour(rec.colour, cfg.accent, cfg.mode);
        rec.base = aura.alpha;
        rec.peak = Colour.stateAlpha(aura.alpha, {
            intensity: cfg.intensity,
            hoverBoost: cfg.hoverBoost,
            onlyOnHover: false,
            hover: true,
            focused: true,
        });
        const m = computeIconAuraMetrics(size, sf, 'grid');
        if (cfg.shaderAura) {
            rec.glow.set_style(null);
            rec.glow.set_size(m.diameter, m.diameter);
            if (!rec.auraEffect) {
                rec.auraEffect = new AuraGlowEffect({paintActor: false});
                rec.glow.add_effect(rec.auraEffect);
            }
            rec.auraEffect.setParams({
                r: aura.r,
                g: aura.g,
                b: aura.b,
                alpha: rec.peak,
                spread: Math.min(1, ((cfg.blur ?? 22) * 1.15) / 48),
                halo: m.halo,
            });
            return;
        }
        if (rec.auraEffect) {
            rec.auraEffect.release();
            if (rec.auraEffect.get_actor?.() === rec.glow)
                rec.glow.remove_effect(rec.auraEffect);
            rec.auraEffect = null;
        }
        const rgba = `rgba(${aura.r},${aura.g},${aura.b},${rec.peak.toFixed(3)})`;
        rec.glow.set_size(m.fallbackDiameter, m.fallbackDiameter);
        rec.glow.set_style(
            `background-color: ${rgba}; border-radius: ${Math.ceil(m.fallbackDiameter / 2)}px;` +
            ` box-shadow: 0 0 ${Math.round(cfg.blur * k)}px ${m.fallbackSpread}px ${rgba};`);
    }

    _updateGridState(rec, animate) {
        if (rec.dead || rec.colour === undefined)
            return;
        const cfg = this._getCfg();
        const icon = rec.appIcon;
        const running = icon.app?.state !== undefined ? icon.app.state !== Shell.AppState.STOPPED : false;
        const a = Colour.stateAlpha(rec.base, {
            intensity: cfg.intensity,
            hoverBoost: cfg.hoverBoost,
            onlyOnHover: cfg.onlyOnHover,
            hover: Boolean(icon.hover),
            focused: Boolean(icon.has_key_focus),
            running,
            pressed: Boolean(icon.pressed),
        });
        const opacity = rec.peak > 0 ? Math.round(255 * Math.min(1, a / rec.peak)) : 0;
        if (!animate || !St.Settings.get().enable_animations) {
            rec.glow.remove_all_transitions();
            rec.glow.opacity = opacity;
        } else {
            rec.glow.ease({
                opacity,
                duration: EASE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        }
        const actor = icon.icon;
        if (actor) {
            if (!cfg.thickAnimations || !St.Settings.get().enable_animations) {
                actor.remove_all_transitions?.();
                actor.set_scale?.(1, 1);
            } else {
                const t = motionTimings(cfg.animationProfile);
                const scale = icon.pressed ? t.liftPress : ((icon.hover || icon.has_key_focus) ? t.liftHover : 1.0);
                actor.set_pivot_point?.(0.5, 0.5);
                if (!animate) {
                    actor.remove_all_transitions?.();
                    actor.set_scale?.(scale, scale);
                } else {
                    actor.ease?.({
                        scale_x: scale,
                        scale_y: scale,
                        duration: t.dockLift,
                        mode: clutterModeFor(Clutter, t.liftMode),
                    });
                }
            }
        }
    }

    // ---- Alt-Tab & Window Switcher ----------------------------------------

    _syncAltTab() {
        if (!this._uiGroupId && Main.uiGroup) {
            this._uiGroupId = Main.uiGroup.connect('child-added', (_g, child) => {
                if (child?.has_style_class_name?.('switcher-popup'))
                    this._hookSwitcherPopup(child);
            });
            for (const child of Main.uiGroup.get_children()) {
                if (child?.has_style_class_name?.('switcher-popup'))
                    this._hookSwitcherPopup(child);
            }
        }
    }

    _hookSwitcherPopup(popup) {
        if (!popup || this._switchers.has(popup))
            return;
        const rec = {popup, ids: [], listIds: []};
        const inspect = child => {
            if (child?._items) {
                for (const itemBox of child._items)
                    this._hookSwitcherItem(itemBox);
                if (child._list && !rec.listIds.length) {
                    rec.listIds.push([child._list, child._list.connect('child-added',
                        (_l, itemBox) => this._hookSwitcherItem(itemBox))]);
                    rec.listIds.push([child._list, child._list.connect('destroy', () => {
                        rec.listIds = [];
                    })]);
                }
            }
        };
        rec.ids.push(popup.connect('child-added', (_p, child) => inspect(child)));
        rec.ids.push(popup.connect('destroy', () => this._unhookSwitcherPopup(popup)));
        this._switchers.set(popup, rec);
        for (const child of popup.get_children())
            inspect(child);
    }

    _unhookSwitcherPopup(popup) {
        const rec = this._switchers.get(popup);
        if (!rec)
            return;
        this._switchers.delete(popup);
        for (const id of rec.ids)
            safeDisconnect(popup, id);
        for (const [list, id] of rec.listIds)
            safeDisconnect(list, id);
    }

    _hookSwitcherItem(itemBox) {
        const inner = itemBox?.get_child?.();
        const app = inner?.app;
        if (!app || this._switcherItems.has(itemBox))
            return;
        const mode = inner._icon ? 'window' : (inner._iconBin ? 'app' : null);
        if (!mode)
            return;

        let glow = null;
        if (mode === 'window') {
            glow = new St.Widget({
                name: 'bordeaux-switcher-aura',
                reactive: false,
                x_expand: true,
                y_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                opacity: 0,
            });
            inner._icon.insert_child_at_index(glow, 0);
        }

        const rec = {
            itemBox,
            inner,
            app,
            mode,
            glow,
            auraEffect: null,
            ids: [],
            colour: undefined,
            dead: false,
        };
        rec.ids.push(itemBox.connect('style-changed', () => this._updateSwitcherState(rec)));
        rec.ids.push(itemBox.connect('destroy', () => {
            rec.dead = true;
            this._unhookSwitcherItem(itemBox);
        }));
        this._switcherItems.set(itemBox, rec);
        this._requestSwitcherColour(rec);
    }

    _unhookSwitcherItem(itemBox) {
        const rec = this._switcherItems.get(itemBox);
        if (!rec)
            return;
        this._switcherItems.delete(itemBox);
        rec.dead = true;
        for (const id of rec.ids)
            safeDisconnect(itemBox, id);
        if (rec.auraEffect) {
            rec.auraEffect.release();
            try {
                const target = rec.mode === 'app' ? rec.inner?._iconBin : rec.glow;
                if (rec.auraEffect.get_actor?.() === target)
                    target?.remove_effect?.(rec.auraEffect);
            } catch {
                // Target already destroyed.
            }
            rec.auraEffect = null;
        }
        if (rec.glow?.get_parent?.())
            rec.glow.destroy();
        else if (rec.mode === 'app')
            rec.inner?._iconBin?.set_style(null);
        rec.glow = null;
        rec.inner = null;
        rec.itemBox = null;
    }

    _requestSwitcherColour(rec) {
        this._cache.request(rec.app, colour => {
            if (rec.dead || !this._enabled)
                return;
            rec.colour = colour;
            this._updateSwitcherState(rec);
        }, rec);
    }

    _updateSwitcherState(rec) {
        if (rec.dead || rec.colour === undefined)
            return;
        const cfg = this._getCfg();
        const selected = Boolean(rec.itemBox.has_style_pseudo_class?.('selected') || rec.itemBox.hover);
        const aura = Colour.auraColour(rec.colour, cfg.accent, cfg.mode);
        const alpha = Colour.stateAlpha(aura.alpha, {
            intensity: cfg.intensity,
            hoverBoost: cfg.hoverBoost,
            onlyOnHover: false,
            hover: selected,
            focused: selected,
            running: true,
        });
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const rgba = `rgba(${aura.r},${aura.g},${aura.b},${alpha.toFixed(3)})`;
        if (rec.mode === 'app') {
            const m = computeIconAuraMetrics(rec.inner._size || 64, sf, 'switcher-app');
            if (cfg.shaderAura) {
                rec.inner._iconBin.set_style(null);
                if (!rec.auraEffect) {
                    rec.auraEffect = new AuraGlowEffect({paintActor: true});
                    rec.inner._iconBin.add_effect(rec.auraEffect);
                }
                rec.auraEffect.setParams({
                    r: aura.r,
                    g: aura.g,
                    b: aura.b,
                    alpha: alpha <= 0.01 ? 0 : alpha,
                    spread: Math.min(1, ((cfg.blur ?? 22) * (selected ? 1.25 : 0.9)) / 48),
                    halo: m.halo,
                });
                return;
            }
            if (rec.auraEffect) {
                rec.auraEffect.release();
                if (rec.auraEffect.get_actor?.() === rec.inner._iconBin)
                    rec.inner._iconBin.remove_effect(rec.auraEffect);
                rec.auraEffect = null;
            }
            if (alpha <= 0.01) {
                rec.inner._iconBin.set_style(null);
            } else {
                const blurPx = Math.round(cfg.blur * sf * (selected ? 1.3 : 0.9));
                rec.inner._iconBin.set_style(
                    `background-color: ${rgba}; border-radius: 999px;` +
                    ` box-shadow: 0 0 ${blurPx}px ${Math.round((selected ? 10 : 5) * sf)}px ${rgba};`);
            }
            return;
        }
        const m = computeIconAuraMetrics(rec.inner._size || 64, sf, 'switcher-window');
        if (cfg.shaderAura) {
            rec.glow.set_style(null);
            rec.glow.set_size(m.diameter, m.diameter);
            if (!rec.auraEffect) {
                rec.auraEffect = new AuraGlowEffect({paintActor: false});
                rec.glow.add_effect(rec.auraEffect);
            }
            rec.auraEffect.setParams({
                r: aura.r,
                g: aura.g,
                b: aura.b,
                alpha,
                spread: Math.min(1, ((cfg.blur ?? 22) * 1.15) / 48),
                halo: m.halo,
            });
            rec.glow.opacity = selected ? 255 : 155;
            return;
        }
        if (rec.auraEffect) {
            rec.auraEffect.release();
            if (rec.auraEffect.get_actor?.() === rec.glow)
                rec.glow.remove_effect(rec.auraEffect);
            rec.auraEffect = null;
        }
        rec.glow.set_size(m.fallbackDiameter, m.fallbackDiameter);
        rec.glow.set_style(
            `background-color: ${rgba}; border-radius: ${Math.ceil(m.fallbackDiameter / 2)}px;` +
            ` box-shadow: 0 0 ${Math.round(cfg.blur * sf * 1.2)}px ${m.fallbackSpread}px ${rgba};`);
        rec.glow.opacity = selected ? 255 : 140;
    }

    _clearAltTab() {
        if (this._uiGroupId) {
            safeDisconnect(Main.uiGroup, this._uiGroupId);
            this._uiGroupId = 0;
        }
        for (const popup of [...this._switchers.keys()])
            this._unhookSwitcherPopup(popup);
        for (const itemBox of [...this._switcherItems.keys()])
            this._unhookSwitcherItem(itemBox);
    }

    destroy() {
        this._enabled = false;
        safeDisconnect(St.ThemeContext.get_for_stage(global.stage), this._scaleId);
        this._scaleId = 0;
        this._clearAppGrid();
        this._clearAltTab();
    }
}
