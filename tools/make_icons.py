#!/usr/bin/env python3
# Copyright (C) Hamza Gouda
# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate Bordeaux Atelier folder icon themes (SVG) and X11 cursor themes (Xcur)."""

import math
import pathlib
import struct
import sys

from PIL import Image, ImageDraw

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
    "default": "left_ptr",
    "arrow": "left_ptr",
    "top_left_arrow": "left_ptr",
    "pointer": "hand2",
    "hand": "hand2",
    "hand1": "hand2",
    "9d800788f1b08800ae810202380a0822": "hand2",
    "text": "xterm",
    "ibeam": "xterm",
    "wait": "watch",
    "progress": "left_ptr_watch",
    "move": "fleur",
    "all-scroll": "fleur",
    "ns-resize": "sb_v_double_arrow",
    "size_ver": "sb_v_double_arrow",
    "row-resize": "sb_v_double_arrow",
    "ew-resize": "sb_h_double_arrow",
    "size_hor": "sb_h_double_arrow",
    "col-resize": "sb_h_double_arrow",
    "nesw-resize": "fd_double_arrow",
    "size_bdiag": "fd_double_arrow",
    "nwse-resize": "bd_double_arrow",
    "size_fdiag": "bd_double_arrow",
    "crossed_circle": "not-allowed",
    "no-drop": "not-allowed",
    "dnd-none": "grab",
    "openhand": "grab",
    "dnd-move": "grabbing",
    "closedhand": "grabbing",
    "question_arrow": "help",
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


# ---- Pure-Python X11 Xcursor Compiler & Sculptor ---------------------------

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


