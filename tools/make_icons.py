#!/usr/bin/env python3
# Copyright (C) Hamza Gouda
# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate Bordeaux Atelier folder icon themes (SVG) and PyCairo X11 cursor themes (Xcur)."""

import math
import pathlib
import shutil
import struct
import sys

import cairo
from PIL import Image, ImageChops, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import tokenlib as tl  # noqa: E402

XCUR_MAGIC = b"Xcur"
XCUR_HEADER_SIZE = 16
XCUR_VERSION = 0x00010000
XCUR_IMAGE_TYPE = 0xFFFD0002
XCUR_IMAGE_VERSION = 1
XCUR_IMAGE_HEADER_SIZE = 36

FOLDER_GLYPHS = {
    "folder": "",
    "inode-directory": "",
    "folder-open": "",
    "folder-visiting": "",
    "folder-home": (
        '<path d="M24 38 L32 30.5 L40 38 M26.5 36.5 V43.5 H30.5 V39 H33.5 V43.5 H37.5 V36.5" '
        'fill="none" stroke="{emblem}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
    "user-home": "folder-home",
    "folder-desktop": (
        '<rect x="23" y="30" width="18" height="12" rx="2" fill="none" stroke="{emblem}" stroke-width="2"/>'
        '<path d="M28 45 H36 M32 42 V45" stroke="{emblem}" stroke-width="2" stroke-linecap="round"/>'
    ),
    "user-desktop": "folder-desktop",
    "folder-documents": (
        '<path d="M26 29 H34 L38 33 V44 H26 Z" fill="none" stroke="{emblem}" stroke-width="2" stroke-linejoin="round"/>'
        '<path d="M34 29 V33 H38 M29 37 H35 M29 40.5 H35" fill="none" stroke="{emblem}" stroke-width="1.8" stroke-linecap="round"/>'
    ),
    "folder-download": (
        '<path d="M32 29.5 V40 M27.5 35.5 L32 40.5 L36.5 35.5 M25.5 43.5 H38.5" '
        'fill="none" stroke="{emblem}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
    "folder-music": (
        '<path d="M29 41 V31.5 L38 29.5 V39" fill="none" stroke="{emblem}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="27" cy="41.5" r="2.3" fill="{emblem}"/><circle cx="36" cy="39.5" r="2.3" fill="{emblem}"/>'
    ),
    "folder-pictures": (
        '<rect x="23.5" y="30" width="17" height="13" rx="2" fill="none" stroke="{emblem}" stroke-width="2"/>'
        '<circle cx="28" cy="34.5" r="1.6" fill="{emblem}"/>'
        '<path d="M24.5 41.5 L29.5 36.5 L33 40 L35.5 37.5 L39.5 41.5" fill="none" stroke="{emblem}" stroke-width="1.8" stroke-linejoin="round"/>'
    ),
    "folder-videos": (
        '<rect x="23.5" y="30.5" width="17" height="12" rx="2.2" fill="none" stroke="{emblem}" stroke-width="2"/>'
        '<polygon points="30,33.5 36.5,36.5 30,39.5" fill="{emblem}"/>'
    ),
    "folder-templates": (
        '<path d="M25.5 42.5 L38.5 29.5 V42.5 Z" fill="none" stroke="{emblem}" stroke-width="2" stroke-linejoin="round"/>'
        '<path d="M31.5 39.5 H35.5 V35.5" fill="none" stroke="{emblem}" stroke-width="1.6"/>'
    ),
    "folder-publicshare": (
        '<circle cx="27" cy="36.5" r="2.2" fill="{emblem}"/><circle cx="36.5" cy="31.5" r="2.2" fill="{emblem}"/>'
        '<circle cx="36.5" cy="41.5" r="2.2" fill="{emblem}"/>'
        '<path d="M29 35.5 L34.5 32.5 M29 37.5 L34.5 40.5" stroke="{emblem}" stroke-width="1.9" stroke-linecap="round"/>'
    ),
}

CURSOR_SYMLINKS = {
    # Pointer / Default
    "default": "left_ptr",
    "arrow": "left_ptr",
    "top_left_arrow": "left_ptr",
    "wayland-cursor": "left_ptr",
    "wayland_cursor": "left_ptr",
    # Link / Hand
    "pointer": "hand2",
    "pointing_hand": "hand2",
    "hand": "hand2",
    "hand1": "hand2",
    "9d800788f1b08800ae810202380a0822": "hand2",
    "e29285e634086352946a0e7090d73106": "hand2",
    # Text
    "text": "xterm",
    "ibeam": "xterm",
    "vertical-text": "xterm",
    # Busy / Progress (12-frame horological ring)
    "wait": "watch",
    "progress": "left_ptr_watch",
    "half-busy": "left_ptr_watch",
    "08e8e1c95fe2fc01f976f1e063a24ccd": "left_ptr_watch",
    "3ecb610c1bf2410f44200f48c40d3599": "left_ptr_watch",
    # Help
    "question_arrow": "help",
    "left_ptr_help": "help",
    "whats_this": "help",
    "5c6cd98b3f3ebcb1f9c7f1c204630408": "help",
    "d9ce0ab605698f320427677b458ad60b": "help",
    # Move & Grab
    "move": "fleur",
    "all-scroll": "fleur",
    "size_all": "fleur",
    "4498f0e0c1937ffe01fd06f973665830": "fleur",
    "9081237383d90e509aa00f00170e968f": "fleur",
    "dnd-none": "grab",
    "openhand": "grab",
    "dnd-move": "grabbing",
    "closedhand": "grabbing",
    # Crosshair & Precision
    "cross": "crosshair",
    "tcross": "crosshair",
    "cross_reverse": "crosshair",
    "diamond_cross": "crosshair",
    "cell": "plus",
    # Forbidden / No-Drop
    "crossed_circle": "not-allowed",
    "forbidden": "not-allowed",
    "no-drop": "not-allowed",
    "dnd-no-drop": "not-allowed",
    "03b6e0fcb3499374a867c041f52298f0": "not-allowed",
    # DnD Badges
    "dnd-copy": "copy",
    "1081e37283d90000800003c07f3ef6bf": "copy",
    "6407b0e94181790501fd1e167b474872": "copy",
    "dnd-link": "link",
    "alias": "link",
    "3085a0e285430894940527032f8b26df": "link",
    "640fb0e74195791501fd1ed57b41487f": "link",
    "dnd-ask": "help",
    # Split Panes (architectural divider + dual chevrons)
    "split_h": "col-resize",
    "split_v": "row-resize",
    # Horizontal Resize
    "ew-resize": "sb_h_double_arrow",
    "h_double_arrow": "sb_h_double_arrow",
    "size_hor": "sb_h_double_arrow",
    "size-hor": "sb_h_double_arrow",
    "14fef782d02440884392942c11205230": "sb_h_double_arrow",
    "028006030e0e7ebffc7f7070c0600140": "sb_h_double_arrow",
    # Vertical Resize
    "ns-resize": "sb_v_double_arrow",
    "v_double_arrow": "sb_v_double_arrow",
    "double_arrow": "sb_v_double_arrow",
    "size_ver": "sb_v_double_arrow",
    "size-ver": "sb_v_double_arrow",
    "2870a09082c103050810ffdffffe0204": "sb_v_double_arrow",
    "00008160000006810000408080010102": "sb_v_double_arrow",
    # Diagonal Resize
    "nesw-resize": "fd_double_arrow",
    "size_bdiag": "fd_double_arrow",
    "size-bdiag": "fd_double_arrow",
    "fcf1c3c7cd4491d801f1e1c78f100000": "fd_double_arrow",
    "nwse-resize": "bd_double_arrow",
    "size_fdiag": "bd_double_arrow",
    "size-fdiag": "bd_double_arrow",
    "c7088f0f3e6c8088236ef8e1e3e70000": "bd_double_arrow",
    # Edge & Corner Window Resize (GTK4 / Wayland / Electron complete names)
    "w-resize": "left_side",
    "e-resize": "right_side",
    "n-resize": "top_side",
    "s-resize": "bottom_side",
    "nw-resize": "top_left_corner",
    "ne-resize": "top_right_corner",
    "sw-resize": "bottom_left_corner",
    "se-resize": "bottom_right_corner",
}


def hexc(v):
    r, g, b, _ = tl.parse_color(v)
    return f"#{r:02x}{g:02x}{b:02x}"


def rgba(v, alpha=255):
    r, g, b, _ = tl.parse_color(v)
    return (r, g, b, alpha)


def render_folder_svg(name, toks, is_open=False):
    back_lo = hexc(toks["accent-press"])
    back_hi = hexc(toks["accent"])
    front_hi = hexc(toks["accent-hi"])
    front_lo = hexc(toks["accent"])
    gold = hexc(toks["gold"])
    paper = hexc(toks["on-accent"])
    emblem = hexc(toks["on-accent"])

    glyph = FOLDER_GLYPHS[name]
    if glyph in FOLDER_GLYPHS:
        glyph = FOLDER_GLYPHS[glyph]
    glyph_svg = glyph.format(emblem=emblem) if glyph else ""

    front_top = 24 if is_open else 20
    paper_y = 14.5 if is_open else 16.5

    return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="back" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{back_hi}"/>
      <stop offset="100%" stop-color="{back_lo}"/>
    </linearGradient>
    <linearGradient id="front" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{front_hi}"/>
      <stop offset="100%" stop-color="{front_lo}"/>
    </linearGradient>
  </defs>
  <rect x="7" y="51.5" width="50" height="4" rx="2" fill="#000000" fill-opacity="0.22"/>
  <path d="M8 14 C8 11.8 9.8 10 12 10 H24.5 C26.1 10 27.6 10.7 28.6 12 L31.2 15.2 H52 C54.2 15.2 56 17 56 19.2 V28 H8 Z" fill="url(#back)"/>
  <rect x="11" y="{paper_y}" width="42" height="10" rx="2.2" fill="{paper}" fill-opacity="0.90"/>
  <path d="M7 {front_top} C7 {front_top - 2} 8.6 {front_top - 3.5} 10.5 {front_top - 3.5} H53.5 C55.4 {front_top - 3.5} 57 {front_top - 2} 57 {front_top} V48.5 C57 51.5 54.5 54 51.5 54 H12.5 C9.5 54 7 51.5 7 48.5 Z" fill="url(#front)"/>
  <path d="M10.5 {front_top - 3.0} H53.5" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1" stroke-linecap="round"/>
  <rect x="12" y="{front_top - 1}" width="11" height="2" rx="1" fill="{gold}"/>
  {glyph_svg}
</svg>
"""


def build_folder_themes(data):
    specs = (
        ("Bordeaux-Folders", "Bordeaux", "Papirus-Dark,Yaru,hicolor", "Warm burgundy architectural folder icons"),
        ("Bordeaux-Folders-Light", "Merlot-Day", "Papirus,Yaru,hicolor", "Warm merlot & ivory architectural folder icons"),
    )
    for theme_name, variant, inherits, comment in specs:
        toks = tl.variant_tokens(data, variant)
        root = ROOT / "icons" / theme_name
        places = root / "scalable" / "places"
        places.mkdir(parents=True, exist_ok=True)
        index = "\n".join([
            "# Copyright (C) Hamza Gouda",
            "# SPDX-License-Identifier: GPL-3.0-or-later",
            "[Icon Theme]",
            f"Name={theme_name}",
            f"Comment={comment}",
            f"Inherits={inherits}",
            "Example=folder",
            "Directories=scalable/places",
            "",
            "[scalable/places]",
            "Context=Places",
            "Size=64",
            "MinSize=16",
            "MaxSize=256",
            "Type=Scalable",
            "",
        ])
        (root / "index.theme").write_text(index, encoding="utf-8")
        for icon_name in FOLDER_GLYPHS:
            svg = render_folder_svg(icon_name, toks, is_open=(icon_name in ("folder-open", "folder-visiting")))
            (places / f"{icon_name}.svg").write_text(svg, encoding="utf-8")


# ---- Pure-Python X11 Xcursor Compiler & PyCairo Precision Sculptor ---------


def _fcol(rgba_tuple):
    r, g, b, a = rgba_tuple
    return (r / 255.0, g / 255.0, b / 255.0, a / 255.0)


def _cairo_surface_to_rgba(surf):
    w, h = surf.get_width(), surf.get_height()
    surf.flush()
    return Image.frombuffer("RGBA", (w, h), bytes(surf.get_data()), "raw", "BGRa", 0, 1).convert("RGBA")


def _with_soft_shadow(fg_img, size):
    """Apply a clean Gaussian drop shadow beneath a 4x supersampled Cairo cursor layer."""
    alpha = fg_img.getchannel("A")
    shadow_alpha = ImageChops.offset(alpha, max(1, round(size * 0.08)), max(2, round(size * 0.14)))
    shadow_alpha = shadow_alpha.filter(ImageFilter.GaussianBlur(radius=max(1.2, size * 0.12)))
    shadow_alpha = shadow_alpha.point(lambda p: round(p * 0.34))
    shadow = Image.new("RGBA", fg_img.size, (0, 0, 0, 0))
    shadow.putalpha(shadow_alpha)
    return Image.alpha_composite(shadow, fg_img)


def pack_xcur(frames):
    """Compile [(nominal_size, img_rgba, xhot, yhot, delay_ms), ...] to X11 Xcursor bytes."""
    ntoc = len(frames)
    header = struct.pack("<4sIII", XCUR_MAGIC, XCUR_HEADER_SIZE, XCUR_VERSION, ntoc)
    offset = XCUR_HEADER_SIZE + ntoc * 12
    toc_chunks = []
    body_chunks = []
    for nom, im, xhot, yhot, delay in frames:
        w, h = im.size
        toc_chunks.append(struct.pack("<III", XCUR_IMAGE_TYPE, nom, offset))
        chunk_hdr = struct.pack(
            "<9I",
            XCUR_IMAGE_HEADER_SIZE,
            XCUR_IMAGE_TYPE,
            nom,
            XCUR_IMAGE_VERSION,
            w,
            h,
            xhot,
            yhot,
            delay,
        )
        pix = bytearray(w * h * 4)
        raw = im.tobytes("raw", "RGBA")
        for idx in range(0, len(raw), 4):
            r, g, b, a = raw[idx], raw[idx + 1], raw[idx + 2], raw[idx + 3]
            if a == 0:
                val = 0
            elif a == 255:
                val = (a << 24) | (r << 16) | (g << 8) | b
            else:
                rpm = (r * a + 127) // 255
                gpm = (g * a + 127) // 255
                bpm = (b * a + 127) // 255
                val = (a << 24) | (rpm << 16) | (gpm << 8) | bpm
            struct.pack_into("<I", pix, idx, val)
        body_chunks.append(chunk_hdr)
        body_chunks.append(bytes(pix))
        offset += XCUR_IMAGE_HEADER_SIZE + len(pix)
    return b"".join([header, *toc_chunks, *body_chunks])


def _draw_double_arrow_path(cr, half_len=8.8, stem_half=1.22, head_len=3.4, head_half=3.2):
    """Single closed continuous vector path for double-headed resize arrows."""
    tip = half_len
    neck = tip - head_len
    cr.move_to(0, -tip)
    cr.line_to(head_half, -neck)
    cr.line_to(stem_half, -neck)
    cr.line_to(stem_half, neck)
    cr.line_to(head_half, neck)
    cr.line_to(0, tip)
    cr.line_to(-head_half, neck)
    cr.line_to(-stem_half, neck)
    cr.line_to(-stem_half, -neck)
    cr.line_to(-head_half, -neck)
    cr.close_path()


def _draw_single_arrow_path(cr, half_len=6.6, stem_half=1.22, head_len=3.3, head_half=3.1):
    """Unified path pointing left (-X) anchored near 0."""
    cr.move_to(-half_len, 0)
    cr.line_to(-half_len + head_len, -head_half)
    cr.line_to(-half_len + head_len, -stem_half)
    cr.line_to(2.0, -stem_half)
    cr.line_to(2.0, stem_half)
    cr.line_to(-half_len + head_len, stem_half)
    cr.line_to(-half_len + head_len, head_half)
    cr.close_path()


def _stroke_fill(cr, fill_c, rim_c, stroke_w=1.18):
    cr.set_source_rgba(*fill_c)
    cr.fill_preserve()
    cr.set_source_rgba(*rim_c)
    cr.set_line_width(stroke_w)
    cr.set_line_join(cairo.LINE_JOIN_ROUND)
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    cr.stroke()


def _draw_pointer_path(cr):
    """Sleek 26-degree swept architectural pointer centered at (4, 2) tip."""
    cr.move_to(4.0, 2.0)
    cr.line_to(4.0, 17.6)
    cr.line_to(7.8, 14.0)
    cr.curve_to(8.1, 13.7, 8.5, 13.8, 8.8, 14.2)
    cr.line_to(11.3, 19.8)
    cr.curve_to(11.6, 20.5, 12.2, 20.7, 12.8, 20.4)
    cr.curve_to(13.4, 20.1, 13.6, 19.5, 13.3, 18.8)
    cr.line_to(10.8, 13.2)
    cr.curve_to(10.6, 12.8, 10.9, 12.4, 11.4, 12.3)
    cr.line_to(16.1, 11.8)
    cr.close_path()


def _draw_spinner(cr, cx, cy, r, frame, n_frames, rim_c, accent_c, core_c):
    """Render horological watch dial with sweeping garnet arc."""
    cr.arc(cx, cy, r, 0, math.tau)
    _stroke_fill(cr, core_c, rim_c, 1.15)
    cr.arc(cx, cy, r - 2.1, 0, math.tau)
    cr.set_source_rgba(rim_c[0], rim_c[1], rim_c[2], 0.20)
    cr.set_line_width(1.3)
    cr.stroke()
    ang0 = (frame / max(1, n_frames)) * math.tau - math.pi / 2
    cr.arc(cx, cy, r - 2.1, ang0, ang0 + 2.05)
    cr.set_source_rgba(*accent_c)
    cr.set_line_width(1.75)
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    cr.stroke()
    cr.arc(cx + (r - 2.1) * math.cos(ang0 + 2.05), cy + (r - 2.1) * math.sin(ang0 + 2.05), 0.95, 0, math.tau)
    cr.set_source_rgba(*rim_c)
    cr.fill()


def _draw_badge(cr, cx, cy, kind, core_c, rim_c, accent_c):
    """Draw compact circular indicator badge."""
    r = 3.9
    cr.arc(cx, cy, r, 0, math.tau)
    fill = accent_c if kind == "help" else core_c
    _stroke_fill(cr, fill, rim_c, 1.05)
    cr.set_source_rgba(*rim_c)
    cr.set_line_width(1.2)
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    if kind == "copy":
        cr.move_to(cx - 1.8, cy)
        cr.line_to(cx + 1.8, cy)
        cr.move_to(cx, cy - 1.8)
        cr.line_to(cx, cy + 1.8)
        cr.stroke()
    elif kind == "link":
        cr.move_to(cx - 1.6, cy + 1.4)
        cr.line_to(cx + 1.5, cy - 1.5)
        cr.line_to(cx - 0.3, cy - 1.5)
        cr.move_to(cx + 1.5, cy - 1.5)
        cr.line_to(cx + 1.5, cy + 0.3)
        cr.stroke()
    elif kind == "context-menu":
        for dy in (-1.3, 0.0, 1.3):
            cr.move_to(cx - 1.6, cy + dy)
            cr.line_to(cx + 1.6, cy + dy)
        cr.stroke()
    else:  # help
        cr.arc(cx, cy - 0.7, 1.15, math.pi, 0.35)
        cr.line_to(cx, cy + 0.65)
        cr.stroke()
        cr.arc(cx, cy + 1.9, 0.58, 0, math.tau)
        cr.fill()


def draw_cursor(kind, size, colors, frame=0, n_frames=12):
    """Draw a 4x supersampled PyCairo Atelier cursor and downsample via LANCZOS."""
    S = size * 4
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    cr = cairo.Context(surf)
    cr.set_antialias(cairo.ANTIALIAS_BEST)
    u = S / 24.0
    cr.scale(u, u)

    core = _fcol(colors["core"])
    rim = _fcol(colors["rim"])
    accent = _fcol(colors["accent"])

    xhot, yhot = size // 2, size // 2

    if kind in ("left_ptr", "left_ptr_watch", "help", "copy", "link", "context-menu"):
        _draw_pointer_path(cr)
        _stroke_fill(cr, core, rim, 1.15)
        xhot, yhot = round(4 * size / 24.0), round(2 * size / 24.0)
        if kind == "left_ptr_watch":
            _draw_spinner(cr, 16.8, 17.0, 4.4, frame, n_frames, rim, accent, core)
        elif kind != "left_ptr":
            _draw_badge(cr, 16.5, 16.8, kind, core, rim, accent)

    elif kind == "hand2":
        cr.move_to(9.2, 11.8)
        cr.line_to(9.2, 3.8)
        cr.curve_to(9.2, 2.5, 11.4, 2.5, 11.4, 3.8)
        cr.line_to(11.4, 8.7)
        cr.curve_to(11.9, 8.2, 13.5, 8.3, 13.8, 9.2)
        cr.curve_to(14.5, 8.8, 16.0, 9.0, 16.3, 9.9)
        cr.curve_to(17.1, 9.6, 18.5, 10.0, 18.6, 11.2)
        cr.line_to(18.6, 15.8)
        cr.curve_to(18.6, 19.2, 16.2, 21.0, 13.0, 21.0)
        cr.line_to(10.3, 21.0)
        cr.curve_to(8.3, 21.0, 7.0, 19.7, 6.0, 17.8)
        cr.line_to(4.2, 14.3)
        cr.curve_to(3.6, 13.2, 5.1, 11.8, 6.3, 12.8)
        cr.line_to(8.1, 14.5)
        cr.line_to(9.2, 11.8)
        cr.close_path()
        _stroke_fill(cr, core, rim, 1.15)
        cr.arc(10.3, 3.9, 0.55, 0, math.tau)
        cr.set_source_rgba(*accent)
        cr.fill()
        xhot, yhot = round(10.3 * size / 24.0), round(3.0 * size / 24.0)

    elif kind == "xterm":
        for lw, col in ((2.8, core), (1.25, rim)):
            cr.set_source_rgba(*col)
            cr.set_line_width(lw)
            cr.set_line_cap(cairo.LINE_CAP_ROUND)
            cr.move_to(12.0, 4.2)
            cr.line_to(12.0, 19.8)
            cr.move_to(9.0, 4.2)
            cr.curve_to(10.5, 4.2, 11.5, 4.7, 12.0, 5.3)
            cr.curve_to(12.5, 4.7, 13.5, 4.2, 15.0, 4.2)
            cr.move_to(9.0, 19.8)
            cr.curve_to(10.5, 19.8, 11.5, 19.3, 12.0, 18.7)
            cr.curve_to(12.5, 19.3, 13.5, 19.8, 15.0, 19.8)
            cr.stroke()

    elif kind == "watch":
        _draw_spinner(cr, 12.0, 12.0, 7.4, frame, n_frames, rim, accent, core)

    elif kind in ("crosshair", "plus"):
        for ang in (0, math.pi / 2, math.pi, 1.5 * math.pi):
            cr.save()
            cr.translate(12, 12)
            cr.rotate(ang)
            gap = 2.6 if kind == "crosshair" else 0.0
            cr.move_to(gap, 0)
            cr.line_to(9.2, 0)
            cr.set_source_rgba(*core)
            cr.set_line_width(3.0)
            cr.set_line_cap(cairo.LINE_CAP_ROUND)
            cr.stroke_preserve()
            cr.set_source_rgba(*rim)
            cr.set_line_width(1.3)
            cr.stroke()
            cr.restore()
        cr.arc(12, 12, 1.15, 0, math.tau)
        cr.set_source_rgba(*accent)
        cr.fill()

    elif kind == "fleur":
        for ang in (0, math.pi / 2, math.pi, 1.5 * math.pi):
            cr.save()
            cr.translate(12, 12)
            cr.rotate(ang)
            cr.move_to(2.0, -0.85)
            cr.line_to(5.4, -0.85)
            cr.line_to(5.4, -2.8)
            cr.line_to(9.0, 0)
            cr.line_to(5.4, 2.8)
            cr.line_to(5.4, 0.85)
            cr.line_to(2.0, 0.85)
            cr.close_path()
            _stroke_fill(cr, core, rim, 1.05)
            cr.restore()
        cr.arc(12, 12, 2.1, 0, math.tau)
        _stroke_fill(cr, core, rim, 1.05)
        cr.arc(12, 12, 0.85, 0, math.tau)
        cr.set_source_rgba(*accent)
        cr.fill()

    elif kind in ("sb_v_double_arrow", "sb_h_double_arrow", "bd_double_arrow", "fd_double_arrow"):
        ang = {
            "sb_v_double_arrow": 0.0,
            "sb_h_double_arrow": math.pi / 2,
            "bd_double_arrow": -math.pi / 4,
            "fd_double_arrow": math.pi / 4,
        }[kind]
        cr.save()
        cr.translate(12, 12)
        cr.rotate(ang)
        _draw_double_arrow_path(cr)
        _stroke_fill(cr, core, rim, 0.98)
        cr.restore()

    elif kind in ("col-resize", "row-resize"):
        cr.save()
        cr.translate(12, 12)
        if kind == "row-resize":
            cr.rotate(math.pi / 2)
        cr.rectangle(-0.9, -7.2, 1.8, 14.4)
        _stroke_fill(cr, core, rim, 0.98)
        for sign in (-1.0, 1.0):
            cr.save()
            cr.scale(sign, 1.0)
            cr.move_to(2.8, -1.1)
            cr.line_to(5.4, -1.1)
            cr.line_to(5.4, -3.0)
            cr.line_to(9.2, 0)
            cr.line_to(5.4, 3.0)
            cr.line_to(5.4, 1.1)
            cr.line_to(2.8, 1.1)
            cr.close_path()
            _stroke_fill(cr, core, rim, 0.95)
            cr.restore()
        cr.restore()

    elif kind in ("left_side", "right_side", "top_side", "bottom_side"):
        ang = {"left_side": 0.0, "right_side": math.pi, "top_side": math.pi / 2, "bottom_side": -math.pi / 2}[kind]
        cr.save()
        cr.translate(12, 12)
        cr.rotate(ang)
        cr.rectangle(-7.6, -6.6, 1.8, 13.2)
        _stroke_fill(cr, core, rim, 0.98)
        cr.translate(3.4, 0)
        _draw_single_arrow_path(cr, half_len=6.4, stem_half=1.18, head_len=3.2, head_half=3.0)
        _stroke_fill(cr, core, rim, 0.98)
        cr.restore()

    elif kind in ("top_left_corner", "top_right_corner", "bottom_left_corner", "bottom_right_corner"):
        ang = {
            "top_left_corner": math.pi / 4,
            "top_right_corner": 3 * math.pi / 4,
            "bottom_right_corner": -3 * math.pi / 4,
            "bottom_left_corner": -math.pi / 4,
        }[kind]
        cr.save()
        cr.translate(12, 12)
        cr.rotate(ang)
        # True 90-degree L-corner bracket (after 45 deg rotation arms align to horizontal & vertical)
        cr.move_to(-2.6, -4.6)
        cr.line_to(-7.2, 0.0)
        cr.line_to(-2.6, 4.6)
        cr.set_source_rgba(*core)
        cr.set_line_width(3.0)
        cr.set_line_cap(cairo.LINE_CAP_ROUND)
        cr.set_line_join(cairo.LINE_JOIN_ROUND)
        cr.stroke_preserve()
        cr.set_source_rgba(*rim)
        cr.set_line_width(1.15)
        cr.stroke()
        cr.translate(3.4, 0)
        _draw_single_arrow_path(cr, half_len=6.2, stem_half=1.18, head_len=3.1, head_half=2.9)
        _stroke_fill(cr, core, rim, 0.98)
        cr.restore()

    elif kind == "not-allowed":
        cr.arc(12, 12, 7.2, 0, math.tau)
        _stroke_fill(cr, core, accent, 1.8)
        cr.move_to(7.5, 7.5)
        cr.line_to(16.5, 16.5)
        cr.set_source_rgba(*rim)
        cr.set_line_width(1.9)
        cr.set_line_cap(cairo.LINE_CAP_ROUND)
        cr.stroke()

    elif kind in ("zoom-in", "zoom-out"):
        cr.arc(10.5, 10.5, 5.2, 0, math.tau)
        _stroke_fill(cr, core, rim, 1.2)
        cr.move_to(14.3, 14.3)
        cr.line_to(19.0, 19.0)
        cr.set_source_rgba(*rim)
        cr.set_line_width(2.0)
        cr.set_line_cap(cairo.LINE_CAP_ROUND)
        cr.stroke()
        cr.set_line_width(1.3)
        cr.move_to(8.3, 10.5)
        cr.line_to(12.7, 10.5)
        if kind == "zoom-in":
            cr.move_to(10.5, 8.3)
            cr.line_to(10.5, 12.7)
        cr.stroke()

    elif kind == "pencil":
        cr.move_to(4.0, 20.0)
        cr.line_to(5.2, 15.2)
        cr.line_to(16.2, 4.2)
        cr.line_to(19.8, 7.8)
        cr.line_to(8.8, 18.8)
        cr.close_path()
        _stroke_fill(cr, core, rim, 1.15)
        xhot, yhot = round(4 * size / 24.0), round(20 * size / 24.0)

    elif kind == "color-picker":
        cr.move_to(4.0, 20.0)
        cr.line_to(5.0, 16.5)
        cr.line_to(13.5, 8.0)
        cr.line_to(16.0, 10.5)
        cr.line_to(7.5, 19.0)
        cr.close_path()
        _stroke_fill(cr, core, rim, 1.15)
        cr.arc(17.0, 7.0, 2.4, 0, math.tau)
        _stroke_fill(cr, accent, rim, 1.1)
        xhot, yhot = round(4 * size / 24.0), round(20 * size / 24.0)

    else:  # grab / grabbing
        sc = 0.88 if kind == "grabbing" else 1.0
        cy = 13.0 if kind == "grabbing" else 12.0
        cr.save()
        cr.translate(12, cy)
        cr.scale(sc, sc)
        cr.translate(-12, -12)
        cr.move_to(6.2, 13.5)
        cr.line_to(4.2, 11.4)
        cr.curve_to(3.4, 10.6, 4.6, 9.2, 5.6, 10.1)
        cr.line_to(7.5, 11.8)
        cr.line_to(7.5, 7.6)
        cr.curve_to(7.5, 6.2, 9.5, 6.2, 9.5, 7.6)
        cr.line_to(9.5, 9.5)
        cr.line_to(9.5, 5.4)
        cr.curve_to(9.5, 4.0, 11.7, 4.0, 11.7, 5.4)
        cr.line_to(11.7, 9.2)
        cr.line_to(11.7, 5.0)
        cr.curve_to(11.7, 3.6, 13.9, 3.6, 13.9, 5.0)
        cr.line_to(13.9, 9.4)
        cr.line_to(13.9, 6.4)
        cr.curve_to(13.9, 5.1, 16.1, 5.1, 16.1, 6.4)
        cr.line_to(16.1, 14.8)
        cr.curve_to(16.1, 18.2, 13.8, 20.2, 11.2, 20.2)
        cr.curve_to(8.6, 20.2, 7.2, 18.4, 6.2, 15.8)
        cr.close_path()
        _stroke_fill(cr, core, rim, 1.1)
        cr.restore()

    fg = _cairo_surface_to_rgba(surf)
    comp = _with_soft_shadow(fg, S // 4)
    out = comp.resize((size, size), Image.Resampling.LANCZOS)
    return out, max(0, min(size - 1, xhot)), max(0, min(size - 1, yhot))


def build_cursor_themes(data):
    sizes = (24, 32, 48)
    bordeaux_toks = tl.variant_tokens(data, "Bordeaux")
    merlot_toks = tl.variant_tokens(data, "Merlot-Day")

    specs = (
        ("Bordeaux-Cursor", "DMZ-Black", {
            "core": (15, 12, 13, 255),
            "rim": (246, 243, 241, 255),
            "accent": rgba(bordeaux_toks["accent-hi"]),
        }),
        ("Bordeaux-Cursor-Light", "DMZ-White", {
            "core": (250, 248, 246, 255),
            "rim": (24, 18, 20, 255),
            "accent": rgba(bordeaux_toks["accent"]),
        }),
        ("Bordeaux-Cursor-Alabaster", "DMZ-White", {
            "core": (248, 246, 244, 255),
            "rim": (15, 12, 13, 255),
            "accent": rgba(bordeaux_toks["accent-hi"]),
        }),
        ("Bordeaux-Cursor-Vintage", "DMZ-Black", {
            "core": rgba(bordeaux_toks["bg-1"]),
            "rim": rgba(bordeaux_toks["gold"]),
            "accent": rgba(bordeaux_toks["accent-hi"]),
        }),
        ("Bordeaux-Cursor-Vintage-Light", "DMZ-White", {
            "core": rgba(merlot_toks["bg-2"]),
            "rim": rgba(merlot_toks["accent"]),
            "accent": rgba(merlot_toks["gold"]),
        }),
    )
    primaries = (
        "left_ptr", "hand2", "xterm", "watch", "left_ptr_watch",
        "crosshair", "plus", "fleur",
        "sb_v_double_arrow", "sb_h_double_arrow", "bd_double_arrow", "fd_double_arrow",
        "col-resize", "row-resize",
        "left_side", "right_side", "top_side", "bottom_side",
        "top_left_corner", "top_right_corner", "bottom_left_corner", "bottom_right_corner",
        "not-allowed", "grab", "grabbing", "help",
        "copy", "link", "context-menu", "zoom-in", "zoom-out", "pencil", "color-picker",
    )
    animated = {"watch", "left_ptr_watch"}
    n_frames = 12
    frame_delay_ms = 55

    for theme_name, inherits, colors in specs:
        root = ROOT / "icons" / theme_name
        cur_dir = root / "cursors"
        if cur_dir.exists():
            shutil.rmtree(cur_dir)
        cur_dir.mkdir(parents=True, exist_ok=True)
        index = "\n".join([
            "# Copyright (C) Hamza Gouda",
            "# SPDX-License-Identifier: GPL-3.0-or-later",
            "[Icon Theme]",
            f"Name={theme_name}",
            f"Inherits={inherits}",
            "",
        ])
        (root / "index.theme").write_text(index, encoding="utf-8")
        (root / "cursor.theme").write_text(f"[Icon Theme]\nInherits={theme_name}\n", encoding="utf-8")

        for name in primaries:
            frames = []
            if name in animated:
                for f in range(n_frames):
                    for s in sizes:
                        im, xh, yh = draw_cursor(name, s, colors, frame=f, n_frames=n_frames)
                        frames.append((s, im, xh, yh, frame_delay_ms))
            else:
                for s in sizes:
                    im, xh, yh = draw_cursor(name, s, colors)
                    frames.append((s, im, xh, yh, 0))
            (cur_dir / name).write_bytes(pack_xcur(frames))

        for alias, target in CURSOR_SYMLINKS.items():
            link = cur_dir / alias
            if link.is_symlink() or link.exists():
                link.unlink()
            link.symlink_to(target)


def main():
    data = tl.load()
    build_folder_themes(data)
    build_cursor_themes(data)
    print("generated Bordeaux-Folders and 5 PyCairo Bordeaux-Cursor themes")


if __name__ == "__main__":
    main()
