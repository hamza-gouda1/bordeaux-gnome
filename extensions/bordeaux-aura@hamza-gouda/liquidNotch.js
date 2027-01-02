// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
//
// Direct-stage GLSL liquid notches (#panelLeft, #panelCenter, #panelRight),
// metaball pours (Quick Settings, Calendar), and floating slabs (Dock, OSD,
// Alt-Tab, Notification Banners) for Bordeaux Atelier v3.

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    CARD_WAVE_COUNT,
    FramePacer,
    MARGIN_CLOSED_X,
    MARGIN_CLOSED_Y,
    MARGIN_OPEN,
    SLAB_MARGIN,
    SpringRect,
    WAVE_COUNT,
    Waves,
    approach,
    clamp,
    closeMergeFactor,
    computeBufferBounds,
    computeCloseStageRect,
    computePourOriginX,
    computePourSeed,
    computeRetractRect,
    foldTime,
    needsFastPacing,
    normalizeNotchRect,
    parseLiquidPalette,
    pourStream,
    pourTimingsForProfile,
    resolveCenterMenuAnchor,
    resolvePourPanelStacking,
    selectMonitorForRect,
    shouldSkipDrop,
    shouldYieldCenterNotch,
    springPhaseParams,
    unionRects,
} from './liquidLogic.js';
import {
    CARD_LIQUID_DECLARATIONS,
    CARD_LIQUID_FRAGMENT,
    LIQUID_DECLARATIONS,
    LIQUID_FRAGMENT,
} from './liquidShaders.js';

const OPEN_FPS = 60;
const CLOSED_FPS = 30;
const TIME_LIMIT = 900;
const DROP_SIZE = 54;

const WAVE_UNIFORM_NAMES = Array.from({length: WAVE_COUNT}, (_, i) =>
    [`u_w${i}x`, `u_w${i}y`, `u_w${i}z`, `u_w${i}w`]).flat();

const CARD_WAVE_UNIFORM_NAMES = Array.from({length: CARD_WAVE_COUNT}, (_, i) =>
    [`u_w${i}x`, `u_w${i}y`, `u_w${i}z`, `u_w${i}w`]).flat();

const UNIFORM_NAMES = [
    'u_size_x', 'u_size_y', 'u_reach', 'u_slab', 'u_clip_x', 'u_clip_y', 'u_scale', 'u_time',
    'u_motion', 'u_stream', 'u_stream_x', 'u_merge', 'u_gain',
    'u_opacity', 'u_intensity', 'u_is_light', 'u_has_body', 'u_body_only', 'u_has_waves',
    'u_notch_radius', 'u_body_radius',
    'u_clamp_l', 'u_clamp_r', 'u_clamp_t', 'u_clamp_b',
    'u_base_r', 'u_base_g', 'u_base_b',
    'u_deep_r', 'u_deep_g', 'u_deep_b',
    'u_vein_r', 'u_vein_g', 'u_vein_b',
    'u_key_r', 'u_key_g', 'u_key_b',
    'u_rim_r', 'u_rim_g', 'u_rim_b',
    'u_notch_x', 'u_notch_y', 'u_notch_w', 'u_notch_h',
    'u_body_x', 'u_body_y', 'u_body_w', 'u_body_h',
    ...WAVE_UNIFORM_NAMES,
];

const UNIFORM_INDEX = Object.create(null);
for (let i = 0; i < UNIFORM_NAMES.length; i++)
    UNIFORM_INDEX[UNIFORM_NAMES[i]] = i;

const CARD_UNIFORM_NAMES = [
    'u_size_x', 'u_size_y', 'u_radius', 'u_seed_x', 'u_seed_y',
    'u_time', 'u_hover', 'u_checked', 'u_kind', 'u_lighting',
    'u_opacity', 'u_intensity', 'u_is_light', 'u_has_waves',
    'u_base_r', 'u_base_g', 'u_base_b',
    'u_deep_r', 'u_deep_g', 'u_deep_b',
    'u_vein_r', 'u_vein_g', 'u_vein_b',
    'u_key_r', 'u_key_g', 'u_key_b',
    'u_rim_r', 'u_rim_g', 'u_rim_b',
    'u_acc_r', 'u_acc_g', 'u_acc_b',
    'u_acchi_r', 'u_acchi_g', 'u_acchi_b',
    ...CARD_WAVE_UNIFORM_NAMES,
];

const CARD_UNIFORM_INDEX = Object.create(null);
for (let i = 0; i < CARD_UNIFORM_NAMES.length; i++)
    CARD_UNIFORM_INDEX[CARD_UNIFORM_NAMES[i]] = i;

let _basePipeline = null;
let _dummyTex = null;
let _uniformLocs = null;
let _cardBasePipeline = null;
let _cardUniformLocs = null;

function _buildLiquidPipeline(decls, frag, uniformNames) {
    try {
        const ctx = (global.stage?.context?.get_backend?.() ?? Clutter.get_default_backend()).get_cogl_context();
        if (!_dummyTex) {
            _dummyTex = Cogl.Texture2D.new_from_data(ctx, 1, 1,
                Cogl.PixelFormat.RGBA_8888_PRE, 4, new Uint8Array([255, 255, 255, 255]));
        }
        const base = Cogl.Pipeline.new(ctx);
        base.set_layer_texture(0, _dummyTex);
        base.set_blend('RGBA = ADD(SRC_COLOR, DST_COLOR*(1-SRC_COLOR[A]))');
        const fs = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, decls, null);
        fs.set_replace(frag);
        base.add_snippet(fs);

        const locs = new Int32Array(uniformNames.length);
        for (let i = 0; i < uniformNames.length; i++)
            locs[i] = base.get_uniform_location(uniformNames[i]);
        return {base, locs};
    } catch (e) {
        console.warn(`[bordeaux-aura] Liquid shader pipeline unavailable: ${e.message}`);
        return null;
    }
}

function ensureLiquidPipeline() {
    if (_basePipeline)
        return true;
    const built = _buildLiquidPipeline(LIQUID_DECLARATIONS, LIQUID_FRAGMENT, UNIFORM_NAMES);
    if (!built)
        return false;
    _basePipeline = built.base;
    _uniformLocs = built.locs;
    return true;
}

function ensureCardLiquidPipeline() {
    if (_cardBasePipeline)
        return true;
    const built = _buildLiquidPipeline(CARD_LIQUID_DECLARATIONS, CARD_LIQUID_FRAGMENT, CARD_UNIFORM_NAMES);
    if (!built)
        return false;
    _cardBasePipeline = built.base;
    _cardUniformLocs = built.locs;
    return true;
}

function copyLiquidPipeline(card = false) {
    try {
        if (card)
            return ensureCardLiquidPipeline() ? _cardBasePipeline.copy() : null;
        return ensureLiquidPipeline() ? _basePipeline.copy() : null;
    } catch (e) {
        console.warn(`[bordeaux-aura] Liquid pipeline copy unavailable: ${e.message}`);
        return null;
    }
}

export function releaseLiquidPipelines() {
    _basePipeline = null;
    _dummyTex = null;
    _uniformLocs = null;
    _cardBasePipeline = null;
    _cardUniformLocs = null;
}

function safeDisconnect(obj, id) {
    if (!obj || !id)
        return;
    try {
        obj.disconnect(id);
    } catch {
        // Object already destroyed.
    }
}

function primaryMonitorBounds() {
    const m = Main.layoutManager?.primaryMonitor;
    if (!m)
        return null;
    return {x: m.x, y: m.y, width: m.width, height: m.height};
}

function measureStageRect(actor) {
    if (!actor || !actor.mapped)
        return null;
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(width > 1) || !(height > 1))
        return null;
    return {x, y, width, height};
}

function paletteEqual(a, b) {
    if (a.isLight !== b.isLight)
        return false;
    for (const role of ['base', 'deep', 'vein', 'key', 'rim']) {
        for (let j = 0; j < 3; j++) {
            if (Math.abs(a[role][j] - b[role][j]) > 2e-3)
                return false;
        }
    }
    return true;
}

function setPaletteUniforms(fx, pal) {
    fx.setScalar('u_is_light', pal.isLight ? 1 : 0);
    fx.setScalar('u_base_r', pal.base[0]);
    fx.setScalar('u_base_g', pal.base[1]);
    fx.setScalar('u_base_b', pal.base[2]);
    fx.setScalar('u_deep_r', pal.deep[0]);
    fx.setScalar('u_deep_g', pal.deep[1]);
    fx.setScalar('u_deep_b', pal.deep[2]);
    fx.setScalar('u_vein_r', pal.vein[0]);
    fx.setScalar('u_vein_g', pal.vein[1]);
    fx.setScalar('u_vein_b', pal.vein[2]);
    fx.setScalar('u_key_r', pal.key[0]);
    fx.setScalar('u_key_g', pal.key[1]);
    fx.setScalar('u_key_b', pal.key[2]);
    fx.setScalar('u_rim_r', pal.rim[0]);
    fx.setScalar('u_rim_g', pal.rim[1]);
    fx.setScalar('u_rim_b', pal.rim[2]);
}

function setCardPaletteUniforms(fx, pal) {
    setPaletteUniforms(fx, pal);
    fx.setScalar('u_acc_r', pal.accent[0]);
    fx.setScalar('u_acc_g', pal.accent[1]);
    fx.setScalar('u_acc_b', pal.accent[2]);
    fx.setScalar('u_acchi_r', pal.accentHi[0]);
    fx.setScalar('u_acchi_g', pal.accentHi[1]);
    fx.setScalar('u_acchi_b', pal.accentHi[2]);
}

const LiquidEffect = GObject.registerClass(
class BordeauxLiquidEffect extends Clutter.Effect {
    _init() {
        super._init();
        this._pipeline = copyLiquidPipeline();
        this._locs = this._pipeline ? _uniformLocs : null;
        this._values = new Float32Array(UNIFORM_NAMES.length);
        this._pushed = new Float32Array(UNIFORM_NAMES.length).fill(NaN);
        this._paintBox = new Clutter.ActorBox();
        this._originX = 0;
        this._originY = 0;
        this._bodyX = 0;
        this._bodyY = 0;
        this._streamX = NaN;
        this._trackBody = false;
        this._waveData = null;
        this._maxShift = MARGIN_OPEN;
        this._stageCompensated = false;
    }

    setScalar(name, value) {
        const idx = UNIFORM_INDEX[name];
        if (idx === undefined || !this._values || !Number.isFinite(value))
            return;
        this._values[idx] = value;
        const f32 = this._values[idx];
        if (!this._pipeline || !this._locs || this._pushed[idx] === f32)
            return;
        const loc = this._locs[idx];
        if (loc >= 0) {
            this._pipeline.set_uniform_1f(loc, f32);
            this._pushed[idx] = f32;
        }
    }

    setStageFrame(originX, originY, bodyX, bodyY, streamX, trackBody, waveData, maxShift = MARGIN_OPEN) {
        this._originX = originX;
        this._originY = originY;
        this._bodyX = bodyX;
        this._bodyY = bodyY;
        this._streamX = streamX;
        this._trackBody = trackBody;
        this._waveData = waveData;
        this._maxShift = maxShift;
        this._stageCompensated = false;
    }

    release() {
        this._pipeline = null;
        this._locs = null;
        this._values = null;
        this._pushed = null;
        this._waveData = null;
        this._paintBox = null;
    }

    vfunc_paint_node(node, _paintContext) {
        const actor = this.get_actor();
        if (!actor || !this._pipeline || !this._values)
            return;
        const alloc = actor.get_allocation_box();
        const width = alloc.get_width();
        const height = alloc.get_height();
        if (width <= 0 || height <= 0)
            return;
        const opacity = actor.get_paint_opacity() / 255;
        if (opacity <= 0)
            return;
        this.setScalar('u_opacity', opacity);
        if (this._trackBody) {
            const [ax, ay] = actor.get_transformed_position();
            if (Number.isFinite(ax) && Number.isFinite(ay) &&
                Math.abs(this._originX - ax) < this._maxShift &&
                Math.abs(this._originY - ay) < this._maxShift) {
                const shifted = Math.abs(ax - this._originX) > 1e-3 ||
                    Math.abs(ay - this._originY) > 1e-3;
                if (shifted || this._stageCompensated) {
                    this._stageCompensated = shifted;
                    this.setScalar('u_body_x', this._bodyX - ax);
                    this.setScalar('u_body_y', this._bodyY - ay);
                    if (Number.isFinite(this._streamX))
                        this.setScalar('u_stream_x', this._streamX - ax);
                    const waves = this._waveData;
                    if (waves) {
                        for (let i = 0; i < WAVE_COUNT; i++) {
                            const at = i * 4;
                            if (waves[at + 3] > 0) {
                                this.setScalar(WAVE_UNIFORM_NAMES[at], waves[at] - ax);
                                this.setScalar(WAVE_UNIFORM_NAMES[at + 1], waves[at + 1] - ay);
                            }
                        }
                    }
                }
            }
        }
        const pipelineNode = new Clutter.PipelineNode(this._pipeline);
        node.add_child(pipelineNode);
        const box = this._paintBox;
        box.set_origin(0, 0);
        box.set_size(width, height);
        pipelineNode.add_texture_rectangle(box, 0, 0, 1, 1);
    }
});

/**
 * Standalone direct-stage liquid effect attached directly to a floating Shell
 * actor (Dock background, OSD box, Alt-Tab switcher, Notification Banner, or
 * fallback popup box). Draws the liquid background underneath the actor's own
 * content via `PipelineNode` + `ActorNode(actor, -1)` with zero FBO overhead.
 */
