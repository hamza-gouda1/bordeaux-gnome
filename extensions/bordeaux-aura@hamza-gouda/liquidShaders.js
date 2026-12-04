// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
//
// Direct-stage GLSL fragment snippets for Bordeaux Atelier v3 liquid notches,
// metaball pours, floating Shell slabs, and SDF icon aura.

import {
    CARD_ACCENT_LUMINANCE_CAP,
    CARD_DARK_LUMINANCE_CAP,
    CARD_LIGHT_LUMINANCE_FLOOR,
    CARD_WAVE_COUNT,
    DARK_TEXT_LUMINANCE_CAP,
    HALO_REACH,
    LIGHT_TEXT_LUMINANCE_FLOOR,
    TEXT_INSET,
    WAVE_COUNT,
} from './liquidLogic.js';

const SHARED_GLSL_HELPERS = `float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float cloud(vec2 p) {
    return noise(p) * 0.65 + noise(p * 2.15 + 3.7) * 0.35;
}

float rounded_box(vec2 p, vec4 rect, float radius) {
    vec2 half_size = rect.zw * 0.5;
    float r = min(radius, min(half_size.x, half_size.y));
    vec2 q = abs(p - rect.xy - half_size) - half_size + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec2 rounded_box_grad(vec2 p, vec4 rect, float radius) {
    vec2 half_size = rect.zw * 0.5;
    float r = min(radius, min(half_size.x, half_size.y));
    vec2 rel = p - rect.xy - half_size;
    vec2 q = abs(rel) - half_size + r;
    vec2 g = max(q.x, q.y) > 0.0
        ? normalize(max(q, 0.0) + 1e-5)
        : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
    return vec2(rel.x < 0.0 ? -g.x : g.x, rel.y < 0.0 ? -g.y : g.y);
}

float apply_wave(vec4 wave, vec2 p, inout vec2 push) {
    if (wave.w <= 0.0)
        return 0.0;
    vec2 away = p - wave.xy;
    float reach = length(away);
    float band = exp(-abs(reach - wave.z * 520.0) / 20.0) *
        exp(-wave.z * 2.8) * wave.w;
    push += away / (reach + 1.0) * band * 34.0;
    return band;
}

vec3 fit_gamut(vec3 colour) {
    vec3 positive = max(colour, 0.0);
    return positive / max(1.0, max(positive.r, max(positive.g, positive.b)));
}

vec3 limit_luminance_max(vec3 safe, float cap) {
    float lum = dot(safe * safe, vec3(0.2126, 0.7152, 0.0722));
    return lum > cap ? safe * sqrt(cap / max(lum, 1e-4)) : safe;
}

vec3 limit_luminance_min(vec3 safe, float floorLum) {
    vec3 lin = clamp(safe, 0.0, 1.0);
    lin *= lin;
    float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
    if (lum >= floorLum)
        return safe;
    float t = clamp((floorLum - lum) / max(1.0 - lum, 1e-4), 0.0, 1.0);
    return sqrt(clamp(mix(lin, vec3(1.0), t), 0.0, 1.0));
}
`;

const WAVE_UNIFORMS = Array.from({length: WAVE_COUNT}, (_, i) =>
    `uniform float u_w${i}x, u_w${i}y, u_w${i}z, u_w${i}w;`).join('\n');

const APPLY_WAVES = Array.from({length: WAVE_COUNT}, (_, i) =>
    `ring += apply_wave(vec4(u_w${i}x, u_w${i}y, u_w${i}z, u_w${i}w), p, push);`).join('\n');

const CARD_WAVE_UNIFORMS = Array.from({length: CARD_WAVE_COUNT}, (_, i) =>
    `uniform float u_w${i}x, u_w${i}y, u_w${i}z, u_w${i}w;`).join('\n');

const CARD_APPLY_WAVES = Array.from({length: CARD_WAVE_COUNT}, (_, i) =>
    `ring += apply_wave(vec4(u_w${i}x, u_w${i}y, u_w${i}z, u_w${i}w), p, push);`).join('\n');

