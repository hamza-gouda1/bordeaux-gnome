// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Cairo specular bevel overlays (zero idle CPU/frame) and live Geist Mono slider
// & OSD readouts.

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    bevelSpec,
    clampOverampVolume,
    formatPercent,
    resolveSliderReadout,
    shouldShowOsdPercent,
    slabInset,
} from './chromeLogic.js';

function osdIconNames(osd) {
    const names = [];
    const gicon = osd?._icon?.gicon;
    if (typeof gicon?.get_names === 'function')
        names.push(...gicon.get_names());
    const fileBase = gicon?.get_file?.()?.get_basename?.();
    if (fileBase)
        names.push(fileBase);
    if (osd?._icon?.icon_name)
        names.push(osd._icon.icon_name);
    return names;
}

function safeDisconnect(obj, id) {
    try {
        if (obj && id)
            obj.disconnect(id);
    } catch {
        // Object already destroyed.
    }
}

// Room above the slab for its arrow (-arrow-rise) and below the corner for the fade.
const BEVEL_EXTRA = 20;
// Followed from the target, so the highlight opens and closes with its surface.
const BEVEL_BOUND = ['opacity', 'scale-x', 'scale-y', 'translation-x', 'translation-y'];
const SLIDER_KEY_SYMS = new Set([
    Clutter.KEY_Left,
    Clutter.KEY_Right,
    Clutter.KEY_KP_Left,
    Clutter.KEY_KP_Right,
    Clutter.KEY_Home,
    Clutter.KEY_End,
]);
const USER_INPUT_DISPATCH_WINDOW_MS = 50;

export class AtelierChrome {
    constructor({getCfg, getVariant}) {
        this._getCfg = getCfg;
        this._getVariant = getVariant;
        this._enabled = false;
        this._bevels = new Map();
        this._sliders = new Map();
        this._osds = new Map();
        this._gridId = 0;
        this._monitorsId = 0;
        this._scaleId = 0;
    }

    _isLight() {
        return this._getVariant?.() === 'Merlot-Day';
    }

    enable() {
        if (this._enabled)
            return;
        this._enabled = true;
        // New monitors get new OSD windows, whether or not readouts are on.
        this._monitorsId = Main.layoutManager?.connect('monitors-changed', () => {
            this._clearOsds();
            this.refresh();
        }) ?? 0;
        const tc = St.ThemeContext.get_for_stage(global.stage);
        this._scaleId = tc?.connect('notify::scale-factor', () => this._onScaleChanged()) ?? 0;
        this.refresh();
    }

    _onScaleChanged() {
        if (!this._enabled)
            return;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        for (const rec of this._bevels.values()) {
            if (rec.dead)
                continue;
            rec.area.height = Math.ceil((rec.radius + BEVEL_EXTRA) * sf);
            rec.at = slabInset(rec.slab, rec.target);
            rec.area.queue_repaint();
        }
    }

    refresh() {
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        this._syncBevels(Boolean(cfg.enabled && cfg.specularBevels && !cfg.liquidSurfaces));
        this._syncReadouts(Boolean(cfg.enabled && cfg.liveReadouts));
    }

    // ---- Cairo top specular bevel overlays --------------------------------

    _syncBevels(want) {
        if (!want) {
            this._clearBevels();
            return;
        }
        const qs = Main.panel?.statusArea?.quickSettings;
        if (qs?.menu?.actor && qs.menu._boxPointer)
            this._ensureBevel('qs', qs.menu.actor, qs.menu._boxPointer, qs.menu.box, 22);
        // Not the calendar: an ordinary popup's `menu.actor` is its BoxPointer, which only
        // allocates its own bin and border. A bevel there is never drawn, only warned about.
        for (const [i, osd] of (Main.osdWindowManager?._osdWindows ?? []).entries()) {
            if (osd && osd._hbox)
                this._ensureBevel(`osd-${i}`, osd, osd._hbox, osd._hbox, 22);
        }
        for (const rec of this._bevels.values())
            rec.area.queue_repaint();
    }