const SlabLiquidEffect = GObject.registerClass(
class BordeauxSlabLiquidEffect extends Clutter.Effect {
    _init({palette, intensity = 0.70, radius = 22, margin = SLAB_MARGIN, dock = false} = {}) {
        super._init();
        this._pipeline = copyLiquidPipeline();
        this._locs = this._pipeline ? _uniformLocs : null;
        this._values = new Float32Array(UNIFORM_NAMES.length);
        this._pushed = new Float32Array(UNIFORM_NAMES.length).fill(NaN);
        this._paintBox = new Clutter.ActorBox();
        this._pvBox = new Clutter.ActorBox();
        this._palette = parseLiquidPalette(palette);
        this._intensity = intensity;
        this._radius = radius;
        this._margin = margin;
        this._dock = dock;
        this._waves = new Waves();
        this._pacer = new FramePacer(OPEN_FPS);
        this._timeline = null;
        this._frameId = 0;
        this._time = 3;
        this._gain = 0.25;
        this._gainGoal = 0.25;
        this._dead = false;
        this._dirty = true;
        this._lastW = -1;
        this._lastH = -1;
        this._lastOpacity = -1;
        this._cachedRadius = -1;
    }

    setScalar(name, value) {
        const idx = UNIFORM_INDEX[name];
        if (idx === undefined || !this._values || !Number.isFinite(value))
            return;
        this._values[idx] = value;
        const f32 = this._values[idx];
        if (!this._pipeline || !this._locs || this._pushed[idx] === f32)
            return;
        const loc = this._locs[idx];
        if (loc >= 0) {
            this._pipeline.set_uniform_1f(loc, f32);
            this._pushed[idx] = f32;
        }
    }

    setPalette(pal) {
        this._palette = parseLiquidPalette(pal);
        this._dirty = true;
        this.queue_repaint();
    }

    setIntensity(v) {
        this._intensity = clamp(v, 0, 1);
        this._dirty = true;
        this.queue_repaint();
    }

    setRadius(r) {
        this._radius = Math.max(0, r);
        this._cachedRadius = -1;
        this._dirty = true;
        this.queue_repaint();
    }

    ripple(stageX, stageY, power = 0.65) {
        const actor = this.get_actor();
        if (!actor || !actor.mapped || !St.Settings.get().enable_animations || this._dead)
            return;
        const [ax, ay] = actor.get_transformed_position();
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const m = Math.round(this._margin * sf);
        this._waves.add(stageX - ax + m, stageY - ay + m, power);
        this._gainGoal = 0.7;
        this._dirty = true;
        this._wake();
    }

    pulse(power = 0.55) {
        const actor = this.get_actor();
        if (!actor || !actor.mapped)
            return;
        const [ax, ay] = actor.get_transformed_position();
        const [aw, ah] = actor.get_transformed_size();
        this.ripple(ax + aw * 0.5, ay + ah * 0.5, power);
    }

    _ensureTimeline() {
        const actor = this.get_actor();
        if (this._timeline || !actor || this._dead)
            return;
        this._timeline = new Clutter.Timeline({
            actor,
            duration: 1000,
            repeat_count: -1,
        });
        this._frameId = this._timeline.connect('new-frame', () => this._onFrame());
    }

    _wake() {
        if (this._dead)
            return;
        const actor = this.get_actor();
        if (!actor?.mapped || !St.Settings.get().enable_animations) {
            this._timeline?.stop();
            return;
        }
        this._ensureTimeline();
        if (this._timeline && !this._timeline.is_playing()) {
            this._pacer.reset();
            this._timeline.start();
        }
        this.queue_repaint();
    }

    _onFrame() {
        const actor = this.get_actor();
        if (this._dead || !actor?.mapped) {
            this._waves.clear();
            this._gainGoal = 0.25;
            this._gain = 0.25;
            this._dirty = true;
            this._timeline?.stop();
            return;
        }
        if (!St.Settings.get().enable_animations) {
            this._waves.clear();
            this._gainGoal = 0.25;
            this._gain = 0.25;
            this._dirty = true;
            this.queue_repaint();
            this._timeline?.stop();
            return;
        }
        const dt = this._pacer.tick(GLib.get_monotonic_time());
        if (dt === 0)
            return;
        this._waves.step(dt);
        if (!this._waves.active)
            this._gainGoal = 0.25;
        this._gain += (this._gainGoal - this._gain) * approach(5, dt);
        if (Math.abs(this._gain - this._gainGoal) < 2e-3)
            this._gain = this._gainGoal;
        this._time += dt * 0.4;
        this._dirty = true;
        this.queue_repaint();
        if (!this._waves.active && this._gain === this._gainGoal)
            this._timeline?.stop();
    }

    release() {
        this._dead = true;
        if (this._timeline) {
            this._timeline.stop();
            safeDisconnect(this._timeline, this._frameId);
            this._timeline.actor = null;
            this._timeline = null;
        }
        this._frameId = 0;
        this._pipeline = null;
        this._locs = null;
        this._values = null;
        this._pushed = null;
        this._paintBox = null;
        this._pvBox = null;
    }

    vfunc_modify_paint_volume(pv) {
        if (!this._pipeline || this._dead || !this._pvBox)
            return true;
        const actor = this.get_actor();
        if (!actor || !actor.has_allocation?.())
            return false;
        const alloc = actor.allocation;
        const width = alloc.get_width();
        const height = alloc.get_height();
        if (width <= 0 || height <= 0)
            return true;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const m = Math.round(this._margin * sf);
        const box = this._pvBox;
        box.set_origin(-m, -m);
        box.set_size(width + 2 * m, height + 2 * m);
        pv.union_box(box);
        return true;
    }

    vfunc_paint_node(node, _paintContext) {
        const actor = this.get_actor();
        if (!actor)
            return;
        if (!this._pipeline || this._dead) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }
        const alloc = actor.get_allocation_box();
        const width = alloc.get_width();
        const height = alloc.get_height();
        if (width <= 0 || height <= 0) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }
        const opacity = actor.get_paint_opacity() / 255;
        if (opacity <= 0) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }

        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const m = Math.round(this._margin * sf);

        const wavesActive = this._waves.active;
        const geomDirty = this._dirty || width !== this._lastW || height !== this._lastH || wavesActive;
        if (geomDirty) {
            const bw = width + 2 * m;
            const bh = height + 2 * m;
            if (width !== this._lastW || height !== this._lastH || this._cachedRadius < 0) {
                const themeRadius = actor.get_theme_node?.()?.get_border_radius?.(St.Corner.TOPLEFT);
                this._cachedRadius = Number.isFinite(themeRadius) && themeRadius > 0
                    ? themeRadius : this._radius * sf;
            }
            const radius = this._cachedRadius;

            this.setScalar('u_size_x', bw);
            this.setScalar('u_size_y', bh);
            this.setScalar('u_reach', Math.max(4, m - 2 * sf));
            this.setScalar('u_slab', 1);
            // The dock container clips its long axis right at the actor ends.
            this.setScalar('u_clip_x', this._dock && width > height ? m : 0);
            this.setScalar('u_clip_y', this._dock && height >= width ? m : 0);
            this.setScalar('u_scale', sf);
            this.setScalar('u_time', foldTime(this._time, TIME_LIMIT));
            this.setScalar('u_motion', 0);
            this.setScalar('u_stream', 0);
            this.setScalar('u_stream_x', 0);
            this.setScalar('u_merge', 0);
            this.setScalar('u_gain', this._gain);
            this.setScalar('u_intensity', this._intensity);
            this.setScalar('u_has_body', 0);
            this.setScalar('u_body_only', 0);
            this.setScalar('u_has_waves', wavesActive ? 1 : 0);
            this.setScalar('u_notch_radius', radius);
            this.setScalar('u_body_radius', radius);
            this.setScalar('u_clamp_l', 0);
            this.setScalar('u_clamp_r', 0);
            this.setScalar('u_clamp_t', 0);
            this.setScalar('u_clamp_b', 0);
            setPaletteUniforms(this, this._palette);
            this.setScalar('u_notch_x', m);
            this.setScalar('u_notch_y', m);
            this.setScalar('u_notch_w', width);
            this.setScalar('u_notch_h', height);
            this.setScalar('u_body_x', m);
            this.setScalar('u_body_y', m);
            this.setScalar('u_body_w', width);
            this.setScalar('u_body_h', height);

            if (wavesActive) {
                const waves = this._waves.data;
                for (let i = 0; i < WAVE_COUNT; i++) {
                    const at = i * 4;
                    this.setScalar(WAVE_UNIFORM_NAMES[at], waves[at]);
                    this.setScalar(WAVE_UNIFORM_NAMES[at + 1], waves[at + 1]);
                    this.setScalar(WAVE_UNIFORM_NAMES[at + 2], waves[at + 2]);
                    this.setScalar(WAVE_UNIFORM_NAMES[at + 3], waves[at + 3]);
                }
            }
            this._lastW = width;
            this._lastH = height;
            this._dirty = false;
        }
        if (geomDirty || opacity !== this._lastOpacity) {
            this.setScalar('u_opacity', opacity);
            this._lastOpacity = opacity;
        }

        const pipelineNode = new Clutter.PipelineNode(this._pipeline);
        node.add_child(pipelineNode);
        const box = this._paintBox;
        box.set_origin(-m, -m);
        box.set_size(width + 2 * m, height + 2 * m);
        pipelineNode.add_texture_rectangle(box, 0, 0, 1, 1);

        node.add_child(new Clutter.ActorNode(actor, -1));
    }
});

/**
 * Direct-stage optical liquid glass effect for inner Shell cards (Quick
 * Settings toggles, recessed system/slider troughs, submenus, notifications,
 * calendar event/clock/weather cards). Strictly 0 fps when settled.
 */
const CardLiquidEffect = GObject.registerClass(
class BordeauxCardLiquidEffect extends Clutter.Effect {
    _init({palette, intensity = 0.70, radius = 16, kind = 0, checked = false, lighting = 1} = {}) {
        super._init();
        this._pipeline = copyLiquidPipeline(true);
        this._locs = this._pipeline ? _cardUniformLocs : null;
        this._values = new Float32Array(CARD_UNIFORM_NAMES.length);
        this._pushed = new Float32Array(CARD_UNIFORM_NAMES.length).fill(NaN);
        this._paintBox = new Clutter.ActorBox();
        this._palette = parseLiquidPalette(palette);
        this._intensity = clamp(intensity, 0, 1);
        this._radius = Math.max(0, radius);
        this._kind = kind ? 1 : 0;
        this._lighting = lighting;
        this._hover = 0;
        this._hoverGoal = 0;
        this._checked = checked ? 1 : 0;
        this._checkedGoal = checked ? 1 : 0;
        this._waves = new Waves(CARD_WAVE_COUNT);
        this._pacer = new FramePacer(OPEN_FPS);
        this._timeline = null;
        this._frameId = 0;
        this._time = 2;
        this._dead = false;
        this._dirty = true;
        this._lastW = -1;
        this._lastH = -1;
        this._lastOpacity = -1;
        this._lastSeedX = Number.NaN;
        this._lastSeedY = Number.NaN;
        this._cachedRadius = -1;
    }

    setScalar(name, value) {
        const idx = CARD_UNIFORM_INDEX[name];
        if (idx === undefined || !this._values || !Number.isFinite(value))
            return;
        this._values[idx] = value;
        const f32 = this._values[idx];
        if (!this._pipeline || !this._locs || this._pushed[idx] === f32)
            return;
        const loc = this._locs[idx];
        if (loc >= 0) {
            this._pipeline.set_uniform_1f(loc, f32);
            this._pushed[idx] = f32;
        }
    }

    setPalette(pal) {
        this._palette = parseLiquidPalette(pal);
        this._dirty = true;
        this.queue_repaint();
    }

    setIntensity(v) {
        this._intensity = clamp(v, 0, 1);
        this._dirty = true;
        this.queue_repaint();
    }

    setHover(on) {
        const goal = on ? 1 : 0;
        if (Math.abs(this._hoverGoal - goal) < 1e-3)
            return;
        this._hoverGoal = goal;
        const actor = this.get_actor();
        if (!actor?.mapped || !St.Settings.get().enable_animations) {
            this._hover = goal;
            this._dirty = true;
            this.queue_repaint();
            return;
        }
        this._wake();
    }

    setChecked(on, instant = false) {
        const goal = on ? 1 : 0;
        if (Math.abs(this._checkedGoal - goal) < 1e-3 && !instant)
            return;
        this._checkedGoal = goal;
        const actor = this.get_actor();
        if (instant || !actor?.mapped || !St.Settings.get().enable_animations) {
            this._checked = goal;
            this._dirty = true;
            this.queue_repaint();
            return;
        }
        this._wake();
    }

    ripple(stageX, stageY, power = 0.72) {
        const actor = this.get_actor();
        if (!actor || !actor.mapped || !St.Settings.get().enable_animations || this._dead)
            return;
        const [ax, ay] = actor.get_transformed_position();
        if (!Number.isFinite(ax) || !Number.isFinite(ay))
            return;
        this._waves.add(stageX - ax, stageY - ay, power);
        this._dirty = true;
        this._wake();
    }

    _ensureTimeline() {
        const actor = this.get_actor();
        if (this._timeline || !actor || this._dead)
            return;
        this._timeline = new Clutter.Timeline({
            actor,
            duration: 1000,
            repeat_count: -1,
        });
        this._frameId = this._timeline.connect('new-frame', () => this._onFrame());
    }

    _isActive() {
        return Math.abs(this._hover - this._hoverGoal) > 1e-3 ||
            Math.abs(this._checked - this._checkedGoal) > 1e-3 ||
            this._waves.active;
    }

    _wake() {
        if (this._dead)
            return;
        const actor = this.get_actor();
        if (!actor?.mapped || !St.Settings.get().enable_animations) {
            this._timeline?.stop();
            return;
        }
        if (!this._isActive()) {
            this._timeline?.stop();
            this._dirty = true;
            this.queue_repaint();
            return;
        }
        this._ensureTimeline();
        if (this._timeline && !this._timeline.is_playing()) {
            this._pacer.reset();
            this._timeline.start();
        }
        this.queue_repaint();
    }

    _onFrame() {
        const actor = this.get_actor();
        if (this._dead || !actor?.mapped) {
            this._hover = this._hoverGoal;
            this._checked = this._checkedGoal;
            this._waves.clear();
            this._dirty = true;
            this._timeline?.stop();
            return;
        }
        if (!St.Settings.get().enable_animations) {
            this._hover = this._hoverGoal;
            this._checked = this._checkedGoal;
            this._waves.clear();
            this._dirty = true;
            this.queue_repaint();
            this._timeline?.stop();
            return;
        }
        const dt = this._pacer.tick(GLib.get_monotonic_time());
        if (dt === 0)
            return;

        this._hover += (this._hoverGoal - this._hover) * approach(14, dt);
        if (Math.abs(this._hover - this._hoverGoal) < 2e-3)
            this._hover = this._hoverGoal;

        this._checked += (this._checkedGoal - this._checked) * approach(11, dt);
        if (Math.abs(this._checked - this._checkedGoal) < 2e-3)
            this._checked = this._checkedGoal;

        this._waves.step(dt);
        if (this._waves.active)
            this._time += dt * 0.45;
        this._dirty = true;
        this.queue_repaint();
        if (!this._isActive())
            this._timeline?.stop();
    }

    release() {
        this._dead = true;
        if (this._timeline) {
            this._timeline.stop();
            safeDisconnect(this._timeline, this._frameId);
            this._timeline.actor = null;
            this._timeline = null;
        }
        this._frameId = 0;
        this._pipeline = null;
        this._locs = null;
        this._values = null;
        this._pushed = null;
        this._paintBox = null;
    }

    vfunc_paint_node(node, _paintContext) {
        const actor = this.get_actor();
        if (!actor)
            return;
        if (!this._pipeline || this._dead) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }
        const alloc = actor.get_allocation_box();
        const width = alloc.get_width();
        const height = alloc.get_height();
        if (width <= 0 || height <= 0) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }
        const opacity = actor.get_paint_opacity() / 255;
        if (opacity <= 0) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }

        if (Number.isNaN(this._lastSeedX) || width !== this._lastW || height !== this._lastH) {
            const [sx, sy] = actor.get_transformed_position();
            this._lastSeedX = Number.isFinite(sx) ? sx : alloc.x1;
            this._lastSeedY = Number.isFinite(sy) ? sy : alloc.y1;
        }
        const seedX = this._lastSeedX;
        const seedY = this._lastSeedY;
        const wavesActive = this._waves.active;
        const geomDirty = this._dirty || width !== this._lastW || height !== this._lastH || wavesActive;

        if (geomDirty) {
            const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
            if (width !== this._lastW || height !== this._lastH || this._cachedRadius < 0) {
                // Cards use the caller's radius, not the theme node's: split
                // toggles inherit a pill radius from the base theme while
                // plain toggles carry the tile radius, so reading the theme
                // drew two different shapes side by side in one grid.
                this._cachedRadius = Math.min(this._radius * sf, height / 2);
            }
            this.setScalar('u_size_x', width);
            this.setScalar('u_size_y', height);
            this.setScalar('u_radius', this._cachedRadius);
            this.setScalar('u_seed_x', seedX);
            this.setScalar('u_seed_y', seedY);
            this.setScalar('u_time', foldTime(this._time, TIME_LIMIT));
            this.setScalar('u_hover', this._hover);
            this.setScalar('u_checked', this._checked);
            this.setScalar('u_kind', this._kind);
            this.setScalar('u_lighting', this._checked > 0 || this._checkedGoal ? 1 : this._lighting);
            this.setScalar('u_intensity', this._intensity);
            this.setScalar('u_has_waves', wavesActive ? 1 : 0);
            setCardPaletteUniforms(this, this._palette);

            if (wavesActive) {
                const waves = this._waves.data;
                for (let i = 0; i < CARD_WAVE_COUNT; i++) {
                    const at = i * 4;
                    this.setScalar(CARD_WAVE_UNIFORM_NAMES[at], waves[at]);
                    this.setScalar(CARD_WAVE_UNIFORM_NAMES[at + 1], waves[at + 1]);
                    this.setScalar(CARD_WAVE_UNIFORM_NAMES[at + 2], waves[at + 2]);
                    this.setScalar(CARD_WAVE_UNIFORM_NAMES[at + 3], waves[at + 3]);
                }
            }
            this._lastW = width;
            this._lastH = height;
            this._dirty = false;
        }
        if (geomDirty || opacity !== this._lastOpacity) {
            this.setScalar('u_opacity', opacity);
            this._lastOpacity = opacity;
        }

        const pipelineNode = new Clutter.PipelineNode(this._pipeline);
        node.add_child(pipelineNode);
        const box = this._paintBox;
        box.set_origin(0, 0);
        box.set_size(width, height);
        pipelineNode.add_texture_rectangle(box, 0, 0, 1, 1);

        node.add_child(new Clutter.ActorNode(actor, -1));
    }
});

