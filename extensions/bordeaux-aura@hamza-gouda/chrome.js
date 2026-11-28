// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Cairo specular bevel overlays (zero idle CPU/frame) and live Geist Mono slider
// & OSD readouts.

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    bevelSpec,
    clampOverampVolume,
    formatPercent,
    shouldShowOsdPercent,
    snapBrightnessPercent,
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
    }

    _isLight() {
        return this._getVariant?.() === 'Merlot-Day';
    }

    enable() {
        if (this._enabled)
            return;
        this._enabled = true;
        this.refresh();
    }

    refresh() {
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        this._syncBevels(Boolean(cfg.enabled && cfg.specularBevels));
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
            this._ensureBevel('qs', qs.menu.actor, qs.menu._boxPointer, 22);
        const cal = Main.panel?.statusArea?.dateMenu;
        if (cal?.menu?.actor && cal.menu._boxPointer)
            this._ensureBevel('cal', cal.menu.actor, cal.menu._boxPointer, 22);
        for (const [i, osd] of (Main.osdWindowManager?._osdWindows ?? []).entries()) {
            if (osd && osd._hbox)
                this._ensureBevel(`osd-${i}`, osd, osd._hbox, 22);
        }
        for (const rec of this._bevels.values())
            rec.area.queue_repaint();
    }

    _ensureBevel(key, parent, target, radius) {
        if (this._bevels.has(key)) {
            const existing = this._bevels.get(key);
            if (existing.target === target && !existing.dead)
                return;
            this._removeBevel(key);
        }
        const arrowRise = target?._arrowSide === St.Side.TOP &&
            typeof target.get_arrow_rise === 'function'
            ? target.get_arrow_rise()
            : 12;
        const area = new St.DrawingArea({
            name: 'bordeaux-specular-bevel',
            reactive: false,
            can_focus: false,
            height: Math.ceil(radius + 4 + Math.max(0, arrowRise)),
        });
        area.add_constraint(new Clutter.BindConstraint({
            source: target,
            coordinate: Clutter.BindCoordinate.POSITION,
        }));
        area.add_constraint(new Clutter.BindConstraint({
            source: target,
            coordinate: Clutter.BindCoordinate.WIDTH,
        }));
        const rec = {area, parent, target, radius, dead: false, ids: []};
        rec.ids.push(area.connect('repaint', a => this._paintBevel(a, rec)));
        rec.ids.push(area.connect('destroy', () => {
            rec.dead = true;
            this._bevels.delete(key);
        }));
        parent.add_child(area);
        this._bevels.set(key, rec);
    }

    _paintBevel(area, rec) {
        if (rec.dead)
            return;
        const [w, h] = area.get_surface_size();
        if (w <= 8 || h <= 8)
            return;
        const cr = area.get_context();
        try {
            const sf = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
            const spec = bevelSpec(this._isLight(), rec.radius);
            const arrowRise = rec.target?._arrowSide === St.Side.TOP &&
                typeof rec.target.get_arrow_rise === 'function'
                ? rec.target.get_arrow_rise()
                : 0;
            const inset = 1.0 * sf;
            const y0 = inset + arrowRise * sf;
            const r = Math.max(2, Math.min(spec.radius * sf, w / 2 - inset, h - y0 - inset));
            const x0 = inset;
            const x1 = w - inset;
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

    _removeBevel(key) {
        const rec = this._bevels.get(key);
        if (!rec)
            return;
        this._bevels.delete(key);
        rec.dead = true;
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
        if (!this._monitorsId && Main.layoutManager) {
            this._monitorsId = Main.layoutManager.connect('monitors-changed', () => {
                this._clearOsds();
                this._syncBevels(Boolean(this._getCfg?.()?.specularBevels));
                if (this._getCfg?.()?.liveReadouts)
                    this._hookOsds();
            });
        }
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
            lastPct: Math.round(item.slider.value * 100),
            sliderId: 0,
            maxId: 0,
            dragBeginId: 0,
            dragEndId: 0,
            destroyId: 0,
        };
        const sync = () => {
            const isDragging = Boolean(rec.dragging || item._inDrag || item.slider._dragging);
            if (!isDragging) {
                if (item._stream && item._control) {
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
                } else if (item._proxy?.g_interface_name === 'org.gnome.SettingsDaemon.Power.Screen') {
                    const curPct = Math.round(item.slider.value * 100);
                    const target = snapBrightnessPercent(curPct, rec.lastPct, 5);
                    if (target !== null)
                        item._proxy.Brightness = target;
                }
            }
            rec.lastPct = Math.round(item.slider.value * 100);
            label.text = isDragging
                ? formatPercent(item.slider.value, {snapStep: 0})
                : formatPercent(item.slider.value);
        };
        rec.sliderId = item.slider.connect('notify::value', sync);
        rec.maxId = item.slider.connect('notify::maximum-value', sync);
        rec.dragBeginId = item.slider.connect('drag-begin', () => {
            rec.dragging = true;
        });
        rec.dragEndId = item.slider.connect('drag-end', () => {
            rec.dragging = false;
            sync();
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
        if (this._monitorsId) {
            safeDisconnect(Main.layoutManager, this._monitorsId);
            this._monitorsId = 0;
        }
        for (const item of [...this._sliders.keys()])
            this._unhookSlider(item);
        this._clearOsds();
    }

    destroy() {
        this._enabled = false;
        this._clearBevels();
        this._clearReadouts();
    }
}