def draw_cursor(kind, size, colors):
    """Draw a 4x supersampled Atelier cursor and downsample via LANCZOS."""
    S = size * 4
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    core = colors["core"]
    rim = colors["rim"]
    accent = colors["accent"]
    u = S / 24.0
    lw = max(2, round(1.5 * u))

    def pt(x, y):
        return (x * u, y * u)

    def poly_stroke_fill(pts, fill_c=core, edge_c=rim):
        sh = [(x + 0.6 * u, y + 0.9 * u) for x, y in pts]
        d.polygon(sh, fill=(0, 0, 0, 75))
        d.polygon(pts, fill=fill_c, outline=edge_c, width=lw)

    if kind in ("left_ptr", "left_ptr_watch", "help"):
        pts = [pt(3, 2), pt(3, 18.5), pt(7.6, 14.4), pt(10.8, 21.0), pt(13.2, 19.9), pt(10.0, 13.4), pt(15.6, 12.8)]
        poly_stroke_fill(pts)
        xhot, yhot = round(3 * size / 24.0), round(2 * size / 24.0)
        if kind == "left_ptr_watch":
            d.ellipse([pt(12.5, 12.5), pt(21.5, 21.5)], fill=accent, outline=rim, width=lw)
            d.line([pt(17, 17), pt(17, 14.3)], fill=rim, width=lw)
            d.line([pt(17, 17), pt(19.2, 17)], fill=rim, width=lw)
        elif kind == "help":
            d.ellipse([pt(13.5, 13.5), pt(21.5, 21.5)], fill=accent, outline=rim, width=lw)
            d.ellipse([pt(16.9, 18.9), pt(18.1, 20.1)], fill=rim)
            d.arc([pt(15.5, 15.0), pt(19.5, 18.2)], 180, 30, fill=rim, width=max(2, round(1.2 * u)))
    elif kind == "hand2":
        pts = [pt(9.2, 2.5), pt(11.4, 2.5), pt(11.8, 9.2), pt(18.0, 10.2), pt(19.0, 12.8),
               pt(17.5, 19.8), pt(14.8, 21.2), pt(8.6, 21.2), pt(6.2, 17.4), pt(4.8, 12.8),
               pt(7.2, 11.4), pt(9.0, 13.5)]
        poly_stroke_fill(pts)
        d.ellipse([pt(9.2, 2.5), pt(11.4, 4.7)], fill=accent, outline=rim, width=max(2, lw // 2))
        xhot, yhot = round(10 * size / 24.0), round(3 * size / 24.0)
    elif kind == "xterm":
        d.line([pt(12, 4), pt(12, 20)], fill=(0, 0, 0, 80), width=max(3, round(2.6 * u)))
        d.line([pt(12, 4), pt(12, 20)], fill=rim, width=max(2, round(1.8 * u)))
        for yy in (4, 20):
            d.line([pt(8.5, yy), pt(15.5, yy)], fill=rim, width=max(2, round(1.8 * u)))
        xhot, yhot = size // 2, size // 2
    elif kind == "watch":
        d.ellipse([pt(4.5, 4.5), pt(19.5, 19.5)], fill=core, outline=rim, width=lw)
        d.ellipse([pt(6.5, 6.5), pt(17.5, 17.5)], outline=accent, width=max(2, lw // 2))
        d.line([pt(12, 12), pt(12, 7.6)], fill=rim, width=lw)
        d.line([pt(12, 12), pt(15.5, 12)], fill=rim, width=lw)
        xhot, yhot = size // 2, size // 2
    elif kind == "crosshair":
        for seg in ((pt(12, 3), pt(12, 9.2)), (pt(12, 14.8), pt(12, 21)),
                    (pt(3, 12), pt(9.2, 12)), (pt(14.8, 12), pt(21, 12))):
            d.line(seg, fill=core, width=max(4, round(3.0 * u)))
            d.line(seg, fill=rim, width=max(2, round(1.4 * u)))
        d.ellipse([pt(10.8, 10.8), pt(13.2, 13.2)], fill=accent)
        xhot, yhot = size // 2, size // 2
    elif kind == "fleur":
        for seg in ((pt(12, 3), pt(12, 21)), (pt(3, 12), pt(21, 12))):
            d.line(seg, fill=core, width=max(4, round(2.8 * u)))
            d.line(seg, fill=rim, width=max(2, round(1.4 * u)))
        for tri in (
            [pt(12, 2.2), pt(9.4, 5.8), pt(14.6, 5.8)],
            [pt(12, 21.8), pt(9.4, 18.2), pt(14.6, 18.2)],
            [pt(2.2, 12), pt(5.8, 9.4), pt(5.8, 14.6)],
            [pt(21.8, 12), pt(18.2, 9.4), pt(18.2, 14.6)],
        ):
            poly_stroke_fill(tri)
        xhot, yhot = size // 2, size // 2
    elif kind in ("sb_v_double_arrow", "sb_h_double_arrow", "bd_double_arrow", "fd_double_arrow"):
        ang = {"sb_v_double_arrow": 0.0, "sb_h_double_arrow": math.pi / 2,
               "bd_double_arrow": -math.pi / 4, "fd_double_arrow": math.pi / 4}[kind]
        ca, sa = math.cos(ang), math.sin(ang)
        def rpt(dx, dy):
            return pt(12 + dx * ca - dy * sa, 12 + dx * sa + dy * ca)
        d.line([rpt(0, -8.5), rpt(0, 8.5)], fill=core, width=max(4, round(2.8 * u)))
        d.line([rpt(0, -8.5), rpt(0, 8.5)], fill=rim, width=max(2, round(1.5 * u)))
        poly_stroke_fill([rpt(0, -10.0), rpt(-3.2, -5.6), rpt(3.2, -5.6)])
        poly_stroke_fill([rpt(0, 10.0), rpt(-3.2, 5.6), rpt(3.2, 5.6)])
        xhot, yhot = size // 2, size // 2
    elif kind == "not-allowed":
        d.ellipse([pt(4.5, 4.5), pt(19.5, 19.5)], fill=core, outline=accent, width=max(3, round(2.0 * u)))
        d.line([pt(7.2, 7.2), pt(16.8, 16.8)], fill=rim, width=max(3, round(2.0 * u)))
        xhot, yhot = size // 2, size // 2
    else:  # grab / grabbing
        scale = 0.88 if kind == "grabbing" else 1.0
        cy = 13.0 if kind == "grabbing" else 12.0
        pts = [pt(12 + (x - 12) * scale, cy + (y - 12) * scale)
               for x, y in ((7, 9), (9.5, 6), (12, 6), (14.5, 6), (17, 9), (17.5, 16), (15, 19.5), (9, 19.5), (6.5, 15.5))]
        poly_stroke_fill(pts)
        xhot, yhot = size // 2, size // 2

    out = im.resize((size, size), Image.Resampling.LANCZOS)
    return out, max(0, min(size - 1, xhot)), max(0, min(size - 1, yhot))


def build_cursor_themes(data):
    sizes = (24, 32, 48)
    specs = (
        ("Bordeaux-Cursor", "Bordeaux", "DMZ-Black",
         lambda toks: {"core": rgba(toks["bg-1"]), "rim": rgba(toks["gold"]), "accent": rgba(toks["accent-hi"])}),
        ("Bordeaux-Cursor-Light", "Merlot-Day", "DMZ-White",
         lambda toks: {"core": rgba(toks["bg-2"]), "rim": rgba(toks["accent"]), "accent": rgba(toks["gold"])}),
    )
    primaries = (
        "left_ptr", "hand2", "xterm", "watch", "left_ptr_watch",
        "crosshair", "fleur", "sb_v_double_arrow", "sb_h_double_arrow",
        "bd_double_arrow", "fd_double_arrow", "not-allowed", "grab", "grabbing", "help",
    )
    for theme_name, variant, inherits, color_fn in specs:
        toks = tl.variant_tokens(data, variant)
        colors = color_fn(toks)
        root = ROOT / "icons" / theme_name
        cur_dir = root / "cursors"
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
    print("generated Bordeaux-Folders{,-Light} SVGs and Bordeaux-Cursor{,-Light} Xcursors")


if __name__ == "__main__":
    main()