export const LIQUID_DECLARATIONS = `
uniform float u_size_x, u_size_y;
uniform float u_reach;
uniform float u_time;
uniform float u_motion;
uniform float u_gain;
uniform float u_opacity;
uniform float u_intensity;
uniform float u_is_light;
uniform float u_has_body;
uniform float u_has_waves;
uniform float u_notch_radius, u_body_radius;
uniform float u_clamp_l, u_clamp_r, u_clamp_t, u_clamp_b;
uniform float u_base_r, u_base_g, u_base_b;
uniform float u_deep_r, u_deep_g, u_deep_b;
uniform float u_vein_r, u_vein_g, u_vein_b;
uniform float u_key_r, u_key_g, u_key_b;
uniform float u_rim_r, u_rim_g, u_rim_b;
uniform float u_notch_x, u_notch_y, u_notch_w, u_notch_h;
uniform float u_body_x, u_body_y, u_body_w, u_body_h;
${WAVE_UNIFORMS}

${SHARED_GLSL_HELPERS}
float smooth_min(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
}

float liquid_sdf(vec2 p) {
    vec4 notch_r = vec4(u_notch_x, u_notch_y, u_notch_w, u_notch_h);
    float notch = rounded_box(p, notch_r, u_notch_radius);
    if (u_has_body < 0.5)
        return notch;
    vec4 body_r = vec4(u_body_x, u_body_y, u_body_w, u_body_h);
    float body = rounded_box(p, body_r, u_body_radius);
    body += sin(p.x * 0.023 + u_time * 2.1) * cos(p.y * 0.02 - u_time * 1.6) * (3.5 * u_motion);
    return smooth_min(notch, body, 1.0 + u_motion * 58.0);
}

vec3 liquid_flow(vec2 p, vec3 c_base, vec3 c_deep, vec3 c_vein) {
    vec2 q = p / 240.0;
    float t = u_time * 0.14;
    vec2 warp = vec2(noise(q + t), noise(q * 1.15 - t + 5.2));
    float light = cloud(q + 1.8 * warp);
    float vein = noise(q * 1.4 - 1.5 * warp + 8.4);
    vec3 col = mix(c_base, c_deep, smoothstep(0.32, 0.68, light) * 0.78);
    col = mix(col, c_vein, smoothstep(0.54, 0.76, vein) * 0.45);
    return col;
}
`;