/**
 * Animated top-bar liquid notch + metaball pour body attached to a 0x0 fixed
 * holder inside `#panelLeft`, `#panelCenter`, or `#panelRight`.
 * Strict 0 fps when settled (unless `ambient` is explicitly enabled).
 */
class NotchLiquidSurface {
    constructor({parent, effect, align = 'center', palette, profile = 'liquid',
        ambient = false, intensity = 0.70, pourEnabled = true, ripplesEnabled = true, onStateChange = null} = {}) {
        this._parent = parent;
        this._align = align;
        this._profile = profile;
        this._ambient = Boolean(ambient);
        this._intensity = clamp(intensity, 0, 1);
        this._pourEnabled = Boolean(pourEnabled);
        this._ripplesEnabled = Boolean(ripplesEnabled);
        this._onStateChange = onStateChange;
        this._palette = parseLiquidPalette(palette);
        this._paletteGoal = parseLiquidPalette(palette);

        this._notch = {x: 0, y: 0, width: 1, height: 1};
        this._card = null;
        this._reachRect = null;
        this._source = null;
        this._retractSource = null;
        this._bodyOnly = false;
        this._bounds = {x: 0, y: 0, width: 1, height: 1, reach: 20, clampLeft: 0, clampRight: 0, clampTop: 0, clampBottom: 0};
        this._origin = {x: 0, y: 0};
        this._body = new SpringRect();
        this._waves = new Waves();
        this._pacer = new FramePacer(CLOSED_FPS);
        this._paceState = {
            isOpen: false,
            pouring: false,
            bodySettled: true,
            wavesActive: false,
            highlightActive: false,
        };
        this._time = 4;
        this._since = 10;
        this._motion = 0;
        this._stream = 0;
        this._streamX = 0;
        this._merge = 0;
        this._snapRippled = true;
        this._skipDrop = false;
        this._tucked = false;
        this._closeTargetW = 20;
        this._gain = 0.18;
        this._highlight = 0;
        this._highlightGoal = 0;
        this._timerId = 0;
        this._actorGone = false;
        this._destroyed = false;

        this.actor = new St.Widget({
            name: `bordeaux-liquid-notch-${align}`,
            reactive: false,
            can_focus: false,
        });
        this._effect = effect;
        this.actor.add_effect(this._effect);
        parent.add_child(this.actor);

        this._timeline = new Clutter.Timeline({
            actor: this.actor,
            duration: 1000,
            repeat_count: -1,
        });
        this._frameId = this._timeline.connect('new-frame', () => this._onFrame());
        this._mappedId = this.actor.connect('notify::mapped', () => this._wake());
        this._destroyId = this.actor.connect('destroy', () => {
            this._actorGone = true;
            this._rest();
        });
        St.Settings.get().connectObject('notify::enable-animations', () => this._wake(), this);
        this._resetBody();
        this._resize();
        this._draw();
    }

    get _gone() {
        return this._destroyed || this._actorGone;
    }

    get isOpen() {
        return this._card !== null;
    }

    get hasPourBody() {
        const tm = this._timings();
        return this._card !== null || this._since < tm.pourSeconds || !this._body.settled;
    }

    get isActivePour() {
        return this.hasPourBody || this._waves.active;
    }

    setOrigin(x, y) {
        if (this._origin.x === x && this._origin.y === y)
            return;
        this._origin.x = x;
        this._origin.y = y;
        this._applyActorPlacement();
        this._draw();
    }

    refreshMetrics() {
        if (this._gone)
            return;
        this._resize();
        this._draw();
    }

    setNotch(rect) {
        if (this._gone || !rect)
            return;
        const n = this._notch;
        if (Math.abs(rect.x - n.x) < 0.5 && Math.abs(rect.y - n.y) < 0.5 &&
            Math.abs(rect.width - n.width) < 0.5 && Math.abs(rect.height - n.height) < 0.5)
            return;
        this._notch = {...rect};
        if (!this.isOpen && this._since >= this._timings().pourSeconds && this._body.settled)
            this._resetBody();
        this._resize();
        this._draw();
        if (!this._isStill())
            this._wake();
    }

    open(rect, sourceRect = null) {
        if (this._gone || !rect)
            return;
        const opening = !this.isOpen;
        if (!opening && this._card &&
            Math.abs(rect.x - this._card.x) < 0.5 &&
            Math.abs(rect.y - this._card.y) < 0.5 &&
            Math.abs(rect.width - this._card.width) < 0.5 &&
            Math.abs(rect.height - this._card.height) < 0.5)
            return;
        this._card = {...rect};
        this._source = sourceRect ? {...sourceRect} : null;
        this._retractSource = sourceRect ? {...sourceRect} : null;
        this._merge = 0;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        this._streamX = computePourOriginX(this._notch, this._card, {
            align: this._align,
            source: this._source,
            scale: sf,
        });
        if (opening) {
            const tm = this._timings();
            const dropSize = Math.round(DROP_SIZE * sf);
            const skipDrop = shouldSkipDrop(this._body.pos[2], this._body.pos[3], dropSize);
            this._skipDrop = skipDrop;
            this._tucked = false;
            if (!skipDrop)
                this._resetBody();
            this._since = skipDrop ? tm.snapSeconds : 0;
            this._stream = 0;
            this._snapRippled = skipDrop;
            this._pacer.setRate(OPEN_FPS);
            this._pacer.reset();
        } else {
            this._motion = Math.max(this._motion, 0.30);
        }
        this._aim();
        if (!this._pourEnabled || !this._animated)
            this._jump();
        else {
            this._resize();
            this._wake();
            this._draw();
        }
        if (opening)
            this._onStateChange?.();
    }

    close() {
        if (this._gone || !this.isOpen)
            return;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const seedSize = Math.max(8, Math.min(20 * sf, this._notch.height - 4 * sf, this._notch.width));
        this._card = null;
        this._source = null;
        this._since = 0;
        this._stream = 0;
        this._snapRippled = true;
        this._skipDrop = false;
        this._tucked = false;
        this._closeTargetW = clamp(this._body.pos[2], seedSize, Math.max(seedSize, this._notch.width - 4 * sf));
        this._aim();
        if (!this._pourEnabled || !this._animated) {
            this._jump();
            this._onStateChange?.();
            return;
        }
        this._resize();
        this._wake();
        this._draw();
        this._onStateChange?.();
    }

    /**
     * Retract to the resting notch within the current frame, skipping the
     * pour-back animation. Used before the screen is captured, so a menu that
     * has just closed does not leave an empty slab in the picture.
     */
    snapShut() {
        if (this._gone)
            return;
        this._card = null;
        this._source = null;
        this._retractSource = null;
        this._stream = 0;
        this._merge = 0;
        this._snapRippled = true;
        this._skipDrop = false;
        this._tucked = false;
        this._highlight = this._highlightGoal;
        this._gain = clamp(0.18 + this._highlight * 0.45, 0, 1);
        this._snapPalette();
        this._jump();
        this._rest();
        this._onStateChange?.();
    }

    ripple(stageX, stageY, power = 0.65) {
        if (this._gone || !this._animated)
            return;
        this._waves.add(stageX, stageY, power);
        this._wake();
        this._onStateChange?.();
    }

    setPalette(palette, instant = false) {
        if (this._gone)
            return;
        this._paletteGoal = parseLiquidPalette(palette);
        if (instant || !this._animated) {
            this._snapPalette();
            this._draw();
            return;
        }
        this._wake();
    }

    setProfile(profile) {
        this._profile = profile || 'liquid';
    }

    setPourEnabled(enabled) {
        this._pourEnabled = Boolean(enabled);
    }

    setRipplesEnabled(enabled) {
        this._ripplesEnabled = Boolean(enabled);
    }

    setBodyOnly(on) {
        const next = Boolean(on);
        if (this._bodyOnly === next)
            return;
        this._bodyOnly = next;
        this._draw();
        if (this._bodyOnly && !this.isActivePour)
            this._rest();
    }

    setAmbient(ambient) {
        const next = Boolean(ambient);
        if (this._ambient === next)
            return;
        this._ambient = next;
        this._wake();
    }

    setIntensity(v) {
        const next = clamp(v, 0, 1);
        if (Math.abs(this._intensity - next) < 1e-3)
            return;
        this._intensity = next;
        this._draw();
    }

    setHighlight(amount) {
        const goal = clamp(amount, 0, 1);
        if (Math.abs(this._highlightGoal - goal) < 1e-3)
            return;
        this._highlightGoal = goal;
        if (!this._animated) {
            this._highlight = goal;
            this._draw();
            return;
        }
        this._wake();
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        St.Settings.get().disconnectObject(this);
        this._rest();
        if (this._timeline) {
            safeDisconnect(this._timeline, this._frameId);
            this._timeline.actor = null;
            this._timeline = null;
        }
        this._frameId = 0;
        if (!this._actorGone && this.actor) {
            safeDisconnect(this.actor, this._mappedId);
            safeDisconnect(this.actor, this._destroyId);
        }
        this._mappedId = 0;
        this._destroyId = 0;
        if (this._effect) {
            if (!this._actorGone && this._effect.get_actor?.() === this.actor)
                this.actor?.remove_effect(this._effect);
            this._effect.release();
            this._effect = null;
        }
        if (!this._actorGone)
            this.actor?.destroy();
        this._actorGone = true;
        this.actor = null;
        this._parent = null;
    }

    get _animated() {
        return St.Settings.get().enable_animations;
    }

    _timings() {
        return pourTimingsForProfile(this._profile);
    }

    _resetBody() {
        this._tucked = false;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const r = computeRetractRect(this._notch, {source: this._retractSource, scale: sf});
        this._body.aim(r.x, r.y, r.width, r.height);
        this._body.snap();
    }

    _aim() {
        const tm = this._timings();
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        if (this._card && this._since < tm.dropSeconds) {
            const seed = computePourSeed(this._notch, this._card, {
                align: this._align,
                source: this._source,
                dropSize: Math.round(DROP_SIZE * sf),
                dropGap: Math.round(12 * sf),
                scale: sf,
            });
            this._body.aim(seed.x, seed.y, seed.width, seed.height);
        } else if (this._card) {
            this._body.aim(this._card.x, this._card.y, this._card.width, this._card.height);
        } else {
            const n = this._notch;
            if (!this._tucked && this._body.pos[1] + this._body.pos[3] <= n.y + n.height + 2 * sf)
                this._tucked = true;
            if (this._tucked) {
                const r = computeRetractRect(n, {source: this._retractSource, scale: sf});
                this._body.aim(r.x, r.y, r.width, r.height);
            } else {
                const st = computeCloseStageRect(n, this._closeTargetW, {
                    source: this._retractSource,
                    scale: sf,
                });
                this._body.aim(st.x, st.y, st.width, st.height);
            }
        }
    }

    _jump() {
        const tm = this._timings();
        this._since = tm.pourSeconds;
        this._motion = 0;
        this._stream = 0;
        this._merge = 0;
        this._snapRippled = true;
        this._skipDrop = false;
        this._tucked = !this._card;
        this._waves.clear();
        this._aim();
        this._body.snap();
        this._resize();
        this._draw();
    }