    /** A highlight in `parent`, laid over its child `target`, along the top of `slab`. */
    _ensureBevel(key, parent, target, slab, radius) {
        if (parent === target || !slab)
            return;
        if (this._bevels.has(key)) {
            const existing = this._bevels.get(key);
            if (existing.target === target && !existing.dead)
                return;
            this._removeBevel(key);
        }
        const sf = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
        const area = new St.DrawingArea({
            name: 'bordeaux-specular-bevel',
            reactive: false,
            can_focus: false,
            height: Math.ceil((radius + BEVEL_EXTRA) * sf),
        });
        area.set_pivot_point(0.5, 0);
        area.add_constraint(new Clutter.BindConstraint({
            source: target,
            coordinate: Clutter.BindCoordinate.POSITION,
        }));
        area.add_constraint(new Clutter.BindConstraint({
            source: target,
            coordinate: Clutter.BindCoordinate.WIDTH,
        }));
        const rec = {area, parent, target, slab, radius, dead: false, ids: [], at: null, slabId: 0, slabDestroyId: 0, targetDestroyId: 0, bindings: []};
        rec.bindings = BEVEL_BOUND.map(prop =>
            target.bind_property(prop, area, prop, GObject.BindingFlags.SYNC_CREATE));
        // Measure when the layout changes, never while painting (see slabInset).
        const measure = () => {
            const at = slabInset(slab, target);
            if (at?.x === rec.at?.x && at?.y === rec.at?.y && at?.width === rec.at?.width)
                return;
            rec.at = at;
            area.queue_repaint();
        };
        rec.slabId = slab.connect('notify::allocation', measure);
        // A menu can dispose its slab or target before this overlay. Disconnecting
        // from a disposed actor logs a critical warning, so forget its handlers
        // and remove the orphaned bevel area as soon as it goes.
        rec.slabDestroyId = slab.connect('destroy', () => {
            rec.slabId = 0;
            rec.slabDestroyId = 0;
            rec.slab = null;
            this._removeBevel(key);
        });
        rec.targetDestroyId = target.connect('destroy', () => {
            rec.targetDestroyId = 0;
            rec.target = null;
            this._removeBevel(key);
        });
        measure();
        rec.ids.push(area.connect('repaint', a => this._paintBevel(a, rec)));
        rec.ids.push(area.connect('destroy', () => {
            rec.dead = true;
            this._releaseBevel(rec);
            this._bevels.delete(key);
        }));
        parent.add_child(area);
        this._bevels.set(key, rec);
    }

    _paintBevel(area, rec) {
        if (rec.dead)
            return;
        const [, h] = area.get_surface_size();
        const {at} = rec;
        if (!at || at.width <= 8 || h <= 8)
            return;
        const cr = area.get_context();
        try {
            const sf = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
            const spec = bevelSpec(this._isLight(), rec.radius);
            const inset = 1.0 * sf;
            const x0 = at.x + inset;
            const x1 = at.x + at.width - inset;
            const y0 = at.y + inset;
            const r = Math.max(2, Math.min(spec.radius * sf, (x1 - x0) / 2, h - y0 - inset));
            cr.newPath();
            cr.moveTo(x0, y0 + r);
            cr.arc(x0 + r, y0 + r, r, Math.PI, 1.5 * Math.PI);
            cr.lineTo(x1 - r, y0);
            cr.arc(x1 - r, y0 + r, r, 1.5 * Math.PI, 2 * Math.PI);
            const grad = new Cairo.LinearGradient(0, y0, 0, y0 + r + 2 * sf);
            grad.addColorStopRGBA(0, spec.topRgba[0], spec.topRgba[1], spec.topRgba[2], spec.topRgba[3]);
            grad.addColorStopRGBA(1, spec.topRgba[0], spec.topRgba[1], spec.topRgba[2], 0);
            cr.setSource(grad);
            cr.setLineWidth(1 * sf);
            cr.stroke();
        } finally {
            cr.$dispose();
        }
    }

    _releaseBevel(rec) {
        for (const binding of rec.bindings.splice(0))
            binding.unbind();
        safeDisconnect(rec.slab, rec.slabId);
        safeDisconnect(rec.slab, rec.slabDestroyId);
        safeDisconnect(rec.target, rec.targetDestroyId);
        rec.slabId = 0;
        rec.slabDestroyId = 0;
        rec.targetDestroyId = 0;
    }