export const LIQUID_FRAGMENT = `
vec2 u_size = vec2(u_size_x, u_size_y);
vec2 p = cogl_tex_coord_in[0].xy * u_size;
vec3 c_base = vec3(u_base_r, u_base_g, u_base_b);
vec3 c_deep = vec3(u_deep_r, u_deep_g, u_deep_b);
vec3 c_vein = vec3(u_vein_r, u_vein_g, u_vein_b);
vec3 c_key = vec3(u_key_r, u_key_g, u_key_b);
vec3 c_rim = vec3(u_rim_r, u_rim_g, u_rim_b);

vec2 push = vec2(0.0);
float ring = 0.0;
if (u_has_waves > 0.5) {
${APPLY_WAVES}
}

float d = liquid_sdf(p) - ring * 5.0;
if (d > u_reach) {
    cogl_color_out = vec4(0.0);
} else {
    vec3 colour = vec3(0.0);
    if (d < 1.2) {
        vec2 normal;
        if (u_has_body < 0.5) {
            normal = rounded_box_grad(p, vec4(u_notch_x, u_notch_y, u_notch_w, u_notch_h), u_notch_radius);
        } else {
            vec2 e = vec2(1.5, 0.0);
            normal = normalize(vec2(liquid_sdf(p + e.xy) - liquid_sdf(p - e.xy),
                                    liquid_sdf(p + e.yx) - liquid_sdf(p - e.yx)) + 1e-4);
        }
        float depth = min(d, 0.0);
        float edge = exp(depth / 3.8);
        float meniscus = exp(depth / 14.0);
        float active_mix = 0.55 + 0.45 * u_gain;
        vec3 flow_col = liquid_flow(p - push - normal * edge * 24.0, c_base, c_deep, c_vein);
        float key = pow(max(dot(normal, vec2(-0.552, -0.833)), 0.0), 2.2);
        float fill = pow(max(dot(normal, vec2(0.6, 0.8)), 0.0), 3.0);

        float text_mask = smoothstep(-1.5, -${TEXT_INSET.toFixed(1)}, d);
        if (u_is_light < 0.5) {
            colour = mix(c_base, flow_col, (0.36 + 0.48 * meniscus) * u_intensity * active_mix);
            colour += edge * (key * 0.54 * c_key + fill * 0.28 * c_rim + 0.045 * c_vein) * (0.65 + 0.35 * u_intensity);
            colour += ring * 0.45 * c_vein;
            colour = fit_gamut(colour);
            colour = mix(colour, limit_luminance_max(colour, ${DARK_TEXT_LUMINANCE_CAP.toFixed(4)}), text_mask);
        } else {
            colour = mix(c_base, flow_col, (0.20 + 0.34 * meniscus) * u_intensity * active_mix);
            colour = mix(colour, c_rim, edge * fill * 0.18 * u_intensity);
            colour += edge * (key * 0.42 * c_key + 0.03 * c_key);
            colour = mix(colour, c_vein, clamp(ring * 0.28, 0.0, 0.35));
            colour = fit_gamut(colour);
            colour = mix(colour, limit_luminance_min(colour, ${LIGHT_TEXT_LUMINANCE_FLOOR.toFixed(4)}), text_mask);
        }
    }

    if (d <= -0.8) {
        cogl_color_out = vec4(colour, 1.0) * u_opacity;
    } else {
        float cover = smoothstep(0.8, -0.8, d);
        float halo_reach = min(u_reach, ${HALO_REACH.toFixed(1)});
        float glow = exp(-max(d, 0.0) / 14.0) * (0.07 + 0.24 * u_gain) * u_intensity *
            (1.0 - smoothstep(halo_reach * 0.45, halo_reach, d));
        float lift = liquid_sdf(p - vec2(0.0, 10.0));
        float shade = exp(-max(lift, 0.0) / 18.0) * (u_is_light > 0.5 ? 0.14 : 0.36) *
            (1.0 - smoothstep(halo_reach * 0.45, halo_reach, lift));

        float fx = min(u_clamp_l > 0.5 ? 1.0 : smoothstep(0.0, 8.0, p.x),
                       u_clamp_r > 0.5 ? 1.0 : smoothstep(0.0, 8.0, u_size.x - p.x));
        float fy = min(u_clamp_t > 0.5 ? 1.0 : smoothstep(0.0, 8.0, p.y),
                       u_clamp_b > 0.5 ? 1.0 : smoothstep(0.0, 8.0, u_size.y - p.y));
        float inside = min(fx, fy);

        vec3 halo = (u_is_light > 0.5 ? c_rim * 0.25 : mix(c_deep, c_vein, 0.45)) * glow;
        cogl_color_out = vec4(colour * cover + halo * (1.0 - cover),
                              cover + (1.0 - cover) * max(glow * 0.5, shade));
        cogl_color_out *= mix(inside, 1.0, cover) * u_opacity;
    }
}
`;

export const CARD_LIQUID_DECLARATIONS = `
uniform float u_size_x, u_size_y;
uniform float u_radius;
uniform float u_seed_x, u_seed_y;
uniform float u_time;
uniform float u_hover;
uniform float u_checked;
uniform float u_kind;
uniform float u_opacity;
uniform float u_intensity;
uniform float u_is_light;
uniform float u_has_waves;
uniform float u_base_r, u_base_g, u_base_b;
uniform float u_deep_r, u_deep_g, u_deep_b;
uniform float u_vein_r, u_vein_g, u_vein_b;
uniform float u_key_r, u_key_g, u_key_b;
uniform float u_rim_r, u_rim_g, u_rim_b;
uniform float u_acc_r, u_acc_g, u_acc_b;
uniform float u_acchi_r, u_acchi_g, u_acchi_b;
${CARD_WAVE_UNIFORMS}

${SHARED_GLSL_HELPERS}
vec3 card_flow_fast(vec2 wp, vec3 c0, vec3 c1, vec3 c2, float time) {
    vec2 q = wp / 160.0;
    float t = time * 0.14;
    vec2 warp = vec2(noise(q + t), noise(q * 1.15 - t + 4.3));
    float f1 = noise(q + 1.7 * warp);
    float f2 = noise(q * 1.4 - 1.3 * warp + 7.1);
    vec3 col = mix(c0, c1, smoothstep(0.30, 0.72, f1) * 0.76);
    col = mix(col, c2, smoothstep(0.50, 0.78, f2) * 0.42);
    return col;
}
`;