    _resize() {
        if (this._gone || !this.actor)
            return;
        const tm = this._timings();
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const open = this._card !== null || this._since < tm.pourSeconds || !this._body.settled;
        const margin = open
            ? Math.round(MARGIN_OPEN * sf)
            : {x: Math.round(MARGIN_CLOSED_X * sf), y: Math.round(MARGIN_CLOSED_Y * sf)};
        if (this._card)
            this._reachRect = {...this._card};
        else if (!open)
            this._reachRect = null;

        const mon = selectMonitorForRect(this._notch, Main.layoutManager?.monitors, primaryMonitorBounds());
        let boundsClamp = mon;
        if (!open && mon) {
            const panelH = Main.panel?.height || 56 * sf;
            const panelY = Main.panel?.get_transformed_position?.()[1];
            const py = Number.isFinite(panelY) ? panelY : mon.y;
            boundsClamp = {x: mon.x, y: py, width: mon.width, height: panelH};
        }

        let target = this._notch;
        if (open) {
            const bodyBox = {
                x: this._body.pos[0],
                y: this._body.pos[1],
                width: this._body.pos[2],
                height: this._body.pos[3],
            };
            target = unionRects(this._reachRect ?? this._notch, bodyBox);
        }

        this._bounds = computeBufferBounds(
            this._notch,
            target,
            margin,
            boundsClamp,
        );
        this._applyActorPlacement();
    }

    _applyActorPlacement() {
        if (this._gone || !this.actor)
            return;
        this.actor.set_position(
            this._bounds.x - this._origin.x,
            this._bounds.y - this._origin.y,
        );
        this.actor.set_size(this._bounds.width, this._bounds.height);
    }

    _wake(firingTimerId = 0) {
        if (this._gone || !this._timeline || !this.actor)
            return;
        if (!this.actor.mapped) {
            const wasActive = this.isActivePour;
            const wasPour = this.hasPourBody;
            this._rest(firingTimerId);
            if (!this._card && (wasPour || this._waves.active)) {
                this._jump();
                if ((wasActive && !this.isActivePour) || (wasPour && !this.hasPourBody))
                    this._onStateChange?.();
            }
            return;
        }
        if (!this._animated) {
            const wasActive = this.isActivePour;
            const wasPour = this.hasPourBody;
            this._rest(firingTimerId);
            this._snapPalette();
            this._highlight = this._highlightGoal;
            this._jump();
            if ((wasActive && !this.isActivePour) || (wasPour && !this.hasPourBody))
                this._onStateChange?.();
            return;
        }
        if (this._isStill()) {
            this._rest(firingTimerId);
            this._draw();
            return;
        }
        const tm = this._timings();
        const ps = this._paceState;
        ps.isOpen = this._card !== null;
        ps.pouring = this._since < tm.pourSeconds;
        ps.bodySettled = this._body.settled;
        ps.wavesActive = this._waves.active;
        ps.highlightActive = Math.abs(this._highlight - this._highlightGoal) > 1e-3;
        const fast = needsFastPacing(ps);
        this._pacer.setRate(fast ? OPEN_FPS : CLOSED_FPS);
        if (fast ? this._timeline.is_playing() : this._timerId)
            return;
        this._rest(firingTimerId);
        this._pacer.reset();
        if (fast) {
            this._timeline.start();
        } else {
            const timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 33, () => {
                if (this._timerId !== timerId)
                    return GLib.SOURCE_REMOVE;
                this._onFrame(timerId);
                return this._timerId === timerId ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
            });
            GLib.Source.set_name_by_id(timerId, `[bordeaux-aura] liquid-${this._align}`);
            this._timerId = timerId;
        }
    }

    _rest(firingTimerId = 0) {
        this._timeline?.stop();
        if (this._timerId && this._timerId !== firingTimerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;
    }

    _onFrame(firingTimerId = 0) {
        if (this._gone || !this.actor) {
            this._rest(firingTimerId);
            return;
        }
        if (!this._animated) {
            this._rest(firingTimerId);
            this._jump();
            this._onStateChange?.();
            return;
        }
        const dt = this._pacer.tick(GLib.get_monotonic_time());
        if (dt === 0)
            return;
        this._advance(dt);
        this._draw();
        if (this._isStill()) {
            this._rest(firingTimerId);
            if (!this._card) {
                this._resize();
                this._draw();
            }
            this._onStateChange?.();
        } else {
            this._wake(firingTimerId);
        }
    }

    _advance(dt) {
        const wasActivePour = this.isActivePour;
        const wasPourBody = this.hasPourBody;
        let notified = false;
        const tm = this._timings();
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        this._since += dt;
        this._aim();
        const pouring = this._since < tm.pourSeconds;
        const {stiffness, damping} = springPhaseParams(tm, {
            isOpen: this._card !== null,
            pouring,
            tucked: this._tucked,
        });
        const prevY = this._body.pos[1];
        this._body.step(dt, stiffness, damping);
        if (this._card && this._since >= tm.dropSeconds &&
            prevY >= this._card.y - 0.05 &&
            this._body.pos[1] < this._card.y) {
            this._body.pos[1] = this._card.y;
            if (this._body.vel[1] < 0)
                this._body.vel[1] = 0;
        }
        this._body.clampSize(8);

        this._merge = this._card || this._tucked || this._bodyOnly ? 0 : closeMergeFactor(
            this._notch.y + this._notch.height,
            this._body.pos[1],
            this._body.pos[3],
            Math.max(8, this._notch.height - 4 * sf),
            !this._body.settled,
            sf,
        );

        if (this._card) {
            this._streamX = computePourOriginX(this._notch, this._card, {
                align: this._align,
                source: this._source,
                scale: sf,
            });
        }
        const {stream, snapped} = pourStream(this._since, {
            dropSeconds: tm.dropSeconds,
            snapSeconds: tm.snapSeconds,
            opening: this._card !== null,
        });
        this._stream = stream;
        if (this._card && !this._snapRippled && snapped) {
            this._snapRippled = true;
            if (this._ripplesEnabled) {
                this._waves.add(
                    this._streamX,
                    this._bodyOnly ? this._card.y + 4 * sf : this._card.y,
                    this._bodyOnly ? 0.20 : 0.24,
                );
            }
        }

        const goalMotion = pouring
            ? clamp(this._body.speed / 1200, 0, 1)
            : clamp(this._body.speed / 5000, 0, 0.10);
        this._motion += (goalMotion - this._motion) * approach(goalMotion > this._motion ? 22 : 12, dt);
        if (this._motion < 1e-3 && goalMotion < 1e-3)
            this._motion = 0;

        this._highlight += (this._highlightGoal - this._highlight) * approach(8, dt);
        if (Math.abs(this._highlight - this._highlightGoal) < 2e-3)
            this._highlight = this._highlightGoal;

        const gainGoal = clamp(0.18 + (this._card ? 0.42 : 0) + this._highlight * 0.45 +
            (this._waves.active ? 0.25 : 0), 0, 1);
        this._gain += (gainGoal - this._gain) * approach(7, dt);
        if (Math.abs(this._gain - gainGoal) < 2e-3)
            this._gain = gainGoal;

        this._easePalette(dt);
        this._waves.step(dt);

        if (this._ambient || pouring || this._waves.active || this._motion > 0 ||
            this._stream > 0 || this._merge > 0)
            this._time += dt * (this._ambient ? 0.35 : 0.7 * Math.max(this._motion, this._waves.active ? 0.5 : 0));

        if (!this._card && !pouring && this._body.settled && this._reachRect !== null) {
            this._pacer.setRate(CLOSED_FPS);
            this._merge = 0;
            this._stream = 0;
            this._retractSource = null;
            this._resetBody();
            this._resize();
            notified = true;
            this._onStateChange?.();
        }
        if (!notified && ((wasActivePour && !this.isActivePour) || (wasPourBody && !this.hasPourBody)))
            this._onStateChange?.();
    }

    _easePalette(dt) {
        const share = approach(6, dt);
        this._palette.isLight = this._paletteGoal.isLight;
        for (const role of ['base', 'deep', 'vein', 'key', 'rim']) {
            for (let j = 0; j < 3; j++) {
                const gap = this._paletteGoal[role][j] - this._palette[role][j];
                this._palette[role][j] += Math.abs(gap) < 2e-3 ? gap : gap * share;
            }
        }
    }

    _snapPalette() {
        this._palette = parseLiquidPalette({...this._paletteGoal});
    }

    _isStill() {
        if (this._bodyOnly && !this.isActivePour)
            return true;
        if (this._ambient)
            return false;
        const tm = this._timings();
        if (this._since < tm.pourSeconds || this._motion > 0 || this._stream > 0 ||
            this._merge > 0 || !this._body.settled || this._waves.active)
            return false;
        if (Math.abs(this._highlight - this._highlightGoal) > 1e-3)
            return false;
        const gainGoal = clamp(0.18 + (this._card ? 0.42 : 0) + this._highlight * 0.45, 0, 1);
        if (Math.abs(this._gain - gainGoal) > 2e-3)
            return false;
        return paletteEqual(this._palette, this._paletteGoal);
    }

    _draw() {
        const fx = this._effect;
        if (this._gone || !fx)
            return;
        const b = this._bounds;
        const n = this._notch;
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const tm = this._timings();
        const hasBody = this._card !== null || this._since < tm.pourSeconds || !this._body.settled;
        const streamX = Number.isFinite(this._streamX) ? this._streamX : n.x + n.width * 0.5;
        const trackBody = hasBody && (this._since < tm.pourSeconds || !this._body.settled || this._waves.active);

        fx.setStageFrame(
            b.x, b.y,
            this._body.pos[0], this._body.pos[1],
            streamX,
            trackBody,
            this._waves.data,
            Math.round(MARGIN_OPEN * sf),
        );
        fx.setScalar('u_size_x', b.width);
        fx.setScalar('u_size_y', b.height);
        fx.setScalar('u_reach', b.reach);
        fx.setScalar('u_slab', 0);
        fx.setScalar('u_clip_x', 0);
        fx.setScalar('u_clip_y', 0);
        fx.setScalar('u_scale', sf);
        fx.setScalar('u_time', foldTime(this._time, TIME_LIMIT));
        fx.setScalar('u_motion', this._motion);
        fx.setScalar('u_stream', this._stream);
        fx.setScalar('u_stream_x', streamX - b.x);
        fx.setScalar('u_merge', this._merge);
        fx.setScalar('u_gain', this._gain);
        fx.setScalar('u_intensity', this._intensity);
        fx.setScalar('u_has_body', hasBody ? 1 : 0);
        fx.setScalar('u_body_only', this._bodyOnly ? 1 : 0);
        fx.setScalar('u_has_waves', this._waves.active ? 1 : 0);
        fx.setScalar('u_notch_radius', Math.min(20 * sf, n.height * 0.5));
        fx.setScalar('u_body_radius', 22 * sf);
        fx.setScalar('u_clamp_l', b.clampLeft);
        fx.setScalar('u_clamp_r', b.clampRight);
        fx.setScalar('u_clamp_t', b.clampTop);
        fx.setScalar('u_clamp_b', b.clampBottom);
        setPaletteUniforms(fx, this._palette);

        fx.setScalar('u_notch_x', n.x - b.x);
        fx.setScalar('u_notch_y', n.y - b.y);
        fx.setScalar('u_notch_w', n.width);
        fx.setScalar('u_notch_h', n.height);

        fx.setScalar('u_body_x', this._body.pos[0] - b.x);
        fx.setScalar('u_body_y', this._body.pos[1] - b.y);
        fx.setScalar('u_body_w', this._body.pos[2]);
        fx.setScalar('u_body_h', this._body.pos[3]);

        const waves = this._waves.data;
        for (let i = 0; i < WAVE_COUNT; i++) {
            const at = i * 4;
            fx.setScalar(WAVE_UNIFORM_NAMES[at], waves[at] - b.x);
            fx.setScalar(WAVE_UNIFORM_NAMES[at + 1], waves[at + 1] - b.y);
            fx.setScalar(WAVE_UNIFORM_NAMES[at + 2], waves[at + 2]);
            fx.setScalar(WAVE_UNIFORM_NAMES[at + 3], waves[at + 3]);
        }
        if (this.actor?.mapped)
            fx.queue_repaint();
    }
}

export class LiquidManager {
    constructor({getCfg, getPalette}) {
        this._getCfg = getCfg;
        this._getPalette = getPalette;
        this._enabled = false;
        this._notches = new Map();
        this._slabs = new Map();
        this._docks = new Set();
        this._laterId = 0;
        this._panelRedirectSaved = false;
        this._panelRedirectOrig = null;
        this._panelDirectActive = false;
        this._panelRedirectId = 0;
        this._panelRaised = false;
        this._panelSavedAbove = null;
        this._panelSavedBelow = null;
        this._stackingUiGroupId = 0;
        this._overviewShowId = 0;
        this._overviewHideId = 0;
        this._wsId = 0;
        this._uiGroupId = 0;
        this._bannerId = 0;
        this._monitorsId = 0;
        this._scaleId = 0;
        this._themeChangedId = 0;
        this._centerClassId = 0;
        this._hippocreneJoined = false;
        this._isLight = false;
        this._menuHosts = new Map();
        this._reanchoredMenus = new Map();
        this._indicatorRec = null;
        this._fallbackBoxes = new Set();
        this._fallbackMenus = new Set();
        this._switcherHooks = new Map();
        this._osdMap = new Map();
        this._cards = new Map();
        this._cardContainers = new Map();
        this._panelMenus = new Map();
        this._pendingMenus = new Set();
        this._mmOrigAdd = null;
        this._mmOrigRemove = null;
        this._mmWrapAdd = null;
        this._mmWrapRemove = null;
        this._shotWrapper = null;
        this._shotOrigOpen = null;
    }

    enable() {
        if (this._enabled)
            return;
        this._enabled = true;
        this._monitorsId = Main.layoutManager?.connect('monitors-changed', () => this._onMonitorsChanged()) ?? 0;
        const tc = St.ThemeContext.get_for_stage(global.stage);
        this._scaleId = tc?.connect('notify::scale-factor', () => this._onThemeChanged()) ?? 0;
        this._themeChangedId = tc?.connect('changed', () => this._onThemeChanged()) ?? 0;
        this._hookScreenshotUI();
        this.refresh();
    }

    _onMonitorsChanged() {
        if (!this._enabled)
            return;
        const liveOsds = new Set(Main.osdWindowManager?._osdWindows ?? []);
        for (const [osd, rec] of [...this._osdMap.entries()]) {
            if (!liveOsds.has(osd) || osd._hbox !== rec.actor) {
                this._osdMap.delete(osd);
                this._detachSlab(rec.actor);
            }
        }
        const cfg = this._getCfg?.() ?? {};
        if (cfg.enabled && cfg.liquidSurfaces) {
            const pal = this._getPalette?.() ?? 'Bordeaux';
            this._syncOsdSlabs(cfg, pal);
            this._syncDockSlabs(cfg, pal);
        }
        for (const rec of this._notches.values()) {
            rec.lastRect = null;
            rec.surface.refreshMetrics?.();
        }
        this._queueSync();
    }

