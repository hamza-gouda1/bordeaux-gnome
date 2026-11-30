#!/usr/bin/env python3
# Copyright (C) Hamza Gouda
# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate Plymouth splash and GRUB boot assets from v2 design tokens."""

import pathlib
import re
import subprocess
import sys
import tomllib

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import tokenlib  # noqa: E402

PLY_DIR = ROOT / "boot" / "plymouth" / "bordeaux"
GRUB_DIR = ROOT / "boot" / "grub" / "bordeaux"


def hex_rgba(h, alpha=255):
    r, g, b, _ = tokenlib.parse_color(h)
    return (r, g, b, alpha)


def lerp_rgba(c0, c1, t):
    return tuple(round(c0[i] + (c1[i] - c0[i]) * t) for i in range(4))


def find_font(size):
    candidates = [
        pathlib.Path.home() / ".local/share/fonts/bordeaux/Geist-Medium.ttf",
        pathlib.Path.home() / ".local/share/fonts/bordeaux/Geist-SemiBold.ttf",
        pathlib.Path.home() / ".local/share/fonts/bordeaux/Geist-Regular.ttf",
        pathlib.Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
    for pattern in ("Geist:style=Medium", "Geist:style=Regular"):
        try:
            out = subprocess.run(
                ["fc-match", "-f", "%{file}", pattern],
                capture_output=True,
                text=True,
                check=False,
            )
            p = out.stdout.strip()
            if p:
                candidates.insert(0, pathlib.Path(p))
        except OSError:
            pass
    for path in candidates:
        if path.is_file():
            try:
                return ImageFont.truetype(str(path), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def chamfer_poly(cx, cy, r, cut):
    """Return an 8-point chamfered octagon centered at (cx, cy)."""
    return [
        (cx - r + cut, cy - r),
        (cx + r - cut, cy - r),
        (cx + r, cy - r + cut),
        (cx + r, cy + r - cut),
        (cx + r - cut, cy + r),
        (cx - r + cut, cy + r),
        (cx - r, cy + r - cut),
        (cx - r, cy - r + cut),
    ]


def build_plymouth_logo(pal):
    """Render 2x supersampled Atelier monogram + tracked BORDEAUX wordmark."""
    w, h = 1040, 400
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    cx, cy = w // 2, 134
    r, cut = 76, 22
    accent_hi = hex_rgba(pal["accent-hi"])
    accent_press = hex_rgba(pal["accent-press"])
    gold = hex_rgba(pal["gold"])
    fg0 = hex_rgba(pal["fg-0"])
    on_accent = hex_rgba(pal["on-accent"])

    # Outer champagne bevel halo
    outer = chamfer_poly(cx, cy, r + 6, cut + 2)
    draw.polygon(outer, fill=hex_rgba(pal["bg-1"], 230), outline=gold, width=3)

    # Diagonal gradient ruby interior inside chamfered mask
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).polygon(chamfer_poly(cx, cy, r - 2, cut), fill=255)
    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grad)
    for dy in range(cy - r, cy + r + 1):
        t = max(0.0, min(1.0, (dy - (cy - r)) / (2 * r)))
        col = lerp_rgba(accent_hi, accent_press, t)
        gdraw.line([(cx - r, dy), (cx + r, dy)], fill=col)
    img.paste(grad, (0, 0), mask)

    # Inner specular hairline & champagne facet geometry
    draw.polygon(chamfer_poly(cx, cy, r - 10, cut - 4), outline=hex_rgba(pal["fg-0"], 34), width=2)
    # Sculpted geometric atelier 'B' inside badge
    spine_x = cx - 22
    draw.line([(spine_x, cy - 34), (spine_x, cy + 34)], fill=on_accent, width=7)
    upper_lobe = [
        (spine_x - 2, cy - 34),
        (cx + 18, cy - 34),
        (cx + 28, cy - 24),
        (cx + 28, cy - 10),
        (cx + 16, cy),
        (spine_x - 2, cy),
    ]
    lower_lobe = [
        (spine_x, cy),
        (cx + 20, cy),
        (cx + 32, cy + 10),
        (cx + 32, cy + 24),
        (cx + 20, cy + 34),
        (spine_x - 2, cy + 34),
    ]
    draw.line(upper_lobe, fill=on_accent, width=6, joint="curve")
    draw.line(lower_lobe, fill=gold, width=6, joint="curve")

    # Tracked uppercase BORDEAUX wordmark
    word = "BORDEAUX"
    font = find_font(42)
    tracking = 22
    advances = [draw.textlength(ch, font=font) for ch in word]
    total_w = sum(advances) + tracking * (len(word) - 1)
    tx = (w - total_w) / 2.0
    ty = 256
    for ch, adv in zip(word, advances):
        draw.text((tx, ty), ch, font=font, fill=fg0)
        tx += adv + tracking

    return img.resize((520, 200), Image.Resampling.LANCZOS)