export const CARD_LIQUID_FRAGMENT = `
vec2 u_size = vec2(u_size_x, u_size_y);
vec2 p = cogl_tex_coord_in[0].xy * u_size;
vec4 rbox = vec4(0.5, 0.5, max(u_size.x - 1.0, 1.0), max(u_size.y - 1.0, 1.0));
float d = rounded_box(p, rbox, u_radius);
float cover = smoothstep(0.75, -0.75, d);
if (cover <= 0.001) {
    cogl_color_out = vec4(0.0);
} else {
    vec3 c_base = vec3(u_base_r, u_base_g, u_base_b);
    vec3 c_deep = vec3(u_deep_r, u_deep_g, u_deep_b);
    vec3 c_vein = vec3(u_vein_r, u_vein_g, u_vein_b);
    vec3 c_key = vec3(u_key_r, u_key_g, u_key_b);
    vec3 c_rim = vec3(u_rim_r, u_rim_g, u_rim_b);
    vec3 c_acc = vec3(u_acc_r, u_acc_g, u_acc_b);
    vec3 c_acchi = vec3(u_acchi_r, u_acchi_g, u_acchi_b);

    vec2 push = vec2(0.0);
    float ring = 0.0;
    if (u_has_waves > 0.5) {
${CARD_APPLY_WAVES}
    }

    vec2 normal = rounded_box_grad(p, rbox, u_radius);
    float depth = min(d, 0.0);
    float rim = exp(depth / 1.9);
    float meniscus = exp(depth / 11.0);
    float vgrad = clamp(1.0 - p.y / max(u_size.y, 1.0), 0.0, 1.0);
    float top_sheen = pow(vgrad, 2.2);

    vec2 wp = p + vec2(u_seed_x, u_seed_y) - push - normal * rim * 12.0;
    float key_l = pow(max(dot(normal, vec2(-0.42, -0.907)), 0.0), 1.9);
    float fill_l = pow(max(dot(normal, vec2(0.48, 0.877)), 0.0), 2.4);
    float text_mask = smoothstep(-1.5, -4.0, d);

    vec3 glass_col = vec3(0.0);
    float glass_alpha = 0.0;
    if (u_kind > 0.5 || u_checked < 0.995) {
        if (u_kind > 0.5) {
            if (u_is_light < 0.5) {
                vec3 well_base = mix(c_base * 0.72, c_deep * 0.28, 0.35);
                vec3 flow_well = card_flow_fast(wp, well_base, c_deep * 0.65, c_vein * 0.45, u_time);
                glass_col = mix(well_base, flow_well, (0.28 + 0.35 * meniscus) * u_intensity);
                glass_col += top_sheen * (-0.04) + rim * (fill_l * 0.24 * c_rim + key_l * 0.08 * c_key + 0.045 * c_rim);
                glass_alpha = 0.52;
            } else {
                vec3 well_base = mix(c_base, c_deep, 0.42);
                vec3 flow_well = card_flow_fast(wp, well_base, c_deep, c_vein * 0.65, u_time);
                glass_col = mix(well_base, flow_well, (0.25 + 0.30 * meniscus) * u_intensity);
                glass_col = mix(glass_col, c_rim * 0.65, rim * key_l * 0.14);
                glass_col += rim * (fill_l * 0.28 * c_key + 0.04 * c_key);
                glass_alpha = 0.56;
            }
        } else if (u_is_light < 0.5) {
            vec3 raised_base = mix(c_base, c_deep, 0.22);
            vec3 raised_vein = mix(c_vein, c_rim, 0.18);
            vec3 flow_idle = card_flow_fast(wp, raised_base, c_deep, raised_vein, u_time);
            glass_col = mix(raised_base, flow_idle, (0.34 + 0.42 * meniscus + 0.16 * u_hover) * u_intensity);
            glass_col += top_sheen * (0.045 + 0.04 * u_hover) * mix(c_key, c_vein, 0.30);
            glass_col += rim * ((key_l * (0.34 + 0.18 * u_hover) * c_key) + (fill_l * 0.18 * c_rim) + 0.065 * c_rim);
            glass_col = mix(glass_col, limit_luminance_max(fit_gamut(glass_col), ${CARD_DARK_LUMINANCE_CAP.toFixed(4)}), text_mask);
            glass_alpha = mix(0.64, 0.78, u_hover);
        } else {
            vec3 raised_base = mix(c_base, vec3(1.0), 0.35);
            vec3 flow_idle = card_flow_fast(wp, raised_base, c_deep, c_vein, u_time);
            glass_col = mix(raised_base, flow_idle, (0.22 + 0.28 * meniscus + 0.12 * u_hover) * u_intensity);
            glass_col += top_sheen * (0.09 + 0.06 * u_hover) * c_key;
            glass_col = mix(glass_col, c_rim * 0.85, rim * (0.22 + fill_l * 0.18));
            glass_col += rim * key_l * (0.36 + 0.16 * u_hover) * c_key;
            glass_col = mix(glass_col, limit_luminance_min(fit_gamut(glass_col), ${CARD_LIGHT_LUMINANCE_FLOOR.toFixed(4)}), text_mask);
            glass_alpha = mix(0.68, 0.82, u_hover);
        }
    }

    vec3 ruby_col = vec3(0.0);
    float ruby_alpha = 0.0;
    if (u_kind < 0.5 && u_checked > 0.005) {
        vec3 ruby_deep = c_acc * 0.78;
        vec3 ruby_flow = card_flow_fast(wp, ruby_deep, c_acc, c_acchi, u_time);
        ruby_col = mix(c_acc, ruby_flow, (0.42 + 0.42 * meniscus + 0.16 * u_hover) * u_intensity);
        ruby_col += top_sheen * (0.10 + 0.05 * u_hover) * mix(c_key, c_acchi, 0.35);
        ruby_col += rim * (key_l * (0.44 + 0.18 * u_hover) * mix(c_key, vec3(1.0), 0.25) + fill_l * 0.22 * c_acchi + 0.08 * c_acchi);
        ruby_col = mix(ruby_col, limit_luminance_max(fit_gamut(ruby_col), ${CARD_ACCENT_LUMINANCE_CAP.toFixed(4)}), text_mask);
        ruby_alpha = mix(0.88, 0.95, u_hover);
    }

    float checked_blend = u_kind > 0.5 ? 0.0 : clamp(u_checked, 0.0, 1.0);
    vec3 colour = mix(glass_col, ruby_col, checked_blend);
    colour += ring * 0.42 * mix(c_key, c_acchi, 0.45);
    colour = fit_gamut(colour);
    float card_alpha = mix(glass_alpha, ruby_alpha, checked_blend);
    float a = clamp(card_alpha * cover * u_opacity, 0.0, 1.0);
    cogl_color_out = vec4(colour * a, a);
}
`;

export const AURA_DECLARATIONS = `
uniform float u_size_x, u_size_y;
uniform float u_r, u_g, u_b, u_alpha, u_spread, u_opacity;
`;

export const AURA_FRAGMENT = `
vec2 u_size = vec2(u_size_x, u_size_y);
vec2 p = cogl_tex_coord_in[0].xy * u_size;
vec2 center = u_size * 0.5;
float radius = max(1.0, min(u_size.x, u_size.y) * 0.5);
float dist = length(p - center) / radius;
if (dist >= 1.0) {
    cogl_color_out = vec4(0.0);
} else {
    float core = exp(-dist * dist * max(2.2, 4.2 - u_spread * 1.4));
    float edge_fade = 1.0 - smoothstep(0.65, 1.0, dist);
    float a = clamp(core * edge_fade * u_alpha * u_opacity, 0.0, 1.0);
    cogl_color_out = vec4(u_r, u_g, u_b, 1.0) * a;
}
`;