    _onThemeChanged() {
        if (!this._enabled)
            return;
        for (const rec of this._notches.values()) {
            rec.lastRect = null;
            rec.surface.refreshMetrics?.();
        }
        for (const rec of this._slabs.values()) {
            rec.effect._cachedRadius = -1;
            rec.effect._dirty = true;
            rec.effect.queue_repaint();
        }
        for (const rec of this._cards.values()) {
            rec.effect._cachedRadius = -1;
            rec.effect._dirty = true;
            rec.effect.queue_repaint();
        }
        this._queueSync();
    }

    syncPanelChildren() {
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        const pal = this._getPalette?.() ?? 'Bordeaux';
        if (cfg.enabled && cfg.liquidSurfaces) {
            if (cfg.liquidNotches)
                this._hookPanelMenuManager();
            this._syncQuickSettingsCards(cfg, pal);
            this._syncDateMenuCards(cfg, pal);
            this._syncIndicatorSize();
            this._queueSync();
        }
    }

    _syncLightClass(actor, isLight) {
        if (!actor)
            return;
        if (isLight)
            actor.add_style_class_name?.('bordeaux-liquid-light');
        else
            actor.remove_style_class_name?.('bordeaux-liquid-light');
    }

    /*
     * The screenshot UI freezes the next frame when it opens. Its Quick
     * Settings button closes the menu instantly just before that, so the
     * pour-back animation would still show an empty slab in the capture.
     * Retract every notch whose menu is no longer open first. A menu that is
     * still open keeps its liquid, so open menus can still be captured.
     */
    _hookScreenshotUI() {
        const ui = Main.screenshotUI;
        if (!ui || this._shotWrapper || typeof ui.open !== 'function')
            return;
        const orig = ui.open;
        const manager = this;
        this._shotOrigOpen = orig;
        this._shotWrapper = function (...args) {
            if (!this.visible)
                manager._settleForCapture();
            return orig.apply(this, args);
        };
        ui.open = this._shotWrapper;
    }

    _unhookScreenshotUI() {
        const ui = Main.screenshotUI;
        if (ui && this._shotWrapper && ui.open === this._shotWrapper) {
            if (this._shotOrigOpen === Object.getPrototypeOf(ui).open)
                delete ui.open;
            else
                ui.open = this._shotOrigOpen;
        }
        this._shotWrapper = null;
        this._shotOrigOpen = null;
    }

    _settleForCapture() {
        for (const rec of this._notches.values()) {
            if (!rec.activeMenu?.isOpen)
                rec.surface.snapShut();
        }
    }

    refresh() {
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        const pal = this._getPalette?.() ?? 'Bordeaux';
        this._isLight = Boolean(parseLiquidPalette(pal).isLight);
        const wantSurfaces = Boolean(cfg.enabled && cfg.liquidSurfaces);
        const wantNotches = Boolean(wantSurfaces && cfg.liquidNotches);

        if (wantNotches)
            this._enableNotches(cfg, pal);
        else
            this._clearNotches();

        if (wantSurfaces)
            this._enableSlabs(cfg, pal);
        else
            this._clearSlabs();

        if (cfg.enabled)
            this._syncIndicatorSize();
        else
            this._restoreIndicatorSize();

        this._queueSync();
    }

    recolour(instant = false) {
        if (!this._enabled)
            return;
        const pal = this._getPalette?.() ?? 'Bordeaux';
        this._isLight = Boolean(parseLiquidPalette(pal).isLight);
        for (const rec of this._notches.values()) {
            rec.surface.setPalette(pal, instant);
            this._syncLightClass(rec.anchor, this._isLight);
        }
        for (const rec of this._slabs.values()) {
            rec.effect.setPalette(pal);
            this._syncLightClass(rec.actor, this._isLight);
        }
        for (const rec of this._cards.values()) {
            rec.effect.setPalette(pal);
            this._syncLightClass(rec.actor, this._isLight);
        }
    }

    syncDocks(dashes) {
        const next = new Set();
        for (const d of dashes ?? []) {
            if (d?._background)
                next.add(d._background);
        }
        for (const oldBg of this._docks) {
            if (!next.has(oldBg))
                this._detachSlab(oldBg);
        }
        this._docks = next;
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        if (cfg.enabled && cfg.liquidSurfaces)
            this._syncDockSlabs(cfg, this._getPalette?.() ?? 'Bordeaux');
        if (this._panelRaised || this._hasActivePour())
            this._queueSync();
    }

    pulseOsd(osd) {
        if (!this._enabled)
            return;
        const cfg = this._getCfg?.() ?? {};
        if (!cfg.enabled || !cfg.liquidSurfaces || !cfg.liquidRipples)
            return;
        const rec = this._osdMap.get(osd);
        rec?.effect?.pulse(0.55);
    }

    // ---- Top-bar liquid notches -----------------------------------------

    _enableNotches(cfg, pal) {
        this._checkHippocrene();
        this._ensurePanelRedirect();

        if (!this._centerClassId && Main.panel?._centerBox) {
            this._centerClassId = Main.panel._centerBox.connect('style-changed', () => {
                this._checkHippocrene();
                this._queueSync();
            });
        }

        this._ensureNotch('left', Main.panel?._leftBox, cfg, pal);
        this._ensureNotch('center', Main.panel?._centerBox, cfg, pal);
        this._ensureNotch('right', Main.panel?._rightBox, cfg, pal);

        this._hookPanelMenuManager();

        if (!this._overviewShowId && Main.overview) {
            this._overviewShowId = Main.overview.connect('showing', () => {
                const left = this._notches.get('left');
                left?.surface.setHighlight(1.0);
                if (left && this._getCfg?.()?.liquidRipples) {
                    const r = measureStageRect(left.anchor);
                    if (r)
                        left.surface.ripple(r.x + r.width * 0.5, r.y + r.height * 0.5, 0.5);
                }
            });
            this._overviewHideId = Main.overview.connect('hiding', () => {
                const left = this._notches.get('left');
                if (left && !left.activeMenu?.isOpen)
                    left.surface.setHighlight(0.0);
            });
        }
        if (!this._wsId && global.workspace_manager) {
            this._wsId = global.workspace_manager.connect('active-workspace-changed', () => {
                const left = this._notches.get('left');
                if (left && this._getCfg?.()?.liquidRipples) {
                    const r = measureStageRect(left.anchor);
                    if (r)
                        left.surface.ripple(r.x + r.width * 0.5, r.y + r.height * 0.5, 0.45);
                }
            });
        }

        if (!this._stackingUiGroupId && Main.uiGroup) {
            this._stackingUiGroupId = Main.uiGroup.connect('child-added', (_g, child) => {
                if (child !== Main.layoutManager?.panelBox &&
                    (this._panelRaised || this._hasActivePour()))
                    this._queueSync();
            });
        }

        const intensity = (cfg.liquidIntensity ?? 70) / 100;
        for (const rec of this._notches.values()) {
            rec.surface.setProfile(cfg.animationProfile);
            rec.surface.setAmbient(cfg.liquidAmbient);
            rec.surface.setPourEnabled(cfg.liquidPour);
            rec.surface.setRipplesEnabled(cfg.liquidRipples);
            rec.surface.setIntensity(intensity);
            rec.surface.setPalette(pal, false);
        }
        this._syncPanelRedirect();
        this._syncPanelStacking();
    }

    _positionHolder(align, anchor, holder) {
        if (!anchor || !holder || holder.get_parent?.() !== anchor)
            return;
        const wantIdx = align === 'center' &&
            anchor.get_first_child?.()?.has_style_class_name?.('hippocrene-holder') ? 1 : 0;
        const children = anchor.get_children?.() ?? [];
        if (children.indexOf(holder) !== wantIdx)
            anchor.set_child_at_index(holder, wantIdx);
    }

    _onSurfaceStateChange(align) {
        const rec = this._notches.get(align);
        if (rec && align === 'center' && this._hippocreneJoined &&
            !rec.activeMenu?.isOpen && !rec.surface.isActivePour)
            rec.holder.visible = false;
        this._syncPanelRedirect();
        this._syncPanelStacking();
    }

    _ensureNotch(align, anchor, cfg, pal) {
        if (!anchor)
            return;
        if (this._notches.has(align)) {
            const existing = this._notches.get(align);
            if (existing.anchor === anchor)
                return;
            this._removeNotch(align);
        }

        const effect = new LiquidEffect();
        if (!effect._pipeline)
            return;
        const holder = new St.Widget({
            name: `bordeaux-liquid-holder-${align}`,
            layout_manager: new Clutter.FixedLayout(),
            width: 0,
            height: 0,
            reactive: false,
            visible: !(align === 'center' && this._hippocreneJoined),
        });
        anchor.insert_child_at_index(holder, 0);
        this._positionHolder(align, anchor, holder);

        const surface = new NotchLiquidSurface({
            parent: holder,
            effect,
            align,
            palette: pal,
            profile: cfg.animationProfile,
            ambient: cfg.liquidAmbient,
            intensity: (cfg.liquidIntensity ?? 70) / 100,
            pourEnabled: cfg.liquidPour,
            ripplesEnabled: cfg.liquidRipples,
            onStateChange: () => this._onSurfaceStateChange(align),
        });
        if (align === 'center' && this._hippocreneJoined)
            surface.setBodyOnly(true);

        const rec = {
            align,
            anchor,
            holder,
            surface,
            ids: [],
            activeMenu: null,
            openRetries: 0,
            allocRetries: 0,
            closeLaterId: 0,
            lastRect: null,
        };

        rec.ids.push(anchor.connect('notify::allocation', () => {
            if (anchor.mapped && anchor.has_allocation()) {
                const prevRect = rec.lastRect;
                const measured = measureStageRect(anchor);
                if (measured) {
                    rec.lastRect = measured;
                    if (align === 'center' && this._hippocreneJoined &&
                        rec.activeMenu?.isOpen && this._isDateMenu(rec.activeMenu) &&
                        (!prevRect ||
                         Math.abs(measured.x - prevRect.x) > 0.5 ||
                         Math.abs(measured.width - prevRect.width) > 0.5)) {
                        rec.activeMenu._boxPointer?.queue_relayout?.();
                    }
                }
            }
            this._queueSync();
        }));
        rec.ids.push(anchor.connect('notify::visible', () => this._queueSync()));
        rec.ids.push(anchor.connect('child-added', () => {
            this._positionHolder(align, anchor, holder);
            this._queueSync();
        }));
        rec.ids.push(anchor.connect('captured-event', (_a, event) => {
            if (event.type() === Clutter.EventType.BUTTON_PRESS && this._getCfg?.()?.liquidRipples) {
                if (align === 'center' && this._hippocreneJoined)
                    return Clutter.EVENT_PROPAGATE;
                const [ex, ey] = event.get_coords();
                surface.ripple(ex, ey, 0.55);
            }
            return Clutter.EVENT_PROPAGATE;
        }));
        rec.ids.push(anchor.connect('destroy', () => this._removeNotch(align, true)));

        this._notches.set(align, rec);
    }

    _syncIndicatorSize() {
        const ind = Main.panel?.statusArea?.dateMenu?._indicator;
        if (!ind || typeof ind.set_icon_size !== 'function' || typeof ind.get_icon_size !== 'function')
            return;
        if (this._indicatorRec && this._indicatorRec.actor !== ind)
            this._restoreIndicatorSize();
        if (!this._indicatorRec) {
            const origSize = ind.get_icon_size();
            const rec = {actor: ind, origSize, dead: false, sizeId: 0, destroyId: 0};
            if (typeof ind.connect === 'function') {
                rec.sizeId = ind.connect('notify::icon-size', () => {
                    if (!this._enabled || rec.dead)
                        return;
                    const cur = ind.get_icon_size();
                    if (cur !== -1) {
                        rec.origSize = cur;
                        ind.set_icon_size(-1);
                    }
                });
                rec.destroyId = ind.connect('destroy', () => {
                    rec.dead = true;
                    rec.sizeId = 0;
                    rec.destroyId = 0;
                    if (this._indicatorRec === rec)
                        this._indicatorRec = null;
                });
            }
            this._indicatorRec = rec;
        }
        if (ind.get_icon_size() !== -1)
            ind.set_icon_size(-1);
    }

    _restoreIndicatorSize() {
        const rec = this._indicatorRec;
        if (!rec)
            return;
        this._indicatorRec = null;
        if (rec.dead || !rec.actor)
            return;
        safeDisconnect(rec.actor, rec.sizeId);
        safeDisconnect(rec.actor, rec.destroyId);
        rec.sizeId = 0;
        rec.destroyId = 0;
        try {
            if (typeof rec.actor.set_icon_size === 'function' && Number.isFinite(rec.origSize))
                rec.actor.set_icon_size(rec.origSize);
        } catch {
            // Indicator already disposed.
        }
    }

    _isDateMenu(menu) {
        return Boolean(menu && menu === Main.panel?.statusArea?.dateMenu?.menu);
    }

    _syncDateMenuAnchor(menu) {
        if (!this._isDateMenu(menu))
            return;
        const bp = menu._boxPointer;
        if (!bp || typeof bp.setPosition !== 'function')
            return;
        const saved = this._reanchoredMenus.get(menu) ?? null;
        const target = resolveCenterMenuAnchor({
            isDateMenu: true,
            hippocreneJoined: this._hippocreneJoined,
            sourceActor: saved?.origSourceActor ?? menu.sourceActor,
            centerBox: Main.panel?._centerBox ?? null,
            origArrowAlignment: saved?.origArrowAlignment ?? menu._arrowAlignment ?? bp._arrowAlignment ?? 0.5,
            origSourceAlignment: saved?.origSourceAlignment ?? bp._sourceAlignment ?? 0.5,
        });
        if (target.joined) {
            if (!saved) {
                const rec = {
                    bp,
                    origSourceActor: bp._sourceActor ?? menu.sourceActor ?? null,
                    origArrowAlignment: Number.isFinite(bp._arrowAlignment)
                        ? bp._arrowAlignment
                        : (Number.isFinite(menu._arrowAlignment) ? menu._arrowAlignment : 0.5),
                    origSourceAlignment: Number.isFinite(bp._sourceAlignment) ? bp._sourceAlignment : 0.5,
                    dead: false,
                    destroyId: 0,
                };
                if (typeof bp.connect === 'function') {
                    rec.destroyId = bp.connect('destroy', () => {
                        rec.dead = true;
                        rec.destroyId = 0;
                        if (this._reanchoredMenus.get(menu) === rec)
                            this._reanchoredMenus.delete(menu);
                    });
                }
                this._reanchoredMenus.set(menu, rec);
            }
            if (!bp.has_style_class_name?.('bordeaux-joined-center-menu'))
                bp.add_style_class_name?.('bordeaux-joined-center-menu');
            if (typeof bp.setSourceAlignment === 'function' &&
                bp._sourceAlignment !== target.sourceAlignment)
                bp.setSourceAlignment(target.sourceAlignment);
            if (bp._sourceActor !== target.anchor || bp._arrowAlignment !== target.arrowAlignment)
                bp.setPosition(target.anchor, target.arrowAlignment);
        } else if (saved) {
            this._restoreDateMenuAnchor(menu);
        }
    }