    _removeBevel(key) {
        const rec = this._bevels.get(key);
        if (!rec)
            return;
        this._bevels.delete(key);
        rec.dead = true;
        this._releaseBevel(rec);
        for (const id of rec.ids)
            safeDisconnect(rec.area, id);
        if (rec.area.get_parent?.())
            rec.area.destroy();
    }

    _clearBevels() {
        for (const key of [...this._bevels.keys()])
            this._removeBevel(key);
    }

    // ---- Live Geist Mono slider & OSD readouts ----------------------------

    _syncReadouts(want) {
        if (!want) {
            this._clearReadouts();
            return;
        }
        const qs = Main.panel?.statusArea?.quickSettings;
        if (qs?.menu?._grid) {
            for (const child of qs.menu._grid.get_children())
                this._hookSliderItem(child);
            if (!this._gridId) {
                this._gridId = qs.menu._grid.connect('child-added',
                    (_grid, child) => this._hookSliderItem(child));
            }
        }
        this._hookOsds();
    }

    _hookSliderItem(item) {
        if (!item?.slider || typeof item.get_child !== 'function' || this._sliders.has(item))
            return;
        const box = item.get_child();
        if (!box?.add_child)
            return;
        const label = new St.Label({
            style_class: 'bordeaux-slider-value',
            y_align: Clutter.ActorAlign.CENTER,
            text: formatPercent(item.slider.value),
        });
        if (item._menuButton && item._menuButton.get_parent?.() === box)
            box.insert_child_below(label, item._menuButton);
        else
            box.add_child(label);

        const rec = {
            item,
            slider: item.slider,
            label,
            dragging: Boolean(item._inDrag || item.slider._dragging),
            readoutState: {manualExact: false, manualPct: null, manualAtMs: -Infinity},
            pendingUserInputAtMs: -Infinity,
            sliderId: 0,
            maxId: 0,
            dragBeginId: 0,
            dragEndId: 0,
            scrollId: 0,
            keyPressId: 0,
            destroyId: 0,
        };
        const nowMs = () => Math.floor(GLib.get_monotonic_time() / 1000);
        const sync = (fromUserInput = false) => {
            const now = nowMs();
            const isDragging = Boolean(rec.dragging || item._inDrag || item.slider._dragging);
            const recentInput = Number.isFinite(rec.pendingUserInputAtMs) &&
                (now - rec.pendingUserInputAtMs) <= USER_INPUT_DISPATCH_WINDOW_MS;
            if (recentInput)
                rec.pendingUserInputAtMs = -Infinity;
            if (!isDragging && item._stream && item._control) {
                const maxPct = item.slider.maximumValue > 1.0 ? 150 : 100;
                const clamped = clampOverampVolume(
                    item._stream.volume,
                    item._control.get_vol_max_norm(),
                    maxPct,
                );
                if (clamped !== null) {
                    item._stream.volume = clamped;
                    item._stream.push_volume();
                }
            }
            const resolved = resolveSliderReadout(rec.readoutState, {
                value: item.slider.value,
                isDragging,
                userInput: Boolean(fromUserInput || recentInput),
                nowMs: now,
            });
            rec.readoutState = resolved.state;
            label.text = resolved.text;
        };
        // Wrap notify callbacks so GObject's (actor, pspec) args never look like fromUserInput.
        rec.sliderId = item.slider.connect('notify::value', () => sync());
        rec.maxId = item.slider.connect('notify::maximum-value', () => sync());
        rec.dragBeginId = item.slider.connect('drag-begin', () => {
            rec.dragging = true;
            sync(true);
        });
        rec.dragEndId = item.slider.connect('drag-end', () => {
            rec.dragging = false;
            sync(true);
        });
        rec.scrollId = item.slider.connect('scroll-event', (_actor, event) => {
            const flags = event?.get_flags?.() ?? 0;
            const emulated = Clutter.EventFlags?.FLAG_POINTER_EMULATED ?? 0;
            if (!(flags & emulated))
                rec.pendingUserInputAtMs = nowMs();
            return Clutter.EVENT_PROPAGATE;
        });
        rec.keyPressId = item.slider.connect('key-press-event', (_actor, event) => {
            if (SLIDER_KEY_SYMS.has(event?.get_key_symbol?.()))
                rec.pendingUserInputAtMs = nowMs();
            return Clutter.EVENT_PROPAGATE;
        });
        rec.destroyId = item.connect('destroy', () => this._unhookSlider(item));
        this._sliders.set(item, rec);
    }

