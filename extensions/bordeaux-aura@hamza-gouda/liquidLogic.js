// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
//
// Pure liquid math, analytical springs, wave ring buffer, and buffer/seed
// geometry for Bordeaux Atelier v3. Zero gi:// imports, runs under `gjs -m`.

export const WAVE_COUNT = 4;
export const CARD_WAVE_COUNT = 2;
const WAVE_LIFE = 1.9;
const MAX_STEP = 0.1;

export const DARK_TEXT_LUMINANCE_CAP = 0.075;
export const LIGHT_TEXT_LUMINANCE_FLOOR = 0.78;
export const CARD_DARK_LUMINANCE_CAP = 0.085;
export const CARD_ACCENT_LUMINANCE_CAP = 0.155;
export const CARD_LIGHT_LUMINANCE_FLOOR = 0.72;
export const TEXT_INSET = 6;
export const MARGIN_CLOSED_X = 14;
export const MARGIN_CLOSED_Y = 8;
export const MARGIN_OPEN = 32;
export const SLAB_MARGIN = 14;
// Outer glow and drop shadow stop this many px from the liquid edge. It must
// stay below the 16 px screen margin of the right and left notches, or the
// halo of an open menu is cut off by the screen edge on one side only and the
// slab reads wider on that side.
export const HALO_REACH = 12;

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHexUnit(hex) {
    if (typeof hex !== 'string')
        return null;
    const m = HEX_RE.exec(hex.trim());
    if (!m)
        return null;
    let h = m[1];
    if (h.length === 3)
        h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const _PALETTES = {
    Bordeaux: {
        isLight: false,
        base: '#140F12',
        deep: '#5E1D31',
        vein: '#9E2A47',
        key: '#F2DEC2',
        rim: '#D2B88E',
        accent: '#9E2A47',
        accentHi: '#B63656',
    },
    'Oxblood-Noir': {
        isLight: false,
        base: '#100E11',
        deep: '#2A191F',
        vein: '#7A2030',
        key: '#F4E5D2',
        rim: '#CEAA78',
        accent: '#A82A3E',
        accentHi: '#BF364C',
    },
    'Merlot-Day': {
        isLight: true,
        base: '#F6F0E8',
        deep: '#E7D5CE',
        vein: '#B87A88',
        key: '#FFFFFF',
        rim: '#9A5A6A',
        accent: '#7A1C34',
        accentHi: '#8E2A44',
    },
};

function _compilePalette(spec) {
    return Object.freeze({
        isLight: Boolean(spec.isLight),
        base: Object.freeze(parseHexUnit(spec.base)),
        deep: Object.freeze(parseHexUnit(spec.deep)),
        vein: Object.freeze(parseHexUnit(spec.vein)),
        key: Object.freeze(parseHexUnit(spec.key)),
        rim: Object.freeze(parseHexUnit(spec.rim)),
        accent: Object.freeze(parseHexUnit(spec.accent)),
        accentHi: Object.freeze(parseHexUnit(spec.accentHi)),
    });
}

export const DEFAULT_LIQUID_PALETTES = Object.freeze({
    Bordeaux: _compilePalette(_PALETTES.Bordeaux),
    'Oxblood-Noir': _compilePalette(_PALETTES['Oxblood-Noir']),
    'Merlot-Day': _compilePalette(_PALETTES['Merlot-Day']),
});

function _clonePalette(pal) {
    return {
        isLight: pal.isLight,
        base: pal.base.slice(),
        deep: pal.deep.slice(),
        vein: pal.vein.slice(),
        key: pal.key.slice(),
        rim: pal.rim.slice(),
        accent: pal.accent.slice(),
        accentHi: pal.accentHi.slice(),
    };
}

function _keyAccent(doc) {
    if (!Array.isArray(doc?.keys))
        return null;
    const entry = doc.keys.find(k =>
        k && k.schema === 'org.gnome.shell.extensions.bordeaux-aura' && k.key === 'accent');
    if (typeof entry?.value !== 'string')
        return null;
    return entry.value.trim().replace(/^['"]|['"]$/g, '');
}

function _parseChannelOrUnit(val) {
    return Array.isArray(val) ? val.slice(0, 3) : parseHexUnit(val);
}

export function parseLiquidPalette(docOrName) {
    if (typeof docOrName === 'string')
        return _clonePalette(DEFAULT_LIQUID_PALETTES[docOrName] ?? DEFAULT_LIQUID_PALETTES.Bordeaux);
    if (!docOrName || typeof docOrName !== 'object')
        return _clonePalette(DEFAULT_LIQUID_PALETTES.Bordeaux);

    const isLight = typeof docOrName.isLight === 'boolean'
        ? docOrName.isLight
        : docOrName.scheme === 'light' || docOrName.variant === 'Merlot-Day';
    const fallbackName = typeof docOrName.variant === 'string' && DEFAULT_LIQUID_PALETTES[docOrName.variant]
        ? docOrName.variant
        : (isLight ? 'Merlot-Day' : 'Bordeaux');
    const fb = DEFAULT_LIQUID_PALETTES[fallbackName];
    const src = docOrName.liquid && typeof docOrName.liquid === 'object' ? docOrName.liquid : docOrName;

    const accentRaw = src.accent ?? docOrName.accent ?? _keyAccent(docOrName);
    const accentHiRaw = src.accentHi ?? docOrName.accentHi;

    return {
        isLight,
        base: _parseChannelOrUnit(src.base) ?? fb.base.slice(),
        deep: _parseChannelOrUnit(src.deep) ?? fb.deep.slice(),
        vein: _parseChannelOrUnit(src.vein) ?? fb.vein.slice(),
        key: _parseChannelOrUnit(src.key) ?? fb.key.slice(),
        rim: _parseChannelOrUnit(src.rim) ?? fb.rim.slice(),
        accent: _parseChannelOrUnit(accentRaw) ?? fb.accent.slice(),
        accentHi: _parseChannelOrUnit(accentHiRaw) ?? fb.accentHi.slice(),
    };
}

export function clamp(x, lo, hi) {
    return x < lo ? lo : x > hi ? hi : x;
}

const EXPO_NORM = 1 - Math.pow(2, -10);

/** Normalized exponential ease-out: `easeOutExpo(0) === 0` and `easeOutExpo(1) === 1`. */
export function easeOutExpo(t) {
    if (!Number.isFinite(t) || t <= 0)
        return 0;
    if (t >= 1)
        return 1;
    return (1 - Math.pow(2, -10 * t)) / EXPO_NORM;
}

/**
 * Returns the opening pour stream factor (0..1) and whether it has snapped
 * cleanly. Dropping spawns a narrow waist-pinched stream from the pour origin
 * that thins down and snaps cleanly by `snapSeconds` with zero lingering film.
 */
export function pourStream(since, {
    dropSeconds = 0.08,
    snapSeconds = 0.28,
    opening = true,
    calm = false,
} = {}) {
    if (!opening || !Number.isFinite(since) || since < 0)
        return {stream: 0, snapped: false};
    const drop = Number.isFinite(dropSeconds) && dropSeconds > 0 ? dropSeconds : 0.08;
    const snap = Number.isFinite(snapSeconds) && snapSeconds > drop
        ? snapSeconds
        : Math.max(drop + 0.05, 0.28);
    if (since >= snap)
        return {stream: 0, snapped: true};
    const scale = calm ? 0.72 : 1;
    if (since < drop) {
        const u = clamp(since / Math.max(drop, 1e-4), 0, 1);
        const raw = 0.45 + 0.55 * (1 - Math.pow(1 - u, 3));
        return {stream: raw * scale, snapped: false};
    }
    const span = Math.max(snap - drop, 1e-4);
    const u = clamp((since - drop) / span, 0, 1);
    return {stream: Math.pow(1 - u, 1.45) * scale, snapped: false};
}

/**
 * Smooth-minimum merge weight (0..1) applied only while retracting near the
 * notch, avoiding a hard seam on close without reintroducing an opening film.
 */
export function closeMergeFactor(notchBottom, bodyTop, bodyHeight, seedSize, closing, scale = 1) {
    if (!closing || !Number.isFinite(notchBottom) || !Number.isFinite(bodyTop) ||
        !Number.isFinite(bodyHeight) || !Number.isFinite(seedSize) ||
        bodyHeight <= seedSize)
        return 0;
    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const gap = bodyTop - notchBottom;
    const prox = clamp(1 - gap / (28 * sf), 0, 1);
    const smoothProx = prox * prox * (3 - 2 * prox);
    const size = clamp((bodyHeight - seedSize) / (24 * sf), 0, 1);
    return smoothProx * size;
}

/** Clamps an anchor rect inside panel margins when relayout reads preferred height. */
export function normalizeNotchRect(rect, {
    panelY = 0,
    panelHeight = 0,
    marginTop = 0,
    marginBottom = 0,
    scale = 1,
} = {}) {
    if (!rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.y) ||
        !Number.isFinite(rect.width) || !Number.isFinite(rect.height) ||
        !(rect.width > 1) || !(rect.height > 1))
        return null;
    const py = Number.isFinite(panelY) ? panelY : 0;
    const ph = Number.isFinite(panelHeight) ? panelHeight : 0;
    const mt = Number.isFinite(marginTop) ? Math.max(0, marginTop) : 0;
    const mb = Number.isFinite(marginBottom) ? Math.max(0, marginBottom) : 0;
    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    let {y, height} = rect;
    if (ph > 0) {
        const innerHeight = ph - mt - mb;
        if ((mt > 0 || mb > 0) && innerHeight > 1) {
            if (height > innerHeight + 0.5) {
                y = py + mt;
                height = innerHeight;
            } else if (y < py + mt - 0.5) {
                y = py + mt;
            } else if (y + height > py + ph - mb + 0.5) {
                y = py + ph - mb - height;
            }
        } else if (height >= ph - 1 && ph > 44 * sf) {
            const inset = Math.round((ph - 40 * sf) * 0.5);
            y += inset;
            height -= 2 * inset;
        }
    }
    return {x: rect.x, y, width: rect.width, height};
}

export function approach(rate, dt) {
    if (!Number.isFinite(rate) || !Number.isFinite(dt) || !(rate > 0) || !(dt > 0))
        return 0;
    return 1 - Math.exp(-rate * dt);
}

export function foldTime(clock, limit) {
    if (!Number.isFinite(clock) || !Number.isFinite(limit) || !(limit > 0))
        return 0;
    const period = 2 * limit;
    const phase = ((clock % period) + period) % period;
    return phase <= limit ? phase : period - phase;
}

/** Exact analytical 1D damped harmonic spring. */
export class SpringValue {
    constructor(initial = 0, {posEps = 0.05, velEps = 0.5} = {}) {
        this.pos = Number.isFinite(initial) ? initial : 0;
        this.vel = 0;
        this.target = this.pos;
        this._posEps = Number.isFinite(posEps) && posEps > 0 ? posEps : 0.05;
        this._velEps = Number.isFinite(velEps) && velEps > 0 ? velEps : 0.5;
    }

    aim(target) {
        if (Number.isFinite(target))
            this.target = target;
    }

    snap(value = this.target) {
        this.pos = Number.isFinite(value) ? value : 0;
        this.target = this.pos;
        this.vel = 0;
    }

    step(dt, stiffness = 280, damping = 0.68) {
        if (!Number.isFinite(dt) || !(dt > 0))
            return;
        const k = Math.max(1, Number(stiffness) || 280);
        const zeta = clamp(damping, 0.05, 0.99);
        const omega = Math.sqrt(k);
        const decay = zeta * omega;
        const ringing = omega * Math.sqrt(1 - zeta * zeta);
        const offset = this.pos - this.target;
        const b = (this.vel + decay * offset) / ringing;
        const fade = Math.exp(-decay * dt);
        const c = Math.cos(ringing * dt);
        const s = Math.sin(ringing * dt);
        this.pos = this.target + fade * (offset * c + b * s);
        this.vel = fade * ((b * ringing - decay * offset) * c -
            (offset * ringing + decay * b) * s);
    }

    get settled() {
        return Math.abs(this.pos - this.target) <= this._posEps && Math.abs(this.vel) <= this._velEps;
    }
}

/**
 * Exact analytical 4D rectangle [x, y, width, height] damped harmonic spring.
 * One long step lands at the same point as many short steps, so motion is
 * identical across 60/120/144 Hz panels and resilient to dropped frames.
 */
export class SpringRect {
    constructor() {
        this.pos = new Float64Array(4);
        this.vel = new Float64Array(4);
        this.target = new Float64Array(4);
    }

    aim(x, y, width, height) {
        this.target[0] = x;
        this.target[1] = y;
        this.target[2] = width;
        this.target[3] = height;
    }

    snap() {
        this.pos.set(this.target);
        this.vel.fill(0);
    }

    step(dt, stiffness, damping) {
        if (!Number.isFinite(dt) || !(dt > 0))
            return;
        for (let i = 0; i < 4; i++) {
            const rawK = typeof stiffness === 'number' ? stiffness : stiffness?.[i];
            const rawDamping = typeof damping === 'number' ? damping : damping?.[i];
            const k = Math.max(1, Number.isFinite(rawK) ? rawK : 280);
            const zeta = clamp(Number.isFinite(rawDamping) ? rawDamping : 0.74, 0.05, 0.995);
            const omega = Math.sqrt(k);
            const decay = zeta * omega;
            const ringing = omega * Math.sqrt(1 - zeta * zeta);
            const offset = this.pos[i] - this.target[i];
            const b = (this.vel[i] + decay * offset) / ringing;
            const fade = Math.exp(-decay * dt);
            const c = Math.cos(ringing * dt);
            const s = Math.sin(ringing * dt);
            this.pos[i] = this.target[i] + fade * (offset * c + b * s);
            this.vel[i] = fade * ((b * ringing - decay * offset) * c -
                (offset * ringing + decay * b) * s);
        }
    }

    clampSize(minWidth = 8, minHeight = minWidth) {
        if (this.pos[2] < minWidth) {
            this.pos[2] = minWidth;
            if (this.vel[2] < 0)
                this.vel[2] = 0;
        }
        if (this.pos[3] < minHeight) {
            this.pos[3] = minHeight;
            if (this.vel[3] < 0)
                this.vel[3] = 0;
        }
    }

    get speed() {
        return Math.abs(this.vel[0]) + Math.abs(this.vel[1]) +
            Math.abs(this.vel[2]) + Math.abs(this.vel[3]);
    }

    get settled() {
        for (let i = 0; i < 4; i++) {
            if (Math.abs(this.pos[i] - this.target[i]) > 0.1 || Math.abs(this.vel[i]) > 1)
                return false;
        }
        return true;
    }
}

/** Shockwaves packed as [x, y, age, power] for vec4 uniforms. */
export class Waves {
    constructor(count = WAVE_COUNT) {
        this._count = Math.max(1, Number(count) || WAVE_COUNT);
        this.data = new Float32Array(this._count * 4);
        this._next = 0;
        this.clear();
    }

    add(x, y, power) {
        if (!Number.isFinite(x) || !Number.isFinite(y) ||
            !Number.isFinite(power) || !(power > 0))
            return;
        const at = this._next * 4;
        this._next = (this._next + 1) % this._count;
        this.data[at] = x;
        this.data[at + 1] = y;
        this.data[at + 2] = 0;
        this.data[at + 3] = clamp(power, 0, 1);
    }

    step(dt) {
        if (!Number.isFinite(dt) || !(dt > 0))
            return;
        for (let at = 0; at < this.data.length; at += 4) {
            const power = this.data[at + 3];
            if (power === 0)
                continue;
            const age = this.data[at + 2] + dt;
            this.data[at + 2] = age;
            if (age >= WAVE_LIFE || Math.exp(-age * 2.8) * power < 0.015)
                this.data[at + 3] = 0;
        }
    }

    get active() {
        for (let at = 3; at < this.data.length; at += 4) {
            if (this.data[at] > 0)
                return true;
        }
        return false;
    }

    clear() {
        this.data.fill(0);
    }
}

export class FramePacer {
    constructor(fps = 60) {
        this.setRate(fps);
        this.reset();
    }

    setRate(fps) {
        const rate = Number.isFinite(fps) && fps > 0 ? fps : 60;
        this._interval = 1e6 / rate;
        if (this._last !== null && this._due !== null)
            this._due = Math.min(this._due, this._last + this._interval);
    }

    reset() {
        this._last = null;
        this._due = null;
    }

    tick(nowUs) {
        if (!Number.isFinite(nowUs))
            return 0;
        if (this._last === null || nowUs < this._last) {
            this._last = nowUs;
            this._due = nowUs + this._interval;
            return 1 / 60;
        }
        if (nowUs < this._due - this._interval * 0.1)
            return 0;
        const dt = (nowUs - this._last) / 1e6;
        this._last = nowUs;
        this._due += this._interval;
        if (this._due < nowUs)
            this._due = nowUs + this._interval;
        return clamp(dt, 0, MAX_STEP);
    }
}

/** True when the surface needs 60 fps display-refresh pacing rather than closed 30 fps. */
export function needsFastPacing({
    isOpen = false,
    pouring = false,
    bodySettled = true,
    wavesActive = false,
    highlightActive = false,
} = {}) {
    return Boolean(isOpen || pouring || !bodySettled || wavesActive || highlightActive);
}

/** True when reopening mid-close should skip the initial droplet phase and keep momentum. */
export function shouldSkipDrop(bodyWidth, bodyHeight, dropSize) {
    if (!Number.isFinite(bodyWidth) || !Number.isFinite(bodyHeight) ||
        !Number.isFinite(dropSize) || !(dropSize > 0))
        return false;
    return bodyWidth > dropSize || bodyHeight > dropSize;
}

function _buildPourProfile({dropSeconds, snapSeconds, pourSeconds, stiffness, damping, closeDamping, settleDamping}) {
    const closeStiffness = Object.freeze(stiffness.map(k => k * 1.45));
    const settleStiffness = Object.freeze(stiffness.map(k => k * 2.5));
    return Object.freeze({
        dropSeconds,
        snapSeconds,
        pourSeconds,
        stiffness: Object.freeze(stiffness),
        damping: Object.freeze(damping),
        closeStiffness,
        closeDamping,
        settleStiffness,
        settleDamping: Object.freeze([settleDamping, 0.99, settleDamping, settleDamping]),
    });
}

const _POUR_PROFILES = Object.freeze({
    crisp: _buildPourProfile({
        dropSeconds: 0.045,
        snapSeconds: 0.18,
        pourSeconds: 0.32,
        stiffness: [520, 600, 540, 460],
        damping: [0.76, 0.99, 0.76, 0.75],
        closeDamping: 0.90,
        settleDamping: 0.94,
    }),
    liquid: _buildPourProfile({
        dropSeconds: 0.055,
        snapSeconds: 0.23,
        pourSeconds: 0.40,
        stiffness: [450, 540, 460, 390],
        damping: [0.755, 0.99, 0.755, 0.745],
        closeDamping: 0.89,
        settleDamping: 0.93,
    }),
    silk: _buildPourProfile({
        dropSeconds: 0.065,
        snapSeconds: 0.27,
        pourSeconds: 0.48,
        stiffness: [390, 480, 400, 340],
        damping: [0.755, 0.99, 0.755, 0.745],
        closeDamping: 0.89,
        settleDamping: 0.93,
    }),
    velvet: _buildPourProfile({
        dropSeconds: 0.085,
        snapSeconds: 0.34,
        pourSeconds: 0.60,
        stiffness: [310, 390, 320, 275],
        damping: [0.745, 0.99, 0.745, 0.735],
        closeDamping: 0.88,
        settleDamping: 0.92,
    }),
    spring: _buildPourProfile({
        dropSeconds: 0.055,
        snapSeconds: 0.24,
        pourSeconds: 0.42,
        stiffness: [430, 510, 440, 375],
        damping: [0.71, 0.99, 0.71, 0.70],
        closeDamping: 0.88,
        settleDamping: 0.92,
    }),
});

export function pourTimingsForProfile(profile = 'liquid') {
    if (profile === 'velvet' || profile === 'atelier' || profile === 'cinema')
        return _POUR_PROFILES.velvet;
    return _POUR_PROFILES[profile] ?? _POUR_PROFILES.spring;
}

/** Picks phase stiffness and damping for open pour, close retract, or tucked/settle tail. */
export function springPhaseParams(timings, {isOpen = false, pouring = false, tucked = false} = {}) {
    if (isOpen && pouring)
        return {stiffness: timings.stiffness, damping: timings.damping};
    if (!isOpen && pouring && !tucked)
        return {stiffness: timings.closeStiffness, damping: timings.closeDamping};
    return {stiffness: timings.settleStiffness, damping: timings.settleDamping};
}

/** Computes content reveal delay, duration, and vertical micro-settle for a liquid pour. */
export function liquidRevealTimings(timings, {isSwitch = false, pourEnabled = true, scale = 1} = {}) {
    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const drop = Number.isFinite(timings?.dropSeconds) ? Math.max(0, timings.dropSeconds) : 0.055;
    const snap = Number.isFinite(timings?.snapSeconds) ? Math.max(drop, timings.snapSeconds) : Math.max(drop + 0.12, 0.23);
    const pour = Number.isFinite(timings?.pourSeconds) ? Math.max(snap, timings.pourSeconds) : Math.max(snap + 0.12, 0.40);
    if (!pourEnabled)
        return {delayMs: 0, durationMs: 145, slidePx: Math.round(2 * sf)};
    if (isSwitch)
        return {delayMs: Math.round(1000 * drop * 0.55), durationMs: 145, slidePx: Math.round(2 * sf)};
    const delayMs = Math.round(1000 * (drop + (snap - drop) * 0.45));
    const durationMs = Math.round(clamp((pour - drop) * 520, 165, 235));
    const slidePx = Math.round(3 * sf);
    return {delayMs, durationMs, slidePx};
}

/** Evaluates menu content opacity (0..255) and child micro-settle offset at `elapsedMs`. */
export function liquidRevealState(elapsedMs, {delayMs = 0, durationMs = 180, slidePx = 3} = {}) {
    if (!Number.isFinite(elapsedMs))
        return {opacity: 255, translationY: 0, done: true};
    const delay = Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0;
    const dur = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
    const slide = Number.isFinite(slidePx) ? slidePx : 0;
    const localT = dur > 0 ? clamp((elapsedMs - delay) / dur, 0, 1) : (elapsedMs >= delay ? 1 : 0);
    const inv = 1 - localT;
    const e = 1 - inv * inv * inv;
    return {
        opacity: Math.round(255 * e),
        translationY: -slide * (1 - e),
        done: localT >= 1,
    };
}

/** Stage-1 retract rect inside `notchRect` before tucking into `computeRetractRect`. */
export function computeCloseStageRect(notchRect, closeWidth, {source = null, scale = 1} = {}) {
    if (!notchRect || !(notchRect.width > 0) || !(notchRect.height > 0))
        return {x: 0, y: 0, width: 8, height: 8};
    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const pad = 4 * sf;
    const seedSize = Math.max(8, Math.min(20 * sf, notchRect.height - pad, notchRect.width));
    const maxW = Math.max(seedSize, notchRect.width - pad);
    const rawW = Number.isFinite(closeWidth) && closeWidth > 0 ? closeWidth : maxW;
    const width = clamp(rawW, Math.min(seedSize, notchRect.width), Math.min(maxW, notchRect.width));
    const height = Math.max(8, Math.min(notchRect.height, notchRect.height - pad));
    let cx = notchRect.x + notchRect.width * 0.5;
    if (source && Number.isFinite(source.x) && Number.isFinite(source.width) && source.width > 0) {
        const halfPad = Math.min(width * 0.5 + pad * 0.5, notchRect.width * 0.5);
        cx = clamp(
            source.x + source.width * 0.5,
            notchRect.x + halfPad,
            Math.max(notchRect.x + halfPad, notchRect.x + notchRect.width - halfPad),
        );
    }
    return {
        x: cx - width * 0.5,
        y: notchRect.y + (notchRect.height - height) * 0.5,
        width,
        height,
    };
}

/**
 * Horizontal anchor (stage coords) for the pinched pour stream (`u_stream_x`),
 * handling left, center, and right notches as well as clicked-indicator `source`.
 */
export function computePourOriginX(notchRect, bodyRect = null, {align = 'center', source = null, scale = 1} = {}) {
    if (!notchRect || !Number.isFinite(notchRect.x) || !(notchRect.width > 0))
        return 0;
    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const notchInset = Math.min(14 * sf, notchRect.width * 0.5);
    const notchMinX = notchRect.x + notchInset;
    const notchMaxX = Math.max(notchMinX, notchRect.x + notchRect.width - notchInset);
    const hasSource = Boolean(source && Number.isFinite(source.x) && Number.isFinite(source.width) && source.width > 0);
    const notchCenter = notchRect.x + notchRect.width * 0.5;
    let cx = hasSource ? source.x + source.width * 0.5 : notchCenter;

    if (bodyRect && Number.isFinite(bodyRect.x) && Number.isFinite(bodyRect.width) && bodyRect.width > 0) {
        const bodyInset = Math.min(18 * sf, bodyRect.width * 0.5);
        const bodyMinX = bodyRect.x + bodyInset;
        const bodyMaxX = Math.max(bodyMinX, bodyRect.x + bodyRect.width - bodyInset);
        if (!hasSource) {
            const overlapL = Math.max(notchMinX, bodyMinX);
            const overlapR = Math.min(notchMaxX, bodyMaxX);
            if (overlapR > overlapL)
                cx = (overlapL + overlapR) * 0.5;
            else if (align === 'right')
                cx = Math.min(notchMaxX, bodyMaxX);
            else if (align === 'left')
                cx = Math.max(notchMinX, bodyMinX);
            else
                cx = clamp(notchCenter, bodyMinX, bodyMaxX);
        }
        cx = clamp(cx, notchMinX, notchMaxX);
        const clampedToBody = clamp(cx, bodyMinX, bodyMaxX);
        if (clampedToBody >= notchMinX && clampedToBody <= notchMaxX)
            cx = clampedToBody;
        return cx;
    }

    return clamp(cx, notchMinX, notchMaxX);
}

/** Resting/retract target rect inside `notchRect`, centered on `source` when given. */
export function computeRetractRect(notchRect, {source = null, scale = 1} = {}) {
    if (!notchRect || !(notchRect.width > 0) || !(notchRect.height > 0))
        return {x: 0, y: 0, width: 8, height: 8};
    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const size = Math.max(8, Math.min(20 * sf, notchRect.height - 4, notchRect.width));
    let cx = notchRect.x + notchRect.width * 0.5;
    if (source && Number.isFinite(source.x) && Number.isFinite(source.width) && source.width > 0) {
        const pad = Math.min(size * 0.5 + 4 * sf, notchRect.width * 0.5);
        cx = clamp(source.x + source.width * 0.5, notchRect.x + pad, notchRect.x + notchRect.width - pad);
    }
    return {
        x: cx - size * 0.5,
        y: notchRect.y + (notchRect.height - size) * 0.5,
        width: size,
        height: size,
    };
}

/**
 * Initial droplet-neck rect directly beneath the notch or clicked indicator
 * `source`, clamped horizontally inside `bodyRect` so menus never spawn a
 * seed outside their slab.
 */
export function computePourSeed(notchRect, bodyRect, {align = 'center', source = null, dropSize = 54, dropGap = 8, scale = 1} = {}) {
    if (!notchRect || !(notchRect.width > 0) || !(notchRect.height > 0))
        return {x: 0, y: 0, width: dropSize, height: dropSize};

    const sf = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const pad = 12 * sf;
    const hasSource = Boolean(source && Number.isFinite(source.x) && source.width > 0);
    const notchCenter = notchRect.x + notchRect.width * 0.5;
    let cx = hasSource ? source.x + source.width * 0.5 : notchCenter;

    if (bodyRect && bodyRect.width > 0) {
        if (!hasSource) {
            const overlapL = Math.max(notchRect.x, bodyRect.x);
            const overlapR = Math.min(notchRect.x + notchRect.width, bodyRect.x + bodyRect.width);
            if (overlapR > overlapL)
                cx = (overlapL + overlapR) * 0.5;
            else if (align === 'right')
                cx = Math.min(notchCenter, bodyRect.x + bodyRect.width - pad);
            else if (align === 'left')
                cx = Math.max(notchCenter, bodyRect.x + pad);
        }

        const minX = bodyRect.x + pad;
        const maxX = Math.max(minX, bodyRect.x + bodyRect.width - dropSize - pad);
        return {
            x: clamp(cx - dropSize * 0.5, minX, maxX),
            y: notchRect.y + notchRect.height + dropGap,
            width: dropSize,
            height: dropSize,
        };
    }

    return {
        x: cx - dropSize * 0.5,
        y: notchRect.y + notchRect.height + dropGap,
        width: dropSize,
        height: dropSize,
    };
}

/** True if `rect` overlaps any monitor in `monitors` (or when `monitors` is empty). */
export function anyMonitorIntersects(rect, monitors) {
    if (!rect || !(rect.width > 0) || !(rect.height > 0))
        return false;
    if (!monitors || !monitors.length)
        return true;
    const rx2 = rect.x + rect.width;
    const ry2 = rect.y + rect.height;
    for (const m of monitors) {
        if (!m || !(m.width > 0) || !(m.height > 0))
            continue;
        if (rx2 > m.x && rect.x < m.x + m.width && ry2 > m.y && rect.y < m.y + m.height)
            return true;
    }
    return false;
}

/** Pick the monitor whose bounds contain `rect`'s center (or overlap most), with `fallback`. */
export function selectMonitorForRect(rect, monitors, fallback = null) {
    if (!rect || !monitors || !monitors.length)
        return fallback;
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;
    for (const m of monitors) {
        if (!m || !(m.width > 0) || !(m.height > 0))
            continue;
        if (cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height)
            return {x: m.x, y: m.y, width: m.width, height: m.height};
    }
    let best = null;
    let bestArea = 0;
    for (const m of monitors) {
        if (!m || !(m.width > 0) || !(m.height > 0))
            continue;
        const iw = Math.max(0, Math.min(rect.x + rect.width, m.x + m.width) - Math.max(rect.x, m.x));
        const ih = Math.max(0, Math.min(rect.y + rect.height, m.y + m.height) - Math.max(rect.y, m.y));
        if (iw * ih > bestArea) {
            bestArea = iw * ih;
            best = {x: m.x, y: m.y, width: m.width, height: m.height};
        }
    }
    return best ?? fallback;
}

export function unionRects(a, b) {
    if (!a || !(a.width > 0) || !(a.height > 0))
        return b ? {...b} : {x: 0, y: 0, width: 1, height: 1};
    if (!b || !(b.width > 0) || !(b.height > 0))
        return {...a};
    const minX = Math.min(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxX = Math.max(a.x + a.width, b.x + b.width);
    const maxY = Math.max(a.y + a.height, b.y + b.height);
    return {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
    };
}

/**
 * Buffer rectangle in stage coordinates covering `notchRect` (or standalone)
 * plus optional `bodyRect`, expanded by `margin` (scalar or `{x, y}`) and
 * clamped to `monitorBounds` so glow never bleeds onto adjacent monitors.
 */
export function computeBufferBounds(notchRect, bodyRect, margin, monitorBounds = null) {
    const base = notchRect ?? bodyRect ?? {x: 0, y: 0, width: 1, height: 1};
    const r = bodyRect ?? base;
    const minX = Math.min(base.x, r.x);
    const minY = Math.min(base.y, r.y);
    const maxX = Math.max(base.x + base.width, r.x + r.width);
    const maxY = Math.max(base.y + base.height, r.y + r.height);

    const mx = typeof margin === 'object' && margin !== null ? margin.x : margin;
    const my = typeof margin === 'object' && margin !== null ? margin.y : margin;

    const rawX1 = Math.floor(minX - mx);
    const rawY1 = Math.floor(minY - my);
    const rawX2 = Math.ceil(maxX + mx);
    const rawY2 = Math.ceil(maxY + my);

    let x1 = rawX1;
    let y1 = rawY1;
    let x2 = rawX2;
    let y2 = rawY2;
    let clampLeft = 0;
    let clampRight = 0;
    let clampTop = 0;
    let clampBottom = 0;

    if (monitorBounds && monitorBounds.width > 0 && monitorBounds.height > 0) {
        const mx1 = Math.floor(monitorBounds.x);
        const my1 = Math.floor(monitorBounds.y);
        const mx2 = Math.ceil(monitorBounds.x + monitorBounds.width);
        const my2 = Math.ceil(monitorBounds.y + monitorBounds.height);
        if (rawX1 < mx1) {
            x1 = mx1;
            clampLeft = 1;
        }
        if (rawY1 < my1) {
            y1 = my1;
            clampTop = 1;
        }
        if (rawX2 > mx2) {
            x2 = mx2;
            clampRight = 1;
        }
        if (rawY2 > my2) {
            y2 = my2;
            clampBottom = 1;
        }
    }

    const minMargin = Math.min(mx, my);
    const reach = my <= 10 ? Math.max(4, minMargin - 2) : Math.max(4, minMargin - 6);

    return {
        x: x1,
        y: y1,
        width: Math.max(1, x2 - x1),
        height: Math.max(1, y2 - y1),
        reach,
        clampLeft,
        clampRight,
        clampTop,
        clampBottom,
    };
}

/** True when Hippocrene owns the joined center notch and Bordeaux must yield. */
export function shouldYieldCenterNotch(styleClasses) {
    if (!styleClasses)
        return false;
    if (typeof styleClasses === 'string')
        return styleClasses.split(/\s+/).includes('hippocrene-joined');
    if (typeof styleClasses[Symbol.iterator] === 'function') {
        for (const cls of styleClasses) {
            if (cls === 'hippocrene-joined')
                return true;
        }
    }
    return false;
}

/**
 * Resolves the BoxPointer anchor and alignments for the center Date/Calendar
 * menu so it stays centered on the combined center notch while Hippocrene is
 * joined, and returns cleanly to its original source actor and alignments otherwise.
 */
export function resolveCenterMenuAnchor({
    isDateMenu = false,
    hippocreneJoined = false,
    sourceActor = null,
    centerBox = null,
    origArrowAlignment = 0.5,
    origSourceAlignment = 0.5,
} = {}) {
    if (isDateMenu && hippocreneJoined && centerBox) {
        return {
            anchor: centerBox,
            arrowAlignment: 0.5,
            sourceAlignment: 0.5,
            joined: true,
        };
    }
    const arrow = Number.isFinite(origArrowAlignment) ? clamp(origArrowAlignment, 0, 1) : 0.5;
    const source = Number.isFinite(origSourceAlignment) ? clamp(origSourceAlignment, 0, 1) : 0.5;
    return {
        anchor: sourceActor,
        arrowAlignment: arrow,
        sourceAlignment: source,
        joined: false,
    };
}

/**
 * Computes how `Main.layoutManager.panelBox` should be ordered within
 * `Main.uiGroup` so poured liquid glass backdrops paint above
 * `#dashtodockContainer` and other `addChrome()` actors while staying strictly
 * below open poured menus, `global.top_window_group`, `modalDialogGroup`,
 * `screenshotUIGroup`, and `keyboardBox`. Also resolves clean restoration
 * back to the pre-pour sibling (or immediately above `screenShieldGroup` when
 * the saved sibling is missing/disposed).
 */
export function resolvePourPanelStacking({
    children = [],
    panelBox = null,
    topWindowGroup = null,
    modalDialogGroup = null,
    screenshotUIGroup = null,
    keyboardBox = null,
    screenShieldGroup = null,
    openMenuActors = [],
    wantRaised = false,
    isRaised = false,
    savedAboveSibling = null,
    savedBelowSibling = null,
} = {}) {
    const noop = (ceiling = null) => ({
        action: 'noop',
        sibling: null,
        ceiling,
        saveAboveSibling: null,
        saveBelowSibling: null,
    });
    if (!Array.isArray(children) || !panelBox)
        return noop();
    const panelIdx = children.indexOf(panelBox);
    if (panelIdx === -1)
        return noop();

    let limitIdx = children.length;
    let limitActor = null;
    for (const guard of [topWindowGroup, modalDialogGroup, screenshotUIGroup, keyboardBox]) {
        if (!guard || guard === panelBox)
            continue;
        const idx = children.indexOf(guard);
        if (idx !== -1 && idx < limitIdx) {
            limitIdx = idx;
            limitActor = guard;
        }
    }

    let ceilingIdx = limitIdx;
    let ceiling = limitActor;
    if (openMenuActors && typeof openMenuActors[Symbol.iterator] === 'function') {
        for (const menuActor of openMenuActors) {
            if (!menuActor || menuActor === panelBox)
                continue;
            const idx = children.indexOf(menuActor);
            if (idx !== -1 && idx < ceilingIdx) {
                ceilingIdx = idx;
                ceiling = menuActor;
            }
        }
    }

    if (wantRaised) {
        if (!ceiling)
            return noop(null);
        if (panelIdx === ceilingIdx - 1)
            return noop(ceiling);
        const saveAboveSibling = !isRaised && panelIdx + 1 < children.length
            ? children[panelIdx + 1]
            : null;
        const saveBelowSibling = !isRaised && panelIdx > 0
            ? children[panelIdx - 1]
            : null;
        return {
            action: 'below',
            sibling: ceiling,
            ceiling,
            saveAboveSibling,
            saveBelowSibling,
        };
    }

    if (!isRaised)
        return noop(ceiling);

    if (savedAboveSibling && savedAboveSibling !== panelBox) {
        const aboveIdx = children.indexOf(savedAboveSibling);
        if (aboveIdx !== -1 && aboveIdx <= limitIdx) {
            if (panelIdx === aboveIdx - 1)
                return noop(ceiling);
            return {
                action: 'below',
                sibling: savedAboveSibling,
                ceiling,
                saveAboveSibling: null,
                saveBelowSibling: null,
            };
        }
    }

    if (savedBelowSibling && savedBelowSibling !== panelBox) {
        const belowIdx = children.indexOf(savedBelowSibling);
        if (belowIdx !== -1 && belowIdx < limitIdx) {
            if (panelIdx === belowIdx + 1)
                return noop(ceiling);
            return {
                action: 'above',
                sibling: savedBelowSibling,
                ceiling,
                saveAboveSibling: null,
                saveBelowSibling: null,
            };
        }
    }

    if (screenShieldGroup && screenShieldGroup !== panelBox) {
        const shieldIdx = children.indexOf(screenShieldGroup);
        if (shieldIdx !== -1 && shieldIdx < limitIdx) {
            if (panelIdx === shieldIdx + 1)
                return noop(ceiling);
            return {
                action: 'above',
                sibling: screenShieldGroup,
                ceiling,
                saveAboveSibling: null,
                saveBelowSibling: null,
            };
        }
    }

    if (limitActor && panelIdx > limitIdx) {
        return {
            action: 'below',
            sibling: limitActor,
            ceiling,
            saveAboveSibling: null,
            saveBelowSibling: null,
        };
    }

    return noop(ceiling);
}

/**
 * Pure sizing helper for radial SDF icon auras so glows remain centered and
 * clear rounded container rims on docks and switcher slabs across HiDPI scales.
 */
export function computeIconAuraMetrics(iconSize, scaleFactor = 1, surface = 'dock') {
    const sf = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
    const size = Number.isFinite(iconSize) && iconSize > 0 ? iconSize : 48;
    const pxSize = size * sf;
    const k = pxSize / 48;
    if (surface === 'switcher-app' || surface === 'switcher-window') {
        return {
            diameter: Math.max(12, Math.round(pxSize * 0.80)),
            halo: Math.round(pxSize * 0.22),
            translationY: 0,
            fallbackDiameter: Math.max(8, Math.round(pxSize * 0.56)),
            fallbackSpread: Math.round(10 * sf),
        };
    }
    if (surface === 'grid') {
        return {
            diameter: Math.max(12, Math.round(pxSize * 0.85)),
            halo: Math.round(pxSize * 0.34),
            translationY: 0,
            fallbackDiameter: Math.max(8, Math.round(pxSize * 0.56)),
            fallbackSpread: Math.round(12 * k),
        };
    }
    return {
        diameter: Math.max(8, Math.round(pxSize * 0.78)),
        halo: Math.min(Math.round(11 * sf), Math.round(pxSize * 0.23 * k)),
        translationY: 0,
        fallbackDiameter: Math.max(4, Math.round(pxSize * 0.52)),
        fallbackSpread: Math.round(9 * k),
    };
}