    _restoreDateMenuAnchor(menu) {
        const rec = this._reanchoredMenus.get(menu);
        if (!rec)
            return;
        this._reanchoredMenus.delete(menu);
        if (!rec.dead && rec.bp) {
            safeDisconnect(rec.bp, rec.destroyId);
            rec.destroyId = 0;
            try {
                rec.bp.remove_style_class_name?.('bordeaux-joined-center-menu');
                if (typeof rec.bp.setSourceAlignment === 'function' &&
                    Number.isFinite(rec.origSourceAlignment))
                    rec.bp.setSourceAlignment(rec.origSourceAlignment);
                if (rec.origSourceActor && typeof rec.bp.setPosition === 'function')
                    rec.bp.setPosition(rec.origSourceActor, rec.origArrowAlignment);
            } catch {
                // BoxPointer or source actor already disposed.
            }
        }
    }

    _isHippocreneMenu(menu) {
        return Boolean(
            menu?.actor?.has_style_class_name?.('hippocrene-menu') ||
            menu?.box?.has_style_class_name?.('hippocrene-menu-content') ||
            menu?.box?.has_style_class_name?.('hippocrene-card'));
    }

    _alignForMenu(menu) {
        if (!menu?.box || this._isHippocreneMenu(menu))
            return null;
        const left = Main.panel?._leftBox;
        const center = Main.panel?._centerBox;
        const right = Main.panel?._rightBox;
        for (let a = menu.sourceActor; a; a = a.get_parent?.()) {
            if (a === left)
                return 'left';
            if (a === center)
                return 'center';
            if (a === right)
                return 'right';
        }
        if (menu === Main.panel?.statusArea?.quickSettings?.menu)
            return 'right';
        if (menu === Main.panel?.statusArea?.dateMenu?.menu)
            return 'center';
        return null;
    }

    _hookPanelMenuManager() {
        const mm = Main.panel?.menuManager;
        if (mm && !this._mmOrigAdd) {
            const mgr = this;
            this._mmOrigAdd = mm.addMenu;
            this._mmOrigRemove = mm.removeMenu;
            this._mmWrapAdd = function (menu, position) {
                mgr._mmOrigAdd.call(this, menu, position);
                if (mgr._enabled && menu) {
                    if (!mgr._registerPanelMenu(menu) && !mgr._isHippocreneMenu(menu)) {
                        mgr._pendingMenus.add(menu);
                        mgr._queueSync();
                    }
                }
            };
            this._mmWrapRemove = function (menu) {
                mgr._pendingMenus.delete(menu);
                mgr._unregisterPanelMenu(menu);
                return mgr._mmOrigRemove.call(this, menu);
            };
            mm.addMenu = this._mmWrapAdd;
            mm.removeMenu = this._mmWrapRemove;
        }

        const qs = Main.panel?.statusArea?.quickSettings;
        const dm = Main.panel?.statusArea?.dateMenu;
        const known = [...(mm?._menus ?? []), qs?.menu, dm?.menu];
        for (const menu of known) {
            if (menu)
                this._registerPanelMenu(menu);
        }
    }

    _unhookPanelMenuManager() {
        const mm = Main.panel?.menuManager;
        if (mm && this._mmOrigAdd) {
            if (mm.addMenu === this._mmWrapAdd)
                mm.addMenu = this._mmOrigAdd;
            if (mm.removeMenu === this._mmWrapRemove)
                mm.removeMenu = this._mmOrigRemove;
        }
        this._mmOrigAdd = null;
        this._mmOrigRemove = null;
        this._mmWrapAdd = null;
        this._mmWrapRemove = null;
        this._pendingMenus.clear();
        for (const menu of [...this._panelMenus.keys()])
            this._unregisterPanelMenu(menu);
    }

    _registerPanelMenu(menu) {
        if (!menu?.box || this._isHippocreneMenu(menu))
            return false;
        if (this._panelMenus.has(menu))
            return true;
        const align = this._alignForMenu(menu);
        if (!align || !this._notches.has(align))
            return false;
        this._pendingMenus.delete(menu);

        this._attachMenuHost(menu);
        const sigs = [];
        const dead = new Set();
        const addSig = (obj, signal, handler) => {
            if (obj)
                sigs.push([obj, obj.connect(signal, handler)]);
        };
        const watchActor = actor => {
            if (!actor || watched.has(actor))
                return;
            watched.add(actor);
            addSig(actor, 'destroy', () => dead.add(actor));
        };
        const watched = new Set();
        for (const a of [menu.actor, menu.box, menu._boxPointer, menu._grid])
            watchActor(a);

        addSig(menu, 'open-state-changed', (_m, isOpen) => {
            this._onPanelMenuOpen(menu, isOpen);
        });
        addSig(menu, 'menu-closed', () => {
            this._onPanelMenuClosed(menu);
        });
        addSig(menu, 'destroy', () => {
            dead.add(menu);
            this._unregisterPanelMenu(menu);
        });
        if (menu.actor) {
            addSig(menu.actor, 'captured-event', (_a, event) => {
                if (event.type() === Clutter.EventType.BUTTON_PRESS && this._getCfg?.()?.liquidRipples) {
                    const [ex, ey] = event.get_coords();
                    const curAlign = this._alignForMenu(menu) ?? align;
                    const slab = this._slabs.get(menu.box);
                    if (slab)
                        slab.effect?.ripple(ex, ey, 0.5);
                    else
                        this._notches.get(curAlign)?.surface.ripple(ex, ey, 0.5);
                }
                return Clutter.EVENT_PROPAGATE;
            });
        }
        addSig(menu.box, 'notify::allocation', () => {
            if (menu.isOpen)
                this._queueSync();
        });
        addSig(menu.box, 'notify::mapped', () => {
            if (menu.isOpen)
                this._queueSync();
        });
        if (menu._boxPointer && menu._boxPointer !== menu.box) {
            addSig(menu._boxPointer, 'notify::allocation', () => {
                if (menu.isOpen)
                    this._queueSync();
            });
        }
        if (menu._grid) {
            addSig(menu._grid, 'notify::allocation', () => {
                if (menu.isOpen)
                    this._queueSync();
            });
        }

        this._panelMenus.set(menu, {menu, align, sigs, dead});
        if (menu.isOpen)
            this._onPanelMenuOpen(menu, true);
        return true;
    }

    _cancelCloseLater(rec) {
        if (!rec?.closeLaterId)
            return;
        try {
            global.compositor.get_laters().remove(rec.closeLaterId);
        } catch {
            // Later already fired.
        }
        rec.closeLaterId = 0;
    }

    _unregisterPanelMenu(menu) {
        const entry = this._panelMenus.get(menu);
        if (!entry)
            return;
        this._panelMenus.delete(menu);
        for (const [obj, id] of entry.sigs) {
            if (!entry.dead.has(obj))
                safeDisconnect(obj, id);
        }
        const rec = this._notches.get(entry.align);
        if (rec && rec.activeMenu === menu) {
            this._cancelCloseLater(rec);
            rec.activeMenu = null;
            rec.surface.close();
            rec.surface.setHighlight(entry.align === 'left' && Main.overview?.visible ? 1.0 : 0.0);
            this._syncPanelStacking();
        }
        this._restoreDateMenuAnchor(menu);
        this._detachMenuHost(menu);
        if (!entry.dead.has(menu.box) && this._fallbackBoxes.has(menu.box))
            this._detachSlab(menu.box);
        this._fallbackBoxes.delete(menu.box);
    }

    _onPanelMenuOpen(menu, isOpen) {
        if (!menu?.box)
            return;
        const entry = this._panelMenus.get(menu);
        const align = this._alignForMenu(menu) ?? entry?.align;
        if (entry && align)
            entry.align = align;
        const rec = align ? this._notches.get(align) : null;
        const bodyOnly = align === 'center' && this._hippocreneJoined;

        if (isOpen) {
            if (this._isDateMenu(menu))
                this._syncDateMenuAnchor(menu);
            if (rec) {
                if (this._fallbackBoxes.has(menu.box)) {
                    this._detachSlab(menu.box);
                    this._fallbackBoxes.delete(menu.box);
                }
                this._attachMenuHost(menu);
                this._cancelCloseLater(rec);
                rec.activeMenu = menu;
                rec.openRetries = 0;
                rec.surface.setBodyOnly(bodyOnly);
                if (bodyOnly) {
                    rec.surface.setHighlight(0);
                    this._positionHolder(align, rec.anchor, rec.holder);
                    rec.holder.visible = true;
                } else {
                    rec.surface.setHighlight(1.0);
                    if (this._getCfg?.()?.liquidRipples && this._getCfg?.()?.liquidPour === false) {
                        const r = measureStageRect(menu.sourceActor) ?? measureStageRect(rec.anchor);
                        if (r)
                            rec.surface.ripple(r.x + r.width * 0.5, r.y + r.height * 0.5, 0.5);
                    }
                }
                this._syncPanelStacking();
                this._queueSync();
            } else if (bodyOnly) {
                this._attachFallback(menu, this._getCfg?.() ?? {}, this._getPalette?.() ?? 'Bordeaux');
            }
        } else if (rec && rec.activeMenu === menu) {
            rec.activeMenu = null;
            this._cancelCloseLater(rec);
            rec.closeLaterId = global.compositor.get_laters().add(
                Meta.LaterType.BEFORE_REDRAW, () => {
                    rec.closeLaterId = 0;
                    if (!rec.activeMenu) {
                        rec.surface.close();
                        rec.surface.setHighlight(
                            !bodyOnly && align === 'left' && Main.overview?.visible ? 1.0 : 0.0);
                        this._syncPanelStacking();
                    }
                    return GLib.SOURCE_REMOVE;
                });
        } else if (this._fallbackBoxes.has(menu.box)) {
            if (!menu.actor?.visible) {
                this._detachSlab(menu.box);
                this._fallbackBoxes.delete(menu.box);
            }
        }
    }

    _onPanelMenuClosed(menu) {
        if (!menu?.box || menu.isOpen)
            return;
        if (this._fallbackBoxes.has(menu.box)) {
            this._detachSlab(menu.box);
            this._fallbackBoxes.delete(menu.box);
        }
    }

    _attachFallback(menu, cfg, pal) {
        if (!this._slabs.has(menu.box) && !this._attachSlab(menu.box, cfg, pal, 22)) {
            this._detachMenuHost(menu);
            return false;
        }
        this._attachMenuHost(menu);
        menu.box.add_style_class_name?.('bordeaux-liquid-slab');
        this._fallbackBoxes.add(menu.box);
        return true;
    }

    _attachMenuHost(menu) {
        if (!menu?.box || this._menuHosts.has(menu))
            return;
        const bp = menu._boxPointer ?? menu.actor;
        const borderOrig = menu._boxPointer?._border ? menu._boxPointer._border.visible : null;
        if (menu._boxPointer?._border)
            menu._boxPointer._border.visible = false;
        const redirectOrig = bp ? bp.offscreen_redirect : null;
        if (bp) {
            bp.offscreen_redirect = Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY;
            bp.remove_all_transitions?.();
            bp.set_scale?.(1, 1);
            bp.translation_x = 0;
            bp.translation_y = 0;
            bp.add_style_class_name?.('bordeaux-liquid-menu');
        }
        menu.box.add_style_class_name?.('bordeaux-liquid-host');
        if (menu.actor && menu.actor !== bp)
            menu.actor.add_style_class_name?.('bordeaux-liquid-menu');
        const saved = {bp, box: menu.box, actor: menu.actor, borderOrig, redirectOrig, dead: new Set(), sigs: []};
        const watch = actor => {
            if (actor && !saved.sigs.some(([o]) => o === actor))
                saved.sigs.push([actor, actor.connect('destroy', () => saved.dead.add(actor))]);
        };
        watch(menu.box);
        watch(bp);
        watch(menu.actor);
        watch(menu._boxPointer?._border);
        this._menuHosts.set(menu, saved);
    }

    _detachMenuHost(menu) {
        const saved = this._menuHosts.get(menu);
        if (!saved)
            return;
        this._menuHosts.delete(menu);
        for (const [obj, id] of saved.sigs) {
            if (!saved.dead.has(obj))
                safeDisconnect(obj, id);
        }
        if (saved.box && !saved.dead.has(saved.box))
            saved.box.remove_style_class_name?.('bordeaux-liquid-host');
        if (saved.bp && !saved.dead.has(saved.bp)) {
            saved.bp.remove_style_class_name?.('bordeaux-liquid-menu');
            if (saved.redirectOrig !== null)
                saved.bp.offscreen_redirect = saved.redirectOrig;
        }
        if (saved.actor && saved.actor !== saved.bp && !saved.dead.has(saved.actor))
            saved.actor.remove_style_class_name?.('bordeaux-liquid-menu');
        const border = menu?._boxPointer?._border;
        if (saved.borderOrig !== null && border && !saved.dead.has(border))
            border.visible = saved.borderOrig;
    }

    _removeNotch(align, fromDestroy = false) {
        const rec = this._notches.get(align);
        if (!rec)
            return;
        this._notches.delete(align);
        // Restore native menus even when the replacement pipeline cannot be built.
        for (const [menu, entry] of this._panelMenus) {
            if (entry.align === align)
                this._unregisterPanelMenu(menu);
        }
        rec.lastRect = null;
        this._cancelCloseLater(rec);
        if (!fromDestroy) {
            for (const id of rec.ids)
                safeDisconnect(rec.anchor, id);
            try {
                if (!(align === 'center' && this._hippocreneJoined) &&
                    rec.anchor?.has_style_class_name?.('bordeaux-liquid-notch'))
                    rec.anchor.remove_style_class_name('bordeaux-liquid-notch');
                rec.anchor?.remove_style_class_name?.('bordeaux-liquid-light');
            } catch {
                // Anchor already disposed.
            }
        }
        rec.ids.length = 0;
        rec.surface.destroy();
        if (!fromDestroy) {
            try {
                rec.holder?.destroy();
            } catch {
                // Holder already destroyed with anchor.
            }
        }
        this._syncPanelRedirect();
        this._syncPanelStacking();
    }

