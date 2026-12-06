// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
//
// Direct-stage radial SDF icon aura effect (zero per-icon CSS box-shadow parsing).

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';

import {clamp} from './liquidLogic.js';
import {AURA_DECLARATIONS, AURA_FRAGMENT} from './liquidShaders.js';

const UNIFORM_NAMES = [
    'u_size_x', 'u_size_y', 'u_r', 'u_g', 'u_b', 'u_alpha', 'u_spread', 'u_opacity',
];

let _basePipeline = null;
let _dummyTex = null;
let _uniformLocs = null;

function ensureAuraPipeline() {
    if (_basePipeline)
        return true;
    try {
        const ctx = (global.stage?.context?.get_backend?.() ?? Clutter.get_default_backend()).get_cogl_context();
        const tex = Cogl.Texture2D.new_from_data(ctx, 1, 1,
            Cogl.PixelFormat.RGBA_8888_PRE, 4, new Uint8Array([255, 255, 255, 255]));
        const base = Cogl.Pipeline.new(ctx);
        base.set_layer_texture(0, tex);
        base.set_blend('RGBA = ADD(SRC_COLOR, DST_COLOR*(1-SRC_COLOR[A]))');
        const fs = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, AURA_DECLARATIONS, null);
        fs.set_replace(AURA_FRAGMENT);
        base.add_snippet(fs);

        _uniformLocs = Object.create(null);
        for (const name of UNIFORM_NAMES)
            _uniformLocs[name] = base.get_uniform_location(name);
        _dummyTex = tex;
        _basePipeline = base;
        return true;
    } catch (e) {
        console.warn(`[bordeaux-aura] AuraGlowEffect shader pipeline unavailable: ${e.message}`);
        return false;
    }
}

export function releaseAuraPipeline() {
    _basePipeline = null;
    _dummyTex = null;
    _uniformLocs = null;
}

export const AuraGlowEffect = GObject.registerClass(
class BordeauxAuraGlowEffect extends Clutter.Effect {
    _init({paintActor = false} = {}) {
        super._init();
        this._pipeline = ensureAuraPipeline() ? (_basePipeline?.copy() ?? null) : null;
        this._paintActor = Boolean(paintActor);
        this._r = 0.62;
        this._g = 0.16;
        this._b = 0.28;
        this._alpha = 0;
        this._spread = 0.5;
        this._halo = 0;
        this._lastW = -1;
        this._lastH = -1;
        this._lastHalo = -1;
        this._lastOpacity = -1;
    }

    setParams({r, g, b, alpha, spread = 0.5, halo = 0}) {
        const sr = Number.isFinite(r) ? r : 158;
        const sg = Number.isFinite(g) ? g : 42;
        const sb = Number.isFinite(b) ? b : 71;
        const sa = Number.isFinite(alpha) ? alpha : 0;
        const ss = Number.isFinite(spread) ? spread : 0.5;
        const sh = Number.isFinite(halo) ? halo : 0;
        this._r = clamp(sr / 255, 0, 1);
        this._g = clamp(sg / 255, 0, 1);
        this._b = clamp(sb / 255, 0, 1);
        this._alpha = clamp(sa, 0, 1);
        this._spread = clamp(ss, 0, 1);
        this._halo = Math.max(0, sh);
        this._setScalar('u_r', this._r);
        this._setScalar('u_g', this._g);
        this._setScalar('u_b', this._b);
        this._setScalar('u_alpha', this._alpha);
        this._setScalar('u_spread', this._spread);
        this.queue_repaint();
    }

    _setScalar(name, value) {
        if (!this._pipeline)
            return;
        const loc = _uniformLocs?.[name] ?? -1;
        if (loc >= 0)
            this._pipeline.set_uniform_1f(loc, value);
    }

    release() {
        this._pipeline = null;
    }

    vfunc_modify_paint_volume(pv) {
        const actor = this.get_actor();
        if (!actor || !actor.has_allocation?.())
            return false;
        const m = this._halo;
        if (m <= 0)
            return true;
        const alloc = actor.allocation;
        const box = new Clutter.ActorBox();
        box.set_origin(-m, -m);
        box.set_size(alloc.get_width() + 2 * m, alloc.get_height() + 2 * m);
        pv.union_box(box);
        return true;
    }

    vfunc_paint_node(node, _paintContext) {
        const actor = this.get_actor();
        if (!actor)
            return;
        if (!this._pipeline) {
            if (this._paintActor)
                node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }
        const alloc = actor.get_allocation_box();
        const width = alloc.get_width();
        const height = alloc.get_height();
        if (width <= 0 || height <= 0) {
            if (this._paintActor)
                node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }
        const opacity = actor.get_paint_opacity() / 255;
        if (opacity > 0 && this._alpha > 0.005) {
            const m = this._halo;
            const bw = width + 2 * m;
            const bh = height + 2 * m;
            if (width !== this._lastW || height !== this._lastH || m !== this._lastHalo) {
                this._setScalar('u_size_x', bw);
                this._setScalar('u_size_y', bh);
                this._lastW = width;
                this._lastH = height;
                this._lastHalo = m;
            }
            if (opacity !== this._lastOpacity) {
                this._setScalar('u_opacity', opacity);
                this._lastOpacity = opacity;
            }

            const pipelineNode = new Clutter.PipelineNode(this._pipeline);
            node.add_child(pipelineNode);
            const box = new Clutter.ActorBox();
            box.set_origin(-m, -m);
            box.set_size(bw, bh);
            pipelineNode.add_texture_rectangle(box, 0, 0, 1, 1);
        }
        if (this._paintActor)
            node.add_child(new Clutter.ActorNode(actor, -1));
    }
});