    _unhookSlider(item) {
        const rec = this._sliders.get(item);
        if (!rec)
            return;
        this._sliders.delete(item);
        safeDisconnect(rec.slider, rec.sliderId);
        safeDisconnect(rec.slider, rec.maxId);
        safeDisconnect(rec.slider, rec.dragBeginId);
        safeDisconnect(rec.slider, rec.dragEndId);
        safeDisconnect(rec.slider, rec.scrollId);
        safeDisconnect(rec.slider, rec.keyPressId);
        safeDisconnect(rec.item, rec.destroyId);
        if (rec.label.get_parent?.())
            rec.label.destroy();
    }

    _hookOsds() {
        for (const osd of Main.osdWindowManager?._osdWindows ?? []) {
            if (!osd?._hbox || !osd._level || this._osds.has(osd))
                continue;
            const label = new St.Label({
                style_class: 'bordeaux-osd-value',
                y_align: Clutter.ActorAlign.CENTER,
                text: '',
                visible: false,
            });
            osd._hbox.add_child(label);
            const sync = () => {
                const show = shouldShowOsdPercent({
                    levelVisible: Boolean(osd._level?.visible),
                    labelVisible: Boolean(osd._label?.visible && osd._label?.text),
                    iconNames: osdIconNames(osd),
                });
                label.visible = show;
                if (show)
                    label.text = formatPercent(osd._level.value);
            };
            sync();
            const rec = {
                osd,
                level: osd._level,
                icon: osd._icon,
                osdLabel: osd._label,
                label,
                valId: osd._level.connect('notify::value', sync),
                maxId: osd._level.connect('notify::maximum-value', sync),
                visId: osd._level.connect('notify::visible', sync),
                iconGiconId: osd._icon ? osd._icon.connect('notify::gicon', sync) : 0,
                iconNameId: osd._icon ? osd._icon.connect('notify::icon-name', sync) : 0,
                labelVisId: osd._label ? osd._label.connect('notify::visible', sync) : 0,
                labelTextId: osd._label ? osd._label.connect('notify::text', sync) : 0,
                destroyId: osd.connect('destroy', () => this._unhookOsd(osd)),
            };
            this._osds.set(osd, rec);
        }
    }

    _unhookOsd(osd) {
        const rec = this._osds.get(osd);
        if (!rec)
            return;
        this._osds.delete(osd);
        safeDisconnect(rec.level, rec.valId);
        safeDisconnect(rec.level, rec.maxId);
        safeDisconnect(rec.level, rec.visId);
        safeDisconnect(rec.icon, rec.iconGiconId);
        safeDisconnect(rec.icon, rec.iconNameId);
        safeDisconnect(rec.osdLabel, rec.labelVisId);
        safeDisconnect(rec.osdLabel, rec.labelTextId);
        safeDisconnect(rec.osd, rec.destroyId);
        if (rec.label.get_parent?.())
            rec.label.destroy();
    }

    _clearOsds() {
        for (const osd of [...this._osds.keys()])
            this._unhookOsd(osd);
    }

    _clearReadouts() {
        if (this._gridId) {
            safeDisconnect(Main.panel?.statusArea?.quickSettings?.menu?._grid, this._gridId);
            this._gridId = 0;
        }
        for (const item of [...this._sliders.keys()])
            this._unhookSlider(item);
        this._clearOsds();
    }

    destroy() {
        this._enabled = false;
        safeDisconnect(Main.layoutManager, this._monitorsId);
        this._monitorsId = 0;
        safeDisconnect(St.ThemeContext.get_for_stage(global.stage), this._scaleId);
        this._scaleId = 0;
        this._clearBevels();
        this._clearReadouts();
    }
}