    _clearNotches() {
        for (const menu of [...this._reanchoredMenus.keys()])
            this._restoreDateMenuAnchor(menu);
        this._unhookPanelMenuManager();
        for (const align of [...this._notches.keys()])
            this._removeNotch(align);
        safeDisconnect(Main.panel?._centerBox, this._centerClassId);
        this._centerClassId = 0;
        this._hippocreneJoined = false;
        safeDisconnect(Main.uiGroup, this._stackingUiGroupId);
        this._stackingUiGroupId = 0;
        safeDisconnect(Main.overview, this._overviewShowId);
        safeDisconnect(Main.overview, this._overviewHideId);
        this._overviewShowId = 0;
        this._overviewHideId = 0;
        safeDisconnect(global.workspace_manager, this._wsId);
        this._wsId = 0;
        this._restorePanelRedirect();
        this._restorePanelStacking();
    }

    _checkHippocrene() {
        const cb = Main.panel?._centerBox;
        const joined = Boolean(cb && shouldYieldCenterNotch(cb.get_style_class_name?.()));
        if (joined === this._hippocreneJoined)
            return;
        this._hippocreneJoined = joined;
        const center = this._notches.get('center');
        const dmMenu = center?.activeMenu ?? Main.panel?.statusArea?.dateMenu?.menu;
        if (dmMenu) {
            if (joined)
                this._syncDateMenuAnchor(dmMenu);
            else
                this._restoreDateMenuAnchor(dmMenu);
        }
        if (center) {
            if (joined) {
                if (center.anchor?.has_style_class_name?.('bordeaux-liquid-notch'))
                    center.anchor.remove_style_class_name('bordeaux-liquid-notch');
                center.anchor?.remove_style_class_name?.('bordeaux-liquid-light');
                center.surface.setBodyOnly(true);
                center.surface.setHighlight(0);
                if (dmMenu?.isOpen && this._panelMenus.has(dmMenu)) {
                    if (this._fallbackBoxes.has(dmMenu.box)) {
                        this._detachSlab(dmMenu.box);
                        this._fallbackBoxes.delete(dmMenu.box);
                    }
                    this._attachMenuHost(dmMenu);
                    center.activeMenu = dmMenu;
                    center.openRetries = 0;
                    this._positionHolder('center', center.anchor, center.holder);
                    center.holder.visible = true;
                    this._queueSync();
                } else {
                    this._cancelCloseLater(center);
                    center.activeMenu = null;
                    center.surface.snapShut();
                    center.holder.visible = false;
                }
            } else {
                if (dmMenu?.box && this._fallbackBoxes.has(dmMenu.box)) {
                    this._detachSlab(dmMenu.box);
                    this._fallbackBoxes.delete(dmMenu.box);
                }
                center.surface.setBodyOnly(false);
                this._positionHolder('center', center.anchor, center.holder);
                center.holder.visible = true;
                if (dmMenu?.isOpen && this._panelMenus.has(dmMenu)) {
                    this._attachMenuHost(dmMenu);
                    dmMenu.box?.add_style_class_name?.('bordeaux-liquid-host');
                    center.activeMenu = dmMenu;
                    center.openRetries = 0;
                    center.surface.setHighlight(1.0);
                    this._queueSync();
                }
            }
        }
        this._syncPanelRedirect();
        this._syncPanelStacking();
    }

    _hasActivePour() {
        for (const rec of this._notches.values()) {
            if (rec.activeMenu?.isOpen || rec.surface.hasPourBody)
                return true;
        }
        return false;
    }

    _uiGroupChild(actor, uiGroup) {
        for (let a = actor; a; a = a.get_parent?.()) {
            if (a.get_parent?.() === uiGroup)
                return a;
        }
        return null;
    }

    _savePanelSibling(actor) {
        if (!actor)
            return null;
        const rec = {actor, dead: false, destroyId: 0};
        if (typeof actor.connect === 'function') {
            rec.destroyId = actor.connect('destroy', () => {
                rec.dead = true;
                rec.destroyId = 0;
            });
        }
        return rec;
    }

    _clearSavedPanelSiblings() {
        for (const rec of [this._panelSavedAbove, this._panelSavedBelow]) {
            if (rec && !rec.dead && rec.destroyId)
                safeDisconnect(rec.actor, rec.destroyId);
        }
        this._panelSavedAbove = null;
        this._panelSavedBelow = null;
    }

    _applyPanelStackingAction(uiGroup, panelBox, plan) {
        if (!plan || plan.action === 'noop' || !plan.sibling)
            return false;
        if (panelBox.get_parent?.() !== uiGroup || plan.sibling.get_parent?.() !== uiGroup)
            return false;
        try {
            if (plan.action === 'below')
                uiGroup.set_child_below_sibling(panelBox, plan.sibling);
            else if (plan.action === 'above')
                uiGroup.set_child_above_sibling(panelBox, plan.sibling);
            else
                return false;
            return true;
        } catch {
            // Sibling or panelBox removed concurrently.
            return false;
        }
    }

    _collectOpenMenuUiActors(uiGroup) {
        const actors = new Set();
        const addMenu = (menu, dead = null) => {
            if (!menu || dead?.has(menu))
                return;
            for (const candidate of [menu.actor, menu._boxPointer]) {
                if (!candidate || dead?.has(candidate))
                    continue;
                if (menu.isOpen || candidate.visible) {
                    const top = this._uiGroupChild(candidate, uiGroup);
                    if (top)
                        actors.add(top);
                }
            }
        };
        for (const rec of this._notches.values()) {
            const entry = rec.activeMenu ? this._panelMenus.get(rec.activeMenu) : null;
            addMenu(rec.activeMenu, entry?.dead ?? null);
        }
        for (const entry of this._panelMenus.values())
            addMenu(entry.menu, entry.dead);
        return [...actors];
    }

    _syncPanelStacking() {
        const wantRaised = Boolean(this._enabled && this._hasActivePour());
        if (!wantRaised && !this._panelRaised)
            return;
        const uiGroup = Main.uiGroup;
        const lm = Main.layoutManager;
        const panelBox = lm?.panelBox;
        if (!uiGroup || !panelBox) {
            if (!wantRaised) {
                this._panelRaised = false;
                this._clearSavedPanelSiblings();
            }
            return;
        }
        const plan = resolvePourPanelStacking({
            children: uiGroup.get_children?.() ?? [],
            panelBox,
            topWindowGroup: global.top_window_group ?? null,
            modalDialogGroup: lm.modalDialogGroup ?? null,
            screenshotUIGroup: lm.screenshotUIGroup ?? null,
            keyboardBox: lm.keyboardBox ?? null,
            screenShieldGroup: lm.screenShieldGroup ?? null,
            openMenuActors: wantRaised ? this._collectOpenMenuUiActors(uiGroup) : [],
            wantRaised,
            isRaised: this._panelRaised,
            savedAboveSibling: this._panelSavedAbove && !this._panelSavedAbove.dead
                ? this._panelSavedAbove.actor
                : null,
            savedBelowSibling: this._panelSavedBelow && !this._panelSavedBelow.dead
                ? this._panelSavedBelow.actor
                : null,
        });
        if (wantRaised) {
            if (plan.action !== 'noop') {
                const moved = this._applyPanelStackingAction(uiGroup, panelBox, plan);
                if (moved && !this._panelRaised) {
                    this._clearSavedPanelSiblings();
                    this._panelSavedAbove = this._savePanelSibling(plan.saveAboveSibling);
                    this._panelSavedBelow = this._savePanelSibling(plan.saveBelowSibling);
                    this._panelRaised = true;
                }
            }
        } else {
            this._applyPanelStackingAction(uiGroup, panelBox, plan);
            this._panelRaised = false;
            this._clearSavedPanelSiblings();
        }
    }

    _restorePanelStacking() {
        if (!this._panelRaised) {
            this._clearSavedPanelSiblings();
            return;
        }
        const uiGroup = Main.uiGroup;
        const lm = Main.layoutManager;
        const panelBox = lm?.panelBox;
        if (uiGroup && panelBox) {
            const plan = resolvePourPanelStacking({
                children: uiGroup.get_children?.() ?? [],
                panelBox,
                topWindowGroup: global.top_window_group ?? null,
                modalDialogGroup: lm.modalDialogGroup ?? null,
                screenshotUIGroup: lm.screenshotUIGroup ?? null,
                keyboardBox: lm.keyboardBox ?? null,
                screenShieldGroup: lm.screenShieldGroup ?? null,
                wantRaised: false,
                isRaised: true,
                savedAboveSibling: this._panelSavedAbove && !this._panelSavedAbove.dead
                    ? this._panelSavedAbove.actor
                    : null,
                savedBelowSibling: this._panelSavedBelow && !this._panelSavedBelow.dead
                    ? this._panelSavedBelow.actor
                    : null,
            });
            this._applyPanelStackingAction(uiGroup, panelBox, plan);
        }
        this._panelRaised = false;
        this._clearSavedPanelSiblings();
    }

    _ensurePanelRedirect() {
        if (!Main.panel || this._panelRedirectSaved)
            return;
        this._panelRedirectSaved = true;
        this._panelRedirectOrig = Main.panel.offscreen_redirect;
        this._panelDirectActive = false;
        this._panelRedirectId = Main.panel.connect('notify::offscreen-redirect', () => {
            if (this._panelDirectActive &&
                Main.panel.offscreen_redirect !== Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY)
                Main.panel.offscreen_redirect = Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY;
        });
    }

    _syncPanelRedirect() {
        if (!Main.panel || !this._panelRedirectSaved)
            return;
        const wantDirect = Boolean(this._enabled && (
            this._hippocreneJoined || [...this._notches.values()].some(r => r.surface.isActivePour)));
        this._panelDirectActive = wantDirect;
        const target = wantDirect
            ? Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY
            : this._panelRedirectOrig;
        if (target !== null && Main.panel.offscreen_redirect !== target)
            Main.panel.offscreen_redirect = target;
    }

    _restorePanelRedirect() {
        if (!this._panelRedirectSaved)
            return;
        this._panelDirectActive = false;
        safeDisconnect(Main.panel, this._panelRedirectId);
        this._panelRedirectId = 0;
        if (Main.panel)
            Main.panel.offscreen_redirect = this._panelRedirectOrig;
        this._panelRedirectSaved = false;
        this._panelRedirectOrig = null;
    }

    // ---- Standalone floating slabs --------------------------------------

    _enableSlabs(cfg, pal) {
        const intensity = (cfg.liquidIntensity ?? 70) / 100;
        for (const rec of this._slabs.values()) {
            rec.effect.setPalette(pal);
            rec.effect.setIntensity(intensity);
        }
        for (const rec of this._cards.values()) {
            rec.effect.setPalette(pal);
            rec.effect.setIntensity(intensity);
        }
        this._syncDockSlabs(cfg, pal);
        this._syncOsdSlabs(cfg, pal);
        this._syncSwitcherSlabs(cfg, pal);
        this._syncBannerSlabs(cfg, pal);
        this._syncSearchSlab(cfg, pal);
        this._syncQuickSettingsCards(cfg, pal);
        this._syncDateMenuCards(cfg, pal);

        // Fallback slabs for Quick Settings & Calendar when liquidNotches is false.
        if (!cfg.liquidNotches) {
            const qs = Main.panel?.statusArea?.quickSettings;
            const dm = Main.panel?.statusArea?.dateMenu;
            for (const menu of [qs?.menu, dm?.menu]) {
                if (!menu?.box)
                    continue;
                if (this._attachFallback(menu, cfg, pal))
                    this._fallbackMenus.add(menu);
            }
        } else {
            const notchMenus = new Set([...this._panelMenus.keys()]);
            const dmBox = Main.panel?.statusArea?.dateMenu?.menu?.box;
            for (const menu of [...this._fallbackMenus]) {
                if (menu.box === dmBox && this._hippocreneJoined)
                    continue;
                this._fallbackMenus.delete(menu);
                if (!notchMenus.has(menu)) {
                    this._restoreDateMenuAnchor(menu);
                    this._detachMenuHost(menu);
                }
            }
            for (const box of [...this._fallbackBoxes]) {
                if (box === dmBox && this._hippocreneJoined)
                    continue;
                this._detachSlab(box);
                this._fallbackBoxes.delete(box);
            }
        }
    }

    _isMenuHostBox(actor) {
        for (const saved of this._menuHosts.values()) {
            if (saved.box === actor)
                return true;
        }
        return false;
    }

    _attachSlab(actor, cfg, pal, radius = 22) {
        if (!actor || this._slabs.has(actor))
            return null;
        if (actor.has_style_class_name?.('hippocrene-card') ||
            actor.has_style_class_name?.('hippocrene-menu-content'))
            return null;
        const effect = new SlabLiquidEffect({
            dock: this._docks.has(actor),
            palette: pal,
            intensity: (cfg.liquidIntensity ?? 70) / 100,
            radius,
        });
        if (!effect._pipeline)
            return null;
        actor.add_style_class_name?.('bordeaux-liquid-host');
        this._syncLightClass(actor, this._isLight);
        actor.add_effect(effect);
        const destroyId = actor.connect('destroy', () => this._detachSlab(actor, true));
        const rec = {actor, effect, destroyId};
        this._slabs.set(actor, rec);
        return rec;
    }

    _detachSlab(actor, fromDestroy = false) {
        const rec = this._slabs.get(actor);
        if (!rec)
            return;
        this._slabs.delete(actor);
        this._docks.delete(actor);
        rec.effect.release();
        if (fromDestroy)
            return;
        safeDisconnect(actor, rec.destroyId);
        try {
            if (rec.effect.get_actor?.() === actor)
                actor.remove_effect(rec.effect);
            if (!this._isMenuHostBox(actor))
                actor.remove_style_class_name?.('bordeaux-liquid-host');
            actor.remove_style_class_name?.('bordeaux-liquid-slab');
            actor.remove_style_class_name?.('bordeaux-liquid-light');
        } catch {
            // Actor already disposed.
        }
    }

    _syncDockSlabs(cfg, pal) {
        for (const bg of this._docks)
            this._attachSlab(bg, cfg, pal, 999);
    }

    _syncSearchSlab(cfg, pal) {
        const entry = Main.overview?.searchEntry;
        if (entry)
            this._attachSlab(entry, cfg, pal, 999);
    }

    _syncOsdSlabs(cfg, pal) {
        for (const osd of Main.osdWindowManager?._osdWindows ?? []) {
            if (!osd?._hbox)
                continue;
            const rec = this._attachSlab(osd._hbox, cfg, pal, 22);
            if (rec)
                this._osdMap.set(osd, rec);
        }
    }