def build_rounded_bar(w, h, fill_left, fill_right, border=None):
    scale = 4
    sw, sh = w * scale, h * scale
    r = sh // 2
    img = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    grad = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grad)
    for x in range(sw):
        t = x / max(1, sw - 1)
        gdraw.line([(x, 0), (x, sh - 1)], fill=lerp_rgba(fill_left, fill_right, t))

    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, sw - 1, sh - 1], radius=r, fill=255)
    img.paste(grad, (0, 0), mask)

    if border is not None:
        ImageDraw.Draw(img).rounded_rectangle(
            [0, 0, sw - 1, sh - 1], radius=r, outline=border, width=scale
        )
    return img.resize((w, h), Image.Resampling.LANCZOS)


def build_bullet(pal):
    scale = 4
    s = 14 * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = scale
    d.ellipse(
        [pad, pad, s - 1 - pad, s - 1 - pad],
        fill=hex_rgba(pal["fg-0"]),
        outline=hex_rgba(pal["gold"], 190),
        width=scale,
    )
    return img.resize((14, 14), Image.Resampling.LANCZOS)


def build_grub_select(pal):
    """Build the 3-part selection slab: a thin gold full outline, as in Alt-Tab (no strips)."""
    h = 40
    scale = 4
    sw, sc, se = 10, 32, 10
    total_w = sw + sc + se
    canvas = Image.new("RGBA", (total_w * scale, h * scale), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    rad = 8 * scale
    d.rounded_rectangle(
        [0, 0, total_w * scale - 1, h * scale - 1],
        radius=rad,
        fill=hex_rgba(pal["sel"], 235),
        outline=hex_rgba(pal["gold"]),
        width=scale,
    )
    # Top specular lip inside selection card
    d.line([(rad, 2 * scale), (total_w * scale - rad, 2 * scale)], fill=hex_rgba(pal["fg-0"], 28), width=scale)
    full = canvas.resize((total_w, h), Image.Resampling.LANCZOS)
    return (
        full.crop((0, 0, sw, h)),
        full.crop((sw, 0, sw + sc, h)),
        full.crop((sw + sc, 0, total_w, h)),
    )


def build_grub_bar_slices(bar_img):
    """Split a 40x6 rounded bar into w(4), c(32), e(4) 3-slice PNGs."""
    return (
        bar_img.crop((0, 0, 4, 6)),
        bar_img.crop((4, 0, 36, 6)),
        bar_img.crop((36, 0, 40, 6)),
    )


def render_grub_theme(pal):
    return "\n".join(
        [
            "# Copyright (C) Hamza Gouda",
            "# SPDX-License-Identifier: GPL-3.0-or-later",
            "# Generated by tools/make_boot.py from tokens/tokens.toml.",
            'title-text: ""',
            'desktop-image: "background.png"',
            'desktop-image-scale-method: "crop"',
            'desktop-image-h-align: "center"',
            'desktop-image-v-align: "center"',
            f'desktop-color: "{pal["bg-0"]}"',
            "",
            "+ boot_menu {",
            "  left = 28%",
            "  top = 31%",
            "  width = 44%",
            "  height = 44%",
            '  item_font = "Unifont Regular 16"',
            f'  item_color = "{pal["fg-0"]}"',
            f'  selected_item_color = "{pal["on-accent"]}"',
            "  item_height = 40",
            "  item_padding = 12",
            "  item_spacing = 10",
            '  selected_item_pixmap_style = "select_*.png"',
            "}",
            "",
            "+ progress_bar {",
            '  id = "__timeout__"',
            "  left = 28%",
            "  top = 79%",
            "  width = 44%",
            "  height = 6",
            "  show_text = false",
            '  bar_style = "progress_bar_*.png"',
            '  highlight_style = "progress_highlight_*.png"',
            "}",
            "",
        ]
    )


def render_plymouth_background(pal):
    """The two background lines of bordeaux.script: bg-0 falling to a faint burgundy shadow."""
    top = hex_rgba(pal["bg-0"])
    bottom = lerp_rgba(top, hex_rgba(pal["accent-press"]), 0.18)
    rows = (("Top", top), ("Bottom", bottom))
    return "\n".join(
        f"Window.SetBackground{edge}Color({', '.join(f'{v / 255:.3f}' for v in c[:3])});" for edge, c in rows
    )


def update_plymouth_script(text, pal):
    out, n = re.subn(
        r"Window\.SetBackgroundTopColor\(.*\);\nWindow\.SetBackgroundBottomColor\(.*\);",
        render_plymouth_background(pal), text)
    if n != 1:
        raise SystemExit("bordeaux.script: expected one background colour block")
    return out


def main():
    with (ROOT / "tokens" / "tokens.toml").open("rb") as fh:
        data = tomllib.load(fh)
    pal = tokenlib.variant_tokens(data, "Bordeaux")

    PLY_DIR.mkdir(parents=True, exist_ok=True)
    GRUB_DIR.mkdir(parents=True, exist_ok=True)

    build_plymouth_logo(pal).save(PLY_DIR / "logo.png", optimize=True)
    build_rounded_bar(
        280,
        6,
        hex_rgba(pal["bg-2"], 220),
        hex_rgba(pal["bg-3"], 220),
        border=hex_rgba(pal["border"], 220),
    ).save(PLY_DIR / "progress_track.png", optimize=True)
    build_rounded_bar(
        280,
        6,
        hex_rgba(pal["accent"]),
        hex_rgba(pal["gold"]),
    ).save(PLY_DIR / "progress_bar.png", optimize=True)
    build_bullet(pal).save(PLY_DIR / "bullet.png", optimize=True)

    sel_w, sel_c, sel_e = build_grub_select(pal)
    sel_w.save(GRUB_DIR / "select_w.png", optimize=True)
    sel_c.save(GRUB_DIR / "select_c.png", optimize=True)
    sel_e.save(GRUB_DIR / "select_e.png", optimize=True)

    track_grub = build_rounded_bar(
        40,
        6,
        hex_rgba(pal["bg-2"]),
        hex_rgba(pal["bg-2"]),
        border=hex_rgba(pal["border"]),
    )
    hl_grub = build_rounded_bar(
        40,
        6,
        hex_rgba(pal["accent"]),
        hex_rgba(pal["gold"]),
    )
    for prefix, img in (("progress_bar", track_grub), ("progress_highlight", hl_grub)):
        w_img, c_img, e_img = build_grub_bar_slices(img)
        w_img.save(GRUB_DIR / f"{prefix}_w.png", optimize=True)
        c_img.save(GRUB_DIR / f"{prefix}_c.png", optimize=True)
        e_img.save(GRUB_DIR / f"{prefix}_e.png", optimize=True)

    script = PLY_DIR / "bordeaux.script"
    script.write_text(update_plymouth_script(script.read_text(encoding="utf-8"), pal), encoding="utf-8")
    (GRUB_DIR / "theme.txt").write_text(render_grub_theme(pal), encoding="utf-8")
    print(f"generated boot assets in {PLY_DIR.relative_to(ROOT)} and {GRUB_DIR.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
