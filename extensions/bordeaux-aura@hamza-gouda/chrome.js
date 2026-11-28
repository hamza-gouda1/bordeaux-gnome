// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Cairo specular bevel overlays (zero idle CPU/frame), live Geist Mono slider
// & OSD readouts, and the Quick Settings Atelier monogram footer.

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {bevelSpec, footerMetadata, formatPercent} from './chromeLogic.js';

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
        this._footer = null;
        this._footerVariantLabel = null;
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
        this._syncFooter(Boolean(cfg.enabled));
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
            sliderId: item.slider.connect('notify::value', () => {
                label.text = formatPercent(item.slider.value);
            }),
            destroyId: item.connect('destroy', () => this._unhookSlider(item)),
        };
        this._sliders.set(item, rec);
    }

    _unhookSlider(item) {
        const rec = this._sliders.get(item);
        if (!rec)
            return;
        this._sliders.delete(item);
        safeDisconnect(rec.slider, rec.sliderId);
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
                text: formatPercent(osd._level.value),
                visible: Boolean(osd._level.visible),
            });
            osd._hbox.add_child(label);
            const sync = () => {
                label.visible = Boolean(osd._level?.visible);
                if (osd._level?.visible)
                    label.text = formatPercent(osd._level.value);
            };
            const rec = {
                osd,
                level: osd._level,
                label,
                valId: osd._level.connect('notify::value', sync),
                visId: osd._level.connect('notify::visible', sync),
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
        safeDisconnect(rec.level, rec.visId);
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

    // ---- Quick Settings Atelier Monogram Footer ---------------------------

    _syncFooter(want) {
        const box = Main.panel?.statusArea?.quickSettings?.menu?.box;
        if (!want || !box) {
            this._removeFooter();
            return;
        }
        const meta = footerMetadata(this._getVariant?.());
        if (!this._footer) {
            const footer = new St.BoxLayout({
                style_class: 'bordeaux-qs-footer',
                x_expand: true,
                vertical: false,
            });
            const left = new St.Label({
                style_class: 'bordeaux-qs-monogram',
                text: meta.monogram,
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const right = new St.Label({
                style_class: 'bordeaux-qs-variant',
                text: meta.subtitle,
                x_align: Clutter.ActorAlign.END,
                y_align: Clutter.ActorAlign.CENTER,
            });
            footer.add_child(left);
            footer.add_child(right);
            box.add_child(footer);
            this._footer = footer;
            this._footerVariantLabel = right;
        } else if (this._footerVariantLabel) {
            this._footerVariantLabel.text = meta.subtitle;
        }
    }

    _removeFooter() {
        if (this._footer) {
            if (this._footer.get_parent?.())
                this._footer.destroy();
            this._footer = null;
            this._footerVariantLabel = null;
        }
    }

    destroy() {
        this._enabled = false;
        this._clearBevels();
        this._clearReadouts();
        this._removeFooter();
    }
}