    _syncSwitcherSlabs(cfg, pal) {
        const inspectPopup = child => {
            if (child?.has_style_class_name?.('switcher-popup') ||
                child?.has_style_class_name?.('workspace-switcher-container') ||
                child?.has_style_class_name?.('workspace-switcher'))
                this._hookSwitcherPopup(child);
        };
        if (!this._uiGroupId && Main.uiGroup) {
            this._uiGroupId = Main.uiGroup.connect('child-added', (_g, child) => inspectPopup(child));
        }
        for (const child of Main.uiGroup?.get_children?.() ?? [])
            inspectPopup(child);
    }

    _hookSwitcherPopup(popup) {
        if (!popup || this._switcherHooks.has(popup))
            return;
        const cfg = this._getCfg?.() ?? {};
        const pal = this._getPalette?.() ?? 'Bordeaux';
        const inspect = c => {
            if (c?.has_style_class_name?.('switcher-list') ||
                c?.has_style_class_name?.('workspace-switcher'))
                this._attachSlab(c, cfg, pal, 22);
            for (const sub of c?.get_children?.() ?? []) {
                if (sub?.has_style_class_name?.('switcher-list') ||
                    sub?.has_style_class_name?.('workspace-switcher'))
                    this._attachSlab(sub, cfg, pal, 22);
            }
        };
        inspect(popup);
        const childId = popup.connect('child-added', (_p, c) => inspect(c));
        const destroyId = popup.connect('destroy', () => {
            const ids = this._switcherHooks.get(popup);
            this._switcherHooks.delete(popup);
            if (ids) {
                for (const id of ids)
                    safeDisconnect(popup, id);
            }
        });
        this._switcherHooks.set(popup, [childId, destroyId]);
    }

    _syncBannerSlabs(cfg, pal) {
        const bin = Main.messageTray?._bannerBin;
        if (!bin)
            return;
        const hookBanner = child => {
            if (!child?.has_style_class_name?.('notification-banner'))
                return;
            this._attachSlab(child, cfg, pal, 22);
            if (cfg.liquidRipples && !this._hippocreneJoined) {
                const center = this._notches.get('center');
                const r = center ? measureStageRect(center.anchor) : null;
                if (r)
                    center.surface.ripple(r.x + r.width * 0.5, r.y + r.height * 0.5, 0.5);
            }
        };
        if (!this._bannerId)
            this._bannerId = bin.connect('child-added', (_b, child) => hookBanner(child));
        for (const child of bin.get_children?.() ?? [])
            hookBanner(child);
    }

    // ---- Inner liquid glass cards ---------------------------------------

    _hookCardContainer(container, onChild) {
        if (!container || this._cardContainers.has(container))
            return;
        const childId = container.connect('child-added', (_c, child) => onChild(child));
        const destroyId = container.connect('destroy', () => {
            const ids = this._cardContainers.get(container);
            this._cardContainers.delete(container);
            if (ids) {
                for (const id of ids)
                    safeDisconnect(container, id);
            }
        });
        this._cardContainers.set(container, [childId, destroyId]);
        for (const child of container.get_children?.() ?? [])
            onChild(child);
    }

    _attachCard(actor, cfg, pal, {
        radius = 16,
        kind = 0,
        trackChecked = false,
        interactive = true,
        hoverActors = null,
    } = {}) {
        if (!actor || this._cards.has(actor))
            return null;
        if (actor.has_style_class_name?.('hippocrene-card') ||
            actor.has_style_class_name?.('hippocrene-menu-content'))
            return null;

        const initialChecked = trackChecked ? Boolean(actor.checked) : false;
        const effect = new CardLiquidEffect({
            palette: pal,
            intensity: (cfg.liquidIntensity ?? 70) / 100,
            radius,
            kind,
            checked: initialChecked,
            lighting: trackChecked || actor.has_style_class_name?.('quick-slider') ? 0.8 : 1,
        });
        if (!effect._pipeline)
            return null;
        actor.add_style_class_name?.('bordeaux-liquid-card');
        this._syncLightClass(actor, this._isLight);
        actor.add_effect(effect);

        const sigs = [];
        if (trackChecked) {
            sigs.push([actor, actor.connect('notify::checked', () => {
                effect.setChecked(Boolean(actor.checked));
            })]);
        }
        if (interactive) {
            const sources = (hoverActors?.length ? hoverActors : [actor]).filter(Boolean);
            const syncHover = () => effect.setHover(sources.some(s => Boolean(s.hover)));
            for (const src of sources)
                sigs.push([src, src.connect('notify::hover', syncHover)]);
            sigs.push([actor, actor.connect('captured-event', (_a, event) => {
                if (event.type() === Clutter.EventType.BUTTON_PRESS && this._getCfg?.()?.liquidRipples) {
                    const [ex, ey] = event.get_coords();
                    effect.ripple(ex, ey, 0.72);
                }
                return Clutter.EVENT_PROPAGATE;
            })]);
        }
        sigs.push([actor, actor.connect('destroy', () => this._detachCard(actor))]);

        const rec = {actor, effect, sigs};
        this._cards.set(actor, rec);
        return rec;
    }

    _detachCard(actor) {
        const rec = this._cards.get(actor);
        if (!rec)
            return;
        this._cards.delete(actor);
        for (const [obj, id] of rec.sigs)
            safeDisconnect(obj, id);
        rec.effect.release();
        try {
            if (rec.effect.get_actor?.() === actor)
                actor.remove_effect(rec.effect);
            actor.remove_style_class_name?.('bordeaux-liquid-card');
            actor.remove_style_class_name?.('bordeaux-liquid-light');
        } catch {
            // Actor already disposed.
        }
    }

    _syncQuickSettingsCards(_cfg, _pal) {
        const grid = Main.panel?.statusArea?.quickSettings?.menu?._grid;
        if (!grid)
            return;
        const inspect = child => {
            if (!child?.has_style_class_name)
                return;
            const cfg = this._getCfg?.() ?? {};
            const pal = this._getPalette?.() ?? 'Bordeaux';
            if (child.has_style_class_name('background-apps-quick-toggle'))
                return;
            if (child.has_style_class_name('quick-settings-system-item') ||
                child.has_style_class_name('quick-slider')) {
                this._attachCard(child, cfg, pal, {radius: 14, kind: 1, interactive: false});
                if (child.menu?.box)
                    this._attachCard(child.menu.box, cfg, pal, {radius: 16, kind: 0, interactive: false});
            } else if (child.has_style_class_name('quick-menu-toggle')) {
                const hoverActors = [child, ...(child._box?.get_children?.() ?? [])];
                this._attachCard(child, cfg, pal, {
                    radius: 16,
                    kind: 0,
                    trackChecked: true,
                    interactive: true,
                    hoverActors,
                });
                if (child.menu?.box)
                    this._attachCard(child.menu.box, cfg, pal, {radius: 16, kind: 0, interactive: false});
            } else if (child.has_style_class_name('quick-toggle')) {
                this._attachCard(child, cfg, pal, {
                    radius: 16,
                    kind: 0,
                    trackChecked: true,
                    interactive: true,
                });
            }
        };
        this._hookCardContainer(grid, inspect);
    }

    _syncDateMenuCards(cfg, pal) {
        const dm = Main.panel?.statusArea?.dateMenu;
        if (!dm)
            return;
        const inspectMessageItem = item => {
            const msg = item?.has_style_class_name?.('message') ? item : item?.get_child?.();
            if (!msg?.has_style_class_name?.('message'))
                return;
            const curCfg = this._getCfg?.() ?? {};
            const curPal = this._getPalette?.() ?? 'Bordeaux';
            this._attachCard(msg, curCfg, curPal, {radius: 14, kind: 0, interactive: true});
        };
        const sectionList = dm._messageList?._sectionList;
        if (sectionList) {
            this._hookCardContainer(sectionList, section => {
                if (section?._list)
                    this._hookCardContainer(section._list, inspectMessageItem);
            });
        } else {
            const msgView = dm._messageList?._messageView ?? dm._messageList?._scrollView?.child;
            if (msgView) {
                this._hookCardContainer(msgView, item => {
                    inspectMessageItem(item);
                    if (item?._list) {
                        this._hookCardContainer(item._list, inspectMessageItem);
                    } else if (item && !item.has_style_class_name?.('message') &&
                               !item.get_child?.()?.has_style_class_name?.('message')) {
                        this._hookCardContainer(item, inspectMessageItem);
                    }
                });
            }
        }
        for (const item of [dm._eventsItem, dm._clocksItem, dm._weatherItem]) {
            if (item)
                this._attachCard(item, cfg, pal, {radius: 14, kind: 0, interactive: true});
        }
    }

    _clearCards() {
        for (const [container, ids] of this._cardContainers) {
            for (const id of ids)
                safeDisconnect(container, id);
        }
        this._cardContainers.clear();
        for (const actor of [...this._cards.keys()])
            this._detachCard(actor);
    }

    _clearSlabs() {
        this._clearCards();
        safeDisconnect(Main.uiGroup, this._uiGroupId);
        this._uiGroupId = 0;
        safeDisconnect(Main.messageTray?._bannerBin, this._bannerId);
        this._bannerId = 0;
        for (const [popup, ids] of this._switcherHooks) {
            for (const id of ids)
                safeDisconnect(popup, id);
        }
        this._switcherHooks.clear();
        this._osdMap.clear();
        this._fallbackBoxes.clear();
        this._fallbackMenus.clear();
        for (const actor of [...this._slabs.keys()])
            this._detachSlab(actor);
        for (const menu of [...this._menuHosts.keys()]) {
            this._restoreDateMenuAnchor(menu);
            this._detachMenuHost(menu);
        }
    }

    // ---- BEFORE_REDRAW geometry sync ------------------------------------

    _queueSync() {
        if (!this._enabled || this._laterId || this._notches.size === 0)
            return;
        this._laterId = global.compositor.get_laters().add(
            Meta.LaterType.BEFORE_REDRAW, () => {
                this._laterId = 0;
                this._syncGeometry();
                return GLib.SOURCE_REMOVE;
            });
    }

    _syncGeometry() {
        if (!this._enabled)
            return;
        if (this._pendingMenus.size > 0) {
            for (const pending of [...this._pendingMenus]) {
                if (this._registerPanelMenu(pending))
                    this._pendingMenus.delete(pending);
            }
        }
        const sf = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const panelH = Main.panel?.height || 56 * sf;
        const panelPosY = Main.panel?.get_transformed_position?.()[1];
        const panelY = Number.isFinite(panelPosY) ? panelPosY : 0;

        for (const rec of this._notches.values()) {
            const bodyOnly = rec.align === 'center' && this._hippocreneJoined;
            rec.surface.setBodyOnly(bodyOnly);
            if (bodyOnly) {
                if (rec.anchor?.has_style_class_name?.('bordeaux-liquid-notch'))
                    rec.anchor.remove_style_class_name('bordeaux-liquid-notch');
                rec.anchor?.remove_style_class_name?.('bordeaux-liquid-light');
                if (!rec.activeMenu?.isOpen && !rec.surface.isActivePour) {
                    rec.holder.visible = false;
                    continue;
                }
            }
            let rect = null;
            if (rec.anchor?.mapped) {
                if (rec.anchor.has_allocation()) {
                    rec.allocRetries = 0;
                    rect = measureStageRect(rec.anchor);
                    if (rect)
                        rec.lastRect = {...rect};
                } else {
                    rect = rec.lastRect ? {...rec.lastRect} : null;
                    if ((rec.allocRetries ?? 0) < 6) {
                        rec.allocRetries = (rec.allocRetries ?? 0) + 1;
                        this._queueSync();
                    }
                }
            }
            const hasChildren = (rec.anchor.get_children?.() ?? []).some(
                c => c !== rec.holder && c.visible);
            if (!rect || !hasChildren || rect.width <= 4) {
                rec.holder.visible = false;
                if (rec.anchor?.has_style_class_name?.('bordeaux-liquid-notch'))
                    rec.anchor.remove_style_class_name('bordeaux-liquid-notch');
                continue;
            }

            const themeNode = rec.anchor.get_stage() ? rec.anchor.get_theme_node() : null;
            rect = normalizeNotchRect(rect, {
                panelY,
                panelHeight: panelH,
                marginTop: themeNode?.get_margin(St.Side.TOP) ?? 0,
                marginBottom: themeNode?.get_margin(St.Side.BOTTOM) ?? 0,
                scale: sf,
            });
            if (!rect)
                continue;

            this._positionHolder(rec.align, rec.anchor, rec.holder);
            rec.holder.visible = true;
            if (!bodyOnly) {
                if (!rec.anchor.has_style_class_name?.('bordeaux-liquid-notch'))
                    rec.anchor.add_style_class_name?.('bordeaux-liquid-notch');
                this._syncLightClass(rec.anchor, this._isLight);
            }
            const [hx, hy] = rec.holder.get_transformed_position();
            if (Number.isFinite(hx) && Number.isFinite(hy))
                rec.surface.setOrigin(hx, hy);
            rec.surface.setNotch(rect);

            const menu = rec.activeMenu;
            if (menu?.isOpen) {
                if (this._isDateMenu(menu))
                    this._syncDateMenuAnchor(menu);
                rec.surface.setHighlight(bodyOnly ? 0 : 1.0);
                const bodyRect = menu.box?.mapped ? measureStageRect(menu.box) : null;
                if (bodyRect) {
                    rec.openRetries = 0;
                    const sourceRect = measureStageRect(menu.sourceActor);
                    rec.surface.open(bodyRect, sourceRect);
                } else if ((rec.openRetries ?? 0) < 6) {
                    rec.openRetries = (rec.openRetries ?? 0) + 1;
                    this._queueSync();
                }
            } else if (!menu && rec.surface.isOpen) {
                rec.surface.close();
                rec.surface.setHighlight(!bodyOnly && rec.align === 'left' && Main.overview?.visible ? 1.0 : 0.0);
            }
        }
        this._syncPanelStacking();
    }

    destroy() {
        this._enabled = false;
        if (this._laterId) {
            try {
                global.compositor.get_laters().remove(this._laterId);
            } catch {
                // Later already fired.
            }
            this._laterId = 0;
        }
        const tc = St.ThemeContext.get_for_stage(global.stage);
        safeDisconnect(Main.layoutManager, this._monitorsId);
        this._monitorsId = 0;
        safeDisconnect(tc, this._scaleId);
        this._scaleId = 0;
        safeDisconnect(tc, this._themeChangedId);
        this._themeChangedId = 0;
        this._unhookScreenshotUI();
        this._restoreIndicatorSize();
        this._clearNotches();
        this._clearSlabs();
        this._docks.clear();
        releaseLiquidPipelines();
    }
}
