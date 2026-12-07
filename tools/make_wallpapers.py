#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Procedural wallpaper generator for the Bordeaux themes (Hallmark direction).

Motif, "Drape": broad satin folds sweeping diagonally across the frame, lit
from the upper left, with the light pooled right of centre and the upper-left
(dock, top bar) kept calm and dark.
Height field from warped sine sums -> normal map -> diffuse + anisotropic
sheen + specular, mapped through a per-variant tone ramp, then grain and
TPDF dither so there is no banding.

Deterministic: the same --seed always gives the same pixels. Colours come from
PIGMENTS below, not from the UI tokens. Needs only Pillow and numpy.

  tools/make_wallpapers.py                      # all variants -> wallpapers/
  tools/make_wallpapers.py --variant Bordeaux --seed 7 --out /tmp/wp
  tools/make_wallpapers.py --variant Bordeaux --preview 1280x800 --out /tmp/wp
"""
import argparse
import sys
import tomllib
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
F = np.float32
MAX_BYTES = 1_500_000            # cap for the 3840x2400 JPEG

# The art keeps its own pigments. The UI palette cannot feed it: lifting bg-0 to
# charcoal for window surfaces would grey out the shadows between the folds.
PIGMENTS = {
    "Bordeaux": {
        "bg-0": "#0E0B0C", "bg-1": "#151112", "accent": "#8E2A44",
        "accent-hi": "#A8354F", "gold": "#C9AE86", "fg-0": "#EEE7E4",
    },
    "Oxblood-Noir": {
        "bg-0": "#0A0909", "bg-1": "#141011", "accent": "#A3283A",
        "accent-hi": "#B83348", "gold": "#C6A06E", "fg-0": "#ECE6E4",
    },
    "Merlot-Day": {
        "bg-0": "#E8DFD3", "bg-1": "#F8F4EE", "accent": "#7A1C34",
        "accent-hi": "#8E2A44", "gold": "#936E38", "fg-0": "#2B1A1E",
    },
}
# Dark exposure per collection. Broad lit planes reach the top of the tone ramp far
# more often than the drape does, which pushed them out of wine and into coral.
EXPOSURE = {"cannocchiale": 0.66, "scarpa": 0.60}


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], F) / 255.0


def lin(c):                      # sRGB -> linear, so blends and light are physical
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(F)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055).astype(F)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def ramp(t, stops):
    """Piecewise-linear colour ramp; t is (h, w) in [0, 1], stops [(pos, rgb)]."""
    t = np.clip(t, 0, 1)
    out = np.empty(t.shape + (3,), F)
    for c in range(3):
        out[..., c] = np.interp(t, [p for p, _ in stops], [col[c] for _, col in stops])
    return out


# --------------------------------------------------------------------------
# Per-variant look. Everything is derived from PIGMENTS.
# --------------------------------------------------------------------------
def look(pal, name, dark):
    bg, acc, hi = hex_rgb(pal["bg-0"]), hex_rgb(pal["accent"]), hex_rgb(pal["accent-hi"])
    gold, fg = hex_rgb(pal["gold"]), hex_rgb(pal["fg-0"])
    grey = lambda c, k: mix(c, np.full(3, c.mean(), F), k)
    lin_stops = lambda s: [(p, lin(c)) for p, c in s]
    if name == "Oxblood-Noir":   # obsidian-oxblood atelier drape, cooler carbon key
        stops = lin_stops([(0.00, bg * 0.50),
                           (0.24, mix(bg, grey(acc, 0.42), 0.28)),
                           (0.52, mix(bg, grey(acc, 0.20), 0.72)),
                           (0.78, mix(acc, grey(hi, 0.25), 0.45)),
                           (1.00, mix(hi, fg, 0.24) * 1.12)])
        return dict(stops=stops, spec=lin(mix(hi, fg, 0.55)), spec_k=0.38,
                    sheen=lin(mix(acc, gold, 0.16)), sheen_k=0.22,
                    pool=0.92, floor=0.18, grain=0.0062)
    if dark:                     # Bordeaux, Quiet Wine
        stops = lin_stops([(0.00, bg * 0.55),
                           (0.24, mix(bg, acc, 0.40) * 0.90),
                           (0.52, acc * 1.04),
                           (0.78, hi * 1.16),
                           (1.00, mix(hi, gold, 0.28) * 1.38)])
        return dict(stops=stops, spec=lin(mix(hi, fg, 0.45)), spec_k=0.46,
                    sheen=lin(mix(hi, gold, 0.22)), sheen_k=0.30,
                    pool=1.0, floor=0.22, grain=0.0068)
    # Merlot-Day: sunlit travertine satin with merlot in the fold troughs
    b1 = hex_rgb(pal["bg-1"])
    warm_white = hex_rgb("#FFFBF8")
    stops = lin_stops([(0.00, mix(bg * 0.52, acc, 0.50)),
                       (0.24, mix(bg * 0.80, acc, 0.24)),
                       (0.50, mix(bg * 0.95, acc, 0.08)),
                       (0.76, bg),
                       (1.00, mix(b1, warm_white, 0.55))])
    return dict(stops=stops, spec=lin(warm_white), spec_k=0.28,
                sheen=lin(mix(b1, gold, 0.22)), sheen_k=0.12,
                pool=1.0, floor=0.44, grain=0.0052)


# --------------------------------------------------------------------------
def drape(w, h, seed):
    """Return (height, fold-axis coordinate) in unit space (frame height = 1)."""
    r = np.random.default_rng(seed)
    p = r.uniform(-0.25, 0.25, 6).astype(F)          # small, seed-driven phase drift
    yy, xx = np.mgrid[0:h, 0:w].astype(F)
    x, y = xx / F(h), yy / F(h)
    del xx, yy
    a = np.deg2rad(-30.0)
    u = (x * np.cos(a) - y * np.sin(a)).astype(F)    # along the folds
    v = (x * np.sin(a) + y * np.cos(a)).astype(F)    # across the folds
    # the cloth twists: across-fold coordinate warped by the along-fold one
    vv = v + 0.085 * np.sin(u * 2.2 + 0.7 + p[0]) + 0.040 * np.sin(u * 4.1 - v * 2.0 + 1.9 + p[1])
    ph = vv * 8.6 + 0.70 * np.sin(u * 1.6 + 0.2 + p[2])
    # asymmetric fold profile: soft bulge, tighter crease
    hgt = (np.sin(ph) + 0.30 * np.sin(2 * ph + 0.9)) * 0.62
    hgt += np.sin(vv * 2.3 - u * 0.9 + 1.0 + p[3]) * 0.80          # broad swell
    hgt += np.sin(vv * 15.0 + u * 2.6 + 0.4 + p[4]) * 0.045        # fine ripple
    return x, y, hgt.astype(F), ph.astype(F)


def render(pal, name, dark, w, h, seed, plain=False):
    L = look(pal, name, dark)
    x, y, hgt, ph = drape(w, h, seed)
    px = F(1.0 / h)                                  # unit size of one pixel

    # normals from the height field (unit-space slope)
    gy, gx = np.gradient(hgt)
    k = F(0.36) / px
    gx *= -k
    gy *= -k
    inv = 1.0 / np.sqrt(gx * gx + gy * gy + 1.0)
    nx, ny, nz = gx * inv, gy * inv, inv
    del gx, gy, inv

    Ld = np.array([-0.50, -0.62, 0.60], F); Ld /= np.linalg.norm(Ld)
    Hv = Ld + np.array([0, 0, 1], F); Hv /= np.linalg.norm(Hv)
    ndl = np.clip(nx * Ld[0] + ny * Ld[1] + nz * Ld[2], 0, 1)
    ndh = np.clip(nx * Hv[0] + ny * Hv[1] + nz * Hv[2], 0, 1)
    del nx, ny, nz

    # where the light lands: aspect-normalized pool right of centre, calm upper left
    aspect = F(w / h)
    cx = F(0.675) * aspect
    pool = np.exp(-((x - cx) ** 2 / (0.3125 * aspect) + (y - 0.60) ** 2 / 0.34)).astype(F)
    calm = smoothstep(0.0, 1.0, np.hypot(x * (0.9 * 1.6 / aspect), y * 1.1) / 0.95)
    lightmap = (L["floor"] + (1 - L["floor"]) * pool * L["pool"]) * (0.55 + 0.45 * calm)
    occl = 0.62 + 0.38 * smoothstep(-1.6, 1.4, hgt)  # valleys sit deeper

    tone = (0.10 + 0.90 * ndl ** 1.35) * occl * lightmap
    if not dark:
        tone = 0.24 + 0.76 * tone / 0.72
    tone = np.clip(tone * 1.08, 0, 1)
    img = ramp(tone, L["stops"])
    del tone, occl

    sheen = (ndh ** 5) * pool
    spec = (ndh ** 48) * pool
    img += sheen[..., None] * L["sheen"] * L["sheen_k"]
    img += spec[..., None] * L["spec"] * L["spec_k"]
    del sheen, spec, ndh, ndl
    return postprocess(img, x, y, dark, L, seed, plain=plain, aspect=aspect)

def postprocess(img, x, y, dark, L, seed, plain=False, aspect=F(1.6)):
    """Apply dark vignette, edge-padded film grain, and TPDF dither."""
    h, w = img.shape[:2]
    if dark:
        vx = (x - 0.53 * aspect) / (0.625 * aspect)
        vig = 1 - 0.30 * smoothstep(0.35, 1.05, np.hypot(vx, (y - 0.55) / 0.75))
        img *= vig[..., None]
    out = srgb(img)
    rng = np.random.default_rng(seed + 1)
    g1 = rng.standard_normal((h, w)).astype(F)
    gp = np.pad(g1, ((1, 0), (1, 0)), mode="edge")
    g1 = (gp[1:, 1:] + 0.6 * gp[:-1, 1:] + 0.6 * gp[1:, :-1]) / 1.39
    out += (g1 * (L["grain"] * (0.5 if plain else 1.0)))[..., None]
    tp = (rng.random((h, w), F) - rng.random((h, w), F)) / 255.0
    out += tp[..., None]
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB")


def render_cannocchiale(pal, name, dark, w, h, seed):
    """Giulia Quadrifoglio inspired twin concentric brushed instrument dials."""
    L = look(pal, name, dark)
    yy, xx = np.mgrid[0:h, 0:w].astype(F)
    x, y = xx / F(h), yy / F(h)
    aspect = F(w / h)
    del xx, yy

    c1x, c1y = F(0.62) * aspect, F(0.54)
    c2x, c2y = F(0.86) * aspect, F(0.50)
    dx1, dy1 = x - c1x, y - c1y
    r1 = np.hypot(dx1, dy1)
    th1 = np.arctan2(dy1, dx1)
    dx2, dy2 = x - c2x, y - c2y
    r2 = np.hypot(dx2, dy2)

    # Concentric sculpted bezel crowns + fine lathe brushed grooves
    ridge1 = np.exp(-((r1 - 0.30) ** 2) / 0.0022) + 0.72 * np.exp(-((r1 - 0.45) ** 2) / 0.0036)
    ridge2 = 0.68 * np.exp(-((r2 - 0.24) ** 2) / 0.0020)
    grooves = 0.045 * np.sin(r1 * 185.0) * smoothstep(0.08, 0.55, r1)
    hgt = ridge1 * 0.95 + ridge2 * 0.75 + grooves

    gy, gx = np.gradient(hgt)
    k = F(0.32 * h)
    nx, ny = -gx * k, -gy * k
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + 1.0)
    nx, ny, nz = nx * inv, ny * inv, inv
    Ld = np.array([-0.52, -0.60, 0.61], F); Ld /= np.linalg.norm(Ld)
    ndl = np.clip(nx * Ld[0] + ny * Ld[1] + nz * Ld[2], 0, 1)

    # Brushed anisotropic metallic highlight along diagonal azimuth + calm upper-left
    aniso = (np.cos(th1 * 2.0 + 0.8) ** 2) * smoothstep(0.12, 0.48, r1) * (1.0 - smoothstep(0.48, 0.78, r1))
    calm = smoothstep(0.0, 1.0, np.hypot(x * (0.9 * 1.6 / aspect), y * 1.1) / 0.95)
    tone = np.clip((0.18 + 0.66 * (ndl ** 1.3) + 0.20 * hgt + 0.16 * aniso) * (0.58 + 0.42 * calm), 0, 1)
    if dark:
        tone *= EXPOSURE["cannocchiale"]
    else:
        tone = np.clip(0.32 + 0.68 * tone, 0, 1)
    img = ramp(tone, L["stops"])

    # Delicate chamfered champagne instrument arc along upper crest
    gold = lin(hex_rgb(pal["gold"] if dark else pal["accent"]))
    arc_band = np.exp(-((r1 - 0.375) ** 2) / 0.000018)
    ticks = np.clip(np.cos(th1 * 24.0) * 6.0 - 4.4, 0.0, 1.0)
    arc_mask = smoothstep(-2.5, -2.1, th1) * (1.0 - smoothstep(0.35, 0.65, th1))
    img += (arc_band * ticks * arc_mask * 0.42)[..., None] * gold

    return postprocess(img, x, y, dark, L, seed + 10, aspect=aspect)


def render_scarpa(pal, name, dark, w, h, seed):
    """Carlo Scarpa inspired stepped architectural terraces and sunlit chiaroscuro."""
    L = look(pal, name, dark)
    yy, xx = np.mgrid[0:h, 0:w].astype(F)
    x, y = xx / F(h), yy / F(h)
    aspect = F(w / h)
    del xx, yy

    a = np.deg2rad(-24.0)
    u = x * np.cos(a) - y * np.sin(a)
    v = x * np.sin(a) + y * np.cos(a)

    # Stepped Venetian plaster planes with chamfered lip transitions
    steps = F(0.0)
    for pos, height, width in ((-0.15, 0.25, 0.035), (0.22, 0.45, 0.028), (0.62, 0.68, 0.024), (1.02, 0.88, 0.032)):
        steps += height * smoothstep(pos - width, pos + width, u)
    cross = 0.22 * smoothstep(0.30, 0.55, v) * (1.0 - smoothstep(0.75, 1.05, v))
    hgt = steps + cross

    gy, gx = np.gradient(hgt)
    k = F(0.45 * h)
    nx, ny = -gx * k, -gy * k
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + 1.0)
    nx, ny, nz = nx * inv, ny * inv, inv
    Ld = np.array([-0.55, -0.58, 0.60], F); Ld /= np.linalg.norm(Ld)
    ndl = np.clip(nx * Ld[0] + ny * Ld[1] + nz * Ld[2], 0, 1)

    shaft = np.exp(-((v - 0.58 - 0.14 * u) ** 2) / 0.18) * smoothstep(0.15, 0.75, x)
    calm = smoothstep(0.0, 1.0, np.hypot(x * (0.9 * 1.6 / aspect), y * 1.1) / 0.95)
    tone = np.clip((0.20 + 0.58 * (ndl ** 1.2) + 0.24 * hgt) * (0.56 + 0.44 * calm) * (0.72 + 0.36 * shaft), 0, 1)
    if dark:
        tone *= EXPOSURE["scarpa"]
    else:
        tone = np.clip(0.30 + 0.70 * tone, 0, 1)
    img = ramp(tone, L["stops"])

    # Scarpa brass/champagne architectural hairline seam
    seam = np.exp(-((u - 0.62) ** 2) / 0.000015) * (0.35 + 0.65 * shaft)
    img += (seam * 0.45)[..., None] * lin(hex_rgb(pal["gold"] if dark else pal["accent"]))

    L_plaster = dict(L, grain=L["grain"] * 1.25)
    return postprocess(img, x, y, dark, L_plaster, seed + 20, aspect=aspect)


def render_dawn_dusk(bordeaux_pal, merlot_pal, mode, w, h, seed):
    """Warm Dawn (rose-champagne) and Dusk (amber-merlot) dynamic slideshow stills."""
    if mode == "dawn":
        # Rose the shadows: wine-black plus ivory alone averages out to a grey-green taupe.
        bg = mix(hex_rgb(bordeaux_pal["bg-1"]), hex_rgb(merlot_pal["bg-0"]), 0.42)
        bg = mix(bg, hex_rgb(bordeaux_pal["accent-hi"]), 0.30)
        acc = mix(hex_rgb(bordeaux_pal["accent"]), hex_rgb(bordeaux_pal["gold"]), 0.35)
        crest = mix(hex_rgb(bordeaux_pal["gold"]), hex_rgb("#F7E5DA"), 0.50)
        stops = [(p, lin(c)) for p, c in (
            (0.00, bg * 0.68), (0.28, mix(bg, acc, 0.38)),
            (0.60, mix(acc, crest, 0.40)), (1.00, crest),
        )]
        L = dict(stops=stops, spec=lin(crest), spec_k=0.38, sheen=lin(crest), sheen_k=0.22,
                 pool=1.0, floor=0.32, grain=0.006)
        dark = False
    else:
        bg = hex_rgb(bordeaux_pal["bg-0"])
        acc = hex_rgb(bordeaux_pal["accent"])
        ember = mix(hex_rgb(bordeaux_pal["accent-hi"]), hex_rgb(bordeaux_pal["gold"]), 0.45)
        stops = [(p, lin(c)) for p, c in (
            (0.00, bg * 0.55), (0.30, mix(bg, acc, 0.48)),
            (0.62, acc * 1.05), (1.00, ember * 1.28),
        )]
        L = dict(stops=stops, spec=lin(ember), spec_k=0.44, sheen=lin(ember), sheen_k=0.28,
                 pool=1.0, floor=0.22, grain=0.0065)
        dark = True

    x, y, hgt, _ph = drape(w, h, seed)
    px = F(1.0 / h)
    gy, gx = np.gradient(hgt)
    k = F(0.36) / px
    nx, ny = -gx * k, -gy * k
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + 1.0)
    nx, ny, nz = nx * inv, ny * inv, inv
    Ld = np.array([-0.50, -0.62, 0.60], F); Ld /= np.linalg.norm(Ld)
    Hv = Ld + np.array([0, 0, 1], F); Hv /= np.linalg.norm(Hv)
    ndl = np.clip(nx * Ld[0] + ny * Ld[1] + nz * Ld[2], 0, 1)
    ndh = np.clip(nx * Hv[0] + ny * Hv[1] + nz * Hv[2], 0, 1)
    aspect = F(w / h)
    cx = F(0.675) * aspect
    pool = np.exp(-((x - cx) ** 2 / (0.3125 * aspect) + (y - 0.60) ** 2 / 0.34)).astype(F)
    calm = smoothstep(0.0, 1.0, np.hypot(x * (0.9 * 1.6 / aspect), y * 1.1) / 0.95)
    lightmap = (L["floor"] + (1 - L["floor"]) * pool * L["pool"]) * (0.55 + 0.45 * calm)
    occl = 0.62 + 0.38 * smoothstep(-1.6, 1.4, hgt)
    tone = np.clip((0.10 + 0.90 * ndl ** 1.35) * occl * lightmap * 1.08, 0, 1)
    img = ramp(tone, L["stops"])
    img += ((ndh ** 5) * pool)[..., None] * L["sheen"] * L["sheen_k"]
    img += ((ndh ** 48) * pool)[..., None] * L["spec"] * L["spec_k"]
    return postprocess(img, x, y, dark, L, seed, aspect=aspect)


def render_dynamic_xml():
    """Return 86400s 24-hour GNOME slideshow template using ${BG_DIR}."""
    segments = [
        ("Oxblood-Noir.jpg", 19800.0, "Bordeaux-Dawn.jpg", 3600.0),
        ("Bordeaux-Dawn.jpg", 9000.0, "Merlot-Day.jpg", 3600.0),
        ("Merlot-Day.jpg", 23400.0, "Bordeaux-Dusk.jpg", 3600.0),
        ("Bordeaux-Dusk.jpg", 7200.0, "Bordeaux.jpg", 3600.0),
        ("Bordeaux.jpg", 10800.0, "Oxblood-Noir.jpg", 1800.0),
    ]
    lines = [
        "<background>",
        "  <starttime>",
        "    <year>2026</year><month>01</month><day>01</day>",
        "    <hour>00</hour><minute>00</minute><second>00</second>",
        "  </starttime>",
    ]
    for src, stay_s, dst, trans_s in segments:
        lines.extend([
            "  <static>",
            f"    <duration>{stay_s:.1f}</duration>",
            f"    <file>${{BG_DIR}}/{src}</file>",
            "  </static>",
            '  <transition type="overlay">',
            f"    <duration>{trans_s:.1f}</duration>",
            f"    <from>${{BG_DIR}}/{src}</from>",
            f"    <to>${{BG_DIR}}/{dst}</to>",
            "  </transition>",
        ])
    lines.append("</background>")
    return "\n".join(lines) + "\n"


def render_dynamic_properties_xml():
    return "\n".join([
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE wallpapers SYSTEM "gnome-wp-list.dtd">',
        "<wallpapers>",
        '  <wallpaper deleted="false">',
        "    <name>Bordeaux Atelier (24-Hour Dynamic)</name>",
        "    <filename>${BG_DIR}/bordeaux-24h.xml</filename>",
        "    <filename-dark>${BG_DIR}/bordeaux-24h.xml</filename-dark>",
        "    <options>zoom</options>",
        "  </wallpaper>",
        "</wallpapers>",
        "",
    ])


def write_dynamic_xml(dyn_dir):
    """Emit 86400s 24-hour GNOME slideshow templates using ${BG_DIR}."""
    (dyn_dir / "bordeaux-24h.xml.tmpl").write_text(render_dynamic_xml(), encoding="utf-8")
    (dyn_dir / "bordeaux-24h-properties.xml.tmpl").write_text(render_dynamic_properties_xml(), encoding="utf-8")


def check_wallpapers(out_dir, variants):
    problems = []
    expected = []
    for n, v in variants.items():
        expected.append((out_dir / f"{n}.jpg", (3840, 2400)))
        expected.append((out_dir / f"{n}-1080p.jpg", (1920, 1080)))
        if v["scheme"] == "dark":
            expected.append((out_dir / "grub" / f"{n}.png", (1920, 1080)))
        expected.append((out_dir / "collections" / f"Cannocchiale-{n}.jpg", (2560, 1600)))
        expected.append((out_dir / "collections" / f"Scarpa-{n}.jpg", (2560, 1600)))
    expected.append((out_dir / "dynamic" / "Bordeaux-Dawn.jpg", (3840, 2400)))
    expected.append((out_dir / "dynamic" / "Bordeaux-Dusk.jpg", (3840, 2400)))

    for path, want_size in expected:
        if not path.is_file():
            problems.append(f"missing wallpaper: {path}")
            continue
        with Image.open(path) as im:
            want_modes = ("RGB", "P") if path.parent.name == "grub" else ("RGB",)
            if im.size != want_size or im.mode not in want_modes:
                problems.append(f"{path.name}: got {im.size} {im.mode}, want {want_size} {'/'.join(want_modes)}")

    dyn = out_dir / "dynamic"
    tmpl = dyn / "bordeaux-24h.xml.tmpl"
    ptmpl = dyn / "bordeaux-24h-properties.xml.tmpl"
    if not tmpl.is_file() or tmpl.read_text(encoding="utf-8") != render_dynamic_xml():
        problems.append("wallpapers/dynamic/bordeaux-24h.xml.tmpl is missing or stale")
    else:
        tree = ET.fromstring(tmpl.read_text(encoding="utf-8"))
        total = sum(float(el.text) for el in tree.findall(".//duration"))
        if abs(total - 86400.0) > 1e-3:
            problems.append(f"bordeaux-24h.xml.tmpl durations sum to {total}, expected 86400.0")
    if not ptmpl.is_file() or ptmpl.read_text(encoding="utf-8") != render_dynamic_properties_xml():
        problems.append("wallpapers/dynamic/bordeaux-24h-properties.xml.tmpl is missing or stale")
    return problems, len(expected)


def save_jpeg(im, path, quality, cap=None):
    q = quality
    while True:
        im.save(path, quality=q, subsampling=0, optimize=True, progressive=True)
        if cap is None or path.stat().st_size <= cap or q <= 70:
            return q
        q -= 2


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--variant", help="variant name (default: all)")
    ap.add_argument("--collection", default="drape",
                    choices=("drape", "cannocchiale", "scarpa", "dynamic", "all"),
                    help="which wallpaper collection(s) to render")
    ap.add_argument("--seed", type=int, default=20)
    ap.add_argument("--out", type=Path, default=ROOT / "wallpapers")
    ap.add_argument("--quality", type=int, default=92)
    ap.add_argument("--preview", metavar="WxH", help="render one PNG at this size only")
    ap.add_argument("--check", action="store_true", help="verify committed wallpapers and XML templates")
    a = ap.parse_args()
    if not (1 <= a.quality <= 100):
        ap.error("--quality must be between 1 and 100")
    preview_size = None
    if a.preview:
        m = re.fullmatch(r"([1-9][0-9]*)x([1-9][0-9]*)", a.preview.strip().lower())
        if not m or int(m[1]) > 8192 or int(m[2]) > 8192:
            ap.error("--preview must be WxH with positive dimensions <= 8192")
        preview_size = (int(m[1]), int(m[2]))

    with open(ROOT / "tokens" / "tokens.toml", "rb") as fh:
        variants = tomllib.load(fh)["variant"]
    if a.check:
        problems, n_files = check_wallpapers(a.out, variants)
        if problems:
            print("wallpaper check failed:", *problems, sep="\n  ", file=sys.stderr)
            sys.exit(1)
        print(f"{n_files} wallpapers and 2 dynamic XML templates valid")
        return
    names = [a.variant] if a.variant else list(variants)
    for n in names:
        if n not in variants:
            ap.error(f"unknown variant {n!r}; have {', '.join(variants)}")
    a.out.mkdir(parents=True, exist_ok=True)
    cols = {"drape", "cannocchiale", "scarpa", "dynamic"} if a.collection == "all" else {a.collection}

    for n in names:
        v = variants[n]
        dark = v["scheme"] == "dark"
        pal = PIGMENTS[n]
        if preview_size is not None:
            w, h = preview_size
            p = a.out / f"{n}-preview.png"
            render(pal, n, dark, w, h, a.seed).save(p)
            print(p)
            continue
        if "drape" in cols:
            for (w, h, name, cap) in ((3840, 2400, f"{n}.jpg", MAX_BYTES),
                                      (1920, 1080, f"{n}-1080p.jpg", None)):
                p = a.out / name
                q = save_jpeg(render(pal, n, dark, w, h, a.seed), p, a.quality, cap)
                print(p, p.stat().st_size // 1024, "KB", f"q{q}")
            if dark:   # GRUB: 1920x1080 dark atelier drape, gentler grain (8-bit palette PNG)
                (a.out / "grub").mkdir(exist_ok=True)
                p = a.out / "grub" / f"{n}.png"
                im_grub = render(pal, n, dark, 1920, 1080, a.seed, plain=True)
                im_grub.quantize(
                    colors=256,
                    method=Image.Quantize.FASTOCTREE,
                    dither=Image.Dither.FLOYDSTEINBERG,
                ).save(p, optimize=True, compress_level=9)
                print(p, p.stat().st_size // 1024, "KB")
        if "cannocchiale" in cols:
            cdir = a.out / "collections"
            cdir.mkdir(exist_ok=True)
            p = cdir / f"Cannocchiale-{n}.jpg"
            q = save_jpeg(render_cannocchiale(pal, n, dark, 2560, 1600, a.seed), p, a.quality, 600_000)
            print(p, p.stat().st_size // 1024, "KB", f"q{q}")
        if "scarpa" in cols:
            cdir = a.out / "collections"
            cdir.mkdir(exist_ok=True)
            p = cdir / f"Scarpa-{n}.jpg"
            q = save_jpeg(render_scarpa(pal, n, dark, 2560, 1600, a.seed), p, a.quality, 600_000)
            print(p, p.stat().st_size // 1024, "KB", f"q{q}")

    if "dynamic" in cols and not a.preview:
        dyn = a.out / "dynamic"
        dyn.mkdir(exist_ok=True)
        bp, mp = PIGMENTS["Bordeaux"], PIGMENTS["Merlot-Day"]
        for mode, fname in (("dawn", "Bordeaux-Dawn.jpg"), ("dusk", "Bordeaux-Dusk.jpg")):
            p = dyn / fname
            q = save_jpeg(render_dawn_dusk(bp, mp, mode, 3840, 2400, a.seed), p, a.quality, MAX_BYTES)
            print(p, p.stat().st_size // 1024, "KB", f"q{q}")
        write_dynamic_xml(dyn)
        print(dyn / "bordeaux-24h.xml.tmpl")


if __name__ == "__main__":
    main()
