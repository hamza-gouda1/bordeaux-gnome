#!/usr/bin/env python3
# Copyright (C) Hamza Gouda
# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate Bordeaux Atelier folder icon themes (SVG) and PyCairo X11 cursor themes (Xcur)."""

import argparse
import math
import pathlib
import re
import shutil
import struct
import sys
import tempfile
import xml.etree.ElementTree as ET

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
        '<path d="M24.5 38 L32 30.8 L39.5 38 M26.5 36.5 V43.2 H30.5 V39 H33.5 V43.2 H37.5 V36.5" '
        'fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
    "user-home": "folder-home",
    "folder-desktop": (
        '<rect x="23" y="30" width="18" height="11.5" rx="2" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<path d="M28.5 44.5 H35.5 M32 41.5 V44.5" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round"/>'
    ),
    "user-desktop": "folder-desktop",
    "folder-documents": (
        '<path d="M26 29.5 H33.8 L38 33.7 V43.8 H26 Z" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linejoin="round"/>'
        '<path d="M33.8 29.5 V33.7 H38 M29 37 H35 M29 40.3 H35" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round"/>'
    ),
    "folder-download": (
        '<path d="M32 29.5 V39.8 M27.5 35.5 L32 40.2 L36.5 35.5 M25.5 43.2 H38.5" '
        'fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
    "folder-music": (
        '<path d="M29 41 V31.5 L38 29.5 V39" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="27" cy="41.5" r="2.2" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<circle cx="36" cy="39.5" r="2.2" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
    ),
    "folder-pictures": (
        '<rect x="23.5" y="30" width="17" height="13" rx="2" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<circle cx="28" cy="34.2" r="1.4" fill="{emblem}"/>'
        '<path d="M24.8 41.4 L29.5 36.5 L33 40 L35.5 37.5 L39.2 41.4" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linejoin="round"/>'
    ),
    "folder-videos": (
        '<rect x="23.5" y="30.5" width="17" height="12" rx="2.2" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<polygon points="30,33.7 36,36.5 30,39.3" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linejoin="round"/>'
    ),
    "folder-templates": (
        '<path d="M25.5 42.5 L38.5 29.5 V42.5 Z" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linejoin="round"/>'
        '<path d="M31.5 39.5 H35.5 V35.5" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
    ),
    "folder-publicshare": (
        '<circle cx="27" cy="36.5" r="2.1" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<circle cx="36.5" cy="31.5" r="2.1" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<circle cx="36.5" cy="41.5" r="2.1" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<path d="M28.9 35.5 L34.6 32.5 M28.9 37.5 L34.6 40.5" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round"/>'
    ),
    "folder-recent": (
        '<circle cx="32" cy="36.5" r="6.8" fill="none" stroke="{emblem}" stroke-width="{sw}"/>'
        '<path d="M32 32.5 V36.5 L35 38.5" fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
    "user-bookmarks": (
        '<path d="M32 29.5 L34.2 34 L39 34.7 L35.5 38.1 L36.3 43 L32 40.7 L27.7 43 L28.5 38.1 L25 34.7 L29.8 34 Z" '
        'fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linejoin="round"/>'
    ),
    "user-trash": (
        '<path d="M25.5 32 H38.5 M29 32 V29.8 H35 V32 M27 32 L28 43.5 H36 L37 32 M30.5 35 V40.5 M33.5 35 V40.5" '
        'fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
    ),
    "user-trash-full": (
        '<path d="M25.5 32 H38.5 M29 32 V29.8 H35 V32 M27 32 L28 43.5 H36 L37 32" '
        'fill="none" stroke="{emblem}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
        '<path d="M28.5 35.5 H35.5 L34.8 41.5 H29.2 Z" fill="{emblem}"/>'
    ),
}

SYMBOLIC_PLACES = {
    "folder-symbolic": '<path d="M2 3.5 C2 2.7 2.7 2 3.5 2 H6.6 L8.1 3.6 H12.5 C13.3 3.6 14 4.3 14 5.1 V12.5 C14 13.3 13.3 14 12.5 14 H3.5 C2.7 14 2 13.3 2 12.5 Z M2.4 5.6 H13.6" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>',
    "folder-home-symbolic": '<path d="M2.2 8 L8 2.6 L13.8 8 M4 6.8 V13.4 H6.7 V9.8 H9.3 V13.4 H12 V6.8" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>',
    "user-home-symbolic": "folder-home-symbolic",
    "folder-desktop-symbolic": '<rect x="2" y="2.5" width="12" height="8.5" rx="1.2" fill="none" stroke="#bebebe" stroke-width="1.35"/><path d="M5.5 13.5 H10.5 M8 11 V13.5" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round"/>',
    "user-desktop-symbolic": "folder-desktop-symbolic",
    "folder-documents-symbolic": '<path d="M3.5 2 H9.5 L12.5 5 V14 H3.5 Z M9.5 2 V5 H12.5 M5.6 8.2 H10.4 M5.6 11 H10.4" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>',
    "folder-download-symbolic": '<path d="M8 2.2 V10.2 M4.8 7.2 L8 10.6 L11.2 7.2 M3 13.5 H13" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>',
    "folder-music-symbolic": '<path d="M6 11.8 V3.6 L12.5 2.4 V10.6" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.5" cy="12" r="1.7" fill="none" stroke="#bebebe" stroke-width="1.35"/><circle cx="11" cy="10.8" r="1.7" fill="none" stroke="#bebebe" stroke-width="1.35"/>',
    "folder-pictures-symbolic": '<rect x="2" y="2.5" width="12" height="11" rx="1.4" fill="none" stroke="#bebebe" stroke-width="1.35"/><circle cx="5.2" cy="5.6" r="1.1" fill="#bebebe"/><path d="M2.6 11.8 L6.4 8 L9.2 10.8 L11.2 8.8 L13.4 11.8" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>',
    "folder-videos-symbolic": '<rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="#bebebe" stroke-width="1.35"/><polygon points="6.6,5.7 10.8,8 6.6,10.3" fill="none" stroke="#bebebe" stroke-width="1.3" stroke-linejoin="round"/>',
    "folder-templates-symbolic": '<path d="M3 13.2 L13 2.8 V13.2 Z" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>',
    "folder-publicshare-symbolic": '<circle cx="4" cy="8" r="1.6" fill="none" stroke="#bebebe" stroke-width="1.3"/><circle cx="11.5" cy="4" r="1.6" fill="none" stroke="#bebebe" stroke-width="1.3"/><circle cx="11.5" cy="12" r="1.6" fill="none" stroke="#bebebe" stroke-width="1.3"/><path d="M5.4 7.2 L10.1 4.8 M5.4 8.8 L10.1 11.2" stroke="#bebebe" stroke-width="1.3"/>',
    "folder-recent-symbolic": '<circle cx="8" cy="8" r="5.3" fill="none" stroke="#bebebe" stroke-width="1.35"/><path d="M8 4.8 V8.2 L10.5 9.8" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>',
    "user-bookmarks-symbolic": '<path d="M8 2.2 L9.7 5.8 L13.6 6.4 L10.8 9.1 L11.5 13.0 L8 11.1 L4.5 13.0 L5.2 9.1 L2.4 6.4 L6.3 5.8 Z" fill="none" stroke="#bebebe" stroke-width="1.3" stroke-linejoin="round"/>',
    "user-trash-symbolic": '<path d="M3 4.2 H13 M6 4.2 V2.5 H10 V4.2 M4.2 4.2 L5 13.5 H11 L11.8 4.2 M6.8 6.8 V11.2 M9.2 6.8 V11.2" fill="none" stroke="#bebebe" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
    "user-trash-full-symbolic": '<path d="M3 4.2 H13 M6 4.2 V2.5 H10 V4.2 M4.2 4.2 L5 13.5 H11 L11.8 4.2" fill="none" stroke="#bebebe" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 7 H10.4 L9.9 11.8 H6.1 Z" fill="#bebebe"/>',
}

SYMBOLIC_STATUS = {
    "audio-volume-high-symbolic": (
        '<path d="M2 6.2 H4.5 L8 3.2 V12.8 L4.5 9.8 H2 Z" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>'
        '<path d="M10.4 5.6 A3.2 3.2 0 0 1 10.4 10.4 M12.4 3.8 A5.8 5.8 0 0 1 12.4 12.2" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round"/>'
    ),
    "audio-volume-medium-symbolic": (
        '<path d="M2 6.2 H4.5 L8 3.2 V12.8 L4.5 9.8 H2 Z" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>'
        '<path d="M10.4 5.6 A3.2 3.2 0 0 1 10.4 10.4" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round"/>'
    ),
    "audio-volume-low-symbolic": (
        '<path d="M2 6.2 H4.5 L8 3.2 V12.8 L4.5 9.8 H2 Z" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>'
        '<path d="M10.2 6.6 A2 2 0 0 1 10.2 9.4" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round"/>'
    ),
    "audio-volume-muted-symbolic": (
        '<path d="M2 6.2 H4.5 L8 3.2 V12.8 L4.5 9.8 H2 Z" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>'
        '<path d="M10.5 6 L14 10 M14 6 L10.5 10" fill="none" stroke="#bebebe" stroke-width="1.4" stroke-linecap="round"/>'
    ),
    "audio-volume-overamplified-symbolic": (
        '<path d="M2 6.2 H4.5 L8 3.2 V12.8 L4.5 9.8 H2 Z" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linejoin="round"/>'
        '<path d="M9.7 6.2 A2.6 2.6 0 0 1 9.7 9.8 M11.2 4.5 A5 5 0 0 1 11.2 11.5 M12.7 2.9 A7.4 7.4 0 0 1 12.7 13.1" fill="none" stroke="#bebebe" stroke-width="1.2" stroke-linecap="round"/>'
    ),
    "display-brightness-symbolic": (
        '<circle cx="8" cy="8" r="2.7" fill="none" stroke="#bebebe" stroke-width="1.35"/>'
        '<path d="M8 2 V3.4 M8 12.6 V14 M2 8 H3.4 M12.6 8 H14 M3.8 3.8 L4.8 4.8 M11.2 11.2 L12.2 12.2 M12.2 3.8 L11.2 4.8 M4.8 11.2 L3.8 12.2" fill="none" stroke="#bebebe" stroke-width="1.35" stroke-linecap="round"/>'
    ),
}


def _rounded_rect_d(x, y, w, h, r):
    """Return an SVG rounded-rect subpath usable inside compound evenodd paths."""
    r = max(0.0, min(r, w / 2.0, h / 2.0))
    return (
        f"M{x + r:.2f} {y:.2f} H{x + w - r:.2f} "
        f"A{r:.2f} {r:.2f} 0 0 1 {x + w:.2f} {y + r:.2f} "
        f"V{y + h - r:.2f} "
        f"A{r:.2f} {r:.2f} 0 0 1 {x + w - r:.2f} {y + h:.2f} "
        f"H{x + r:.2f} "
        f"A{r:.2f} {r:.2f} 0 0 1 {x:.2f} {y + h - r:.2f} "
        f"V{y + r:.2f} "
        f"A{r:.2f} {r:.2f} 0 0 1 {x + r:.2f} {y:.2f} Z"
    )


def _rounded_frame_path(x, y, w, h, r, t, attrs='fill="#bebebe"'):
    """Hollow capsule rendered via fill-rule='evenodd' (immune to fill:fg symbolic overrides)."""
    outer = _rounded_rect_d(x, y, w, h, r)
    inner = _rounded_rect_d(x + t, y + t, w - 2.0 * t, h - 2.0 * t, max(0.4, r - t))
    return f'<path fill-rule="evenodd" {attrs} d="{outer} {inner}"/>'


def _build_battery_symbolics():
    """Horizontal architectural battery and emerald charging symbolic icons."""
    out = {}
    for lvl in range(0, 101, 10):
        if lvl <= 10:
            crit = 'class="error" fill="#FF453A"'
            shell = (
                _rounded_frame_path(0.8, 3.6, 12.4, 8.8, 2.3, 1.35, crit)
                + f'<rect x="13.7" y="6.1" width="1.4" height="3.8" rx="0.7" {crit}/>'
            )
            w = 1.1 if lvl == 0 else 1.5
            bar = f'<rect x="2.8" y="5.6" width="{w}" height="4.8" rx="0.85" {crit}/>'
        else:
            shell = (
                _rounded_frame_path(0.8, 3.6, 12.4, 8.8, 2.3, 1.35)
                + '<rect x="13.7" y="6.1" width="1.4" height="3.8" rx="0.7" fill="#bebebe"/>'
            )
            w = max(1.2, round(8.4 * lvl / 100.0, 2))
            fill_attr = 'class="warning" fill="#E5B46E"' if lvl == 20 else 'fill="#bebebe"'
            bar = f'<rect x="2.8" y="5.6" width="{w}" height="4.8" rx="0.85" {fill_attr}/>'
        out[f"battery-level-{lvl}-symbolic"] = shell + bar

        ok = 'class="success" fill="#1FA855"'
        ch_shell = (
            _rounded_frame_path(0.4, 3.2, 9.8, 9.6, 2.3, 1.45, ok)
            + f'<rect x="10.55" y="6.0" width="1.1" height="4.0" rx="0.55" {ok}/>'
        )
        ch_w = max(1.4, round(5.9 * lvl / 100.0, 2))
        ch_bar = f'<rect x="2.35" y="5.15" width="{ch_w}" height="5.7" rx="0.85" {ok}/>'
        bolt = f'<path d="M14.7 2.0 L11.9 8.5 H13.8 L12.7 14.0 L15.9 7.2 H14.0 Z" {ok}/>'
        out[f"battery-level-{lvl}-charging-symbolic"] = ch_shell + ch_bar + bolt

    ok = 'class="success" fill="#1FA855"'
    out["battery-level-100-charged-symbolic"] = (
        _rounded_frame_path(0.6, 3.2, 12.6, 9.6, 2.3, 1.45, ok)
        + f'<rect x="13.6" y="6.0" width="1.5" height="4.0" rx="0.7" {ok}/>'
        + f'<rect x="2.6" y="5.2" width="8.6" height="5.6" rx="0.85" {ok}/>'
    )
    aliases = {
        "battery-full-charged-symbolic": "battery-level-100-charged-symbolic",
        "battery-full-charging-symbolic": "battery-level-100-charging-symbolic",
        "battery-good-charging-symbolic": "battery-level-70-charging-symbolic",
        "battery-low-charging-symbolic": "battery-level-30-charging-symbolic",
        "battery-caution-charging-symbolic": "battery-level-10-charging-symbolic",
        "battery-empty-charging-symbolic": "battery-level-0-charging-symbolic",
        "battery-full-symbolic": "battery-level-100-symbolic",
        "battery-good-symbolic": "battery-level-70-symbolic",
        "battery-low-symbolic": "battery-level-30-symbolic",
        "battery-caution-symbolic": "battery-level-10-symbolic",
        "battery-empty-symbolic": "battery-level-0-symbolic",
    }
    for legacy, target in aliases.items():
        out[legacy] = out[target]
    return out


SYMBOLIC_STATUS.update(_build_battery_symbolics())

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


def render_folder_svg(name, style, is_open=False):
    glyph = FOLDER_GLYPHS[name]
    if glyph in FOLDER_GLYPHS:
        glyph = FOLDER_GLYPHS[glyph]
    glyph_svg = glyph.format(emblem=style["emblem"], sw=style["sw"]) if glyph else ""

    front_top = 24 if is_open else 20
    paper_y = 14.5 if is_open else 16.5

    if style["classic"]:
        return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="back" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["back_hi"]}"/>
      <stop offset="100%" stop-color="{style["back_lo"]}"/>
    </linearGradient>
    <linearGradient id="front" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["front_hi"]}"/>
      <stop offset="100%" stop-color="{style["front_lo"]}"/>
    </linearGradient>
  </defs>
  <rect x="7" y="51.5" width="50" height="4" rx="2" fill="#000000" fill-opacity="0.22"/>
  <path d="M8 14 C8 11.8 9.8 10 12 10 H24.5 C26.1 10 27.6 10.7 28.6 12 L31.2 15.2 H52 C54.2 15.2 56 17 56 19.2 V28 H8 Z" fill="url(#back)"/>
  <rect x="11" y="{paper_y}" width="42" height="10" rx="2.2" fill="{style["paper"]}" fill-opacity="0.90"/>
  <path d="M7 {front_top} C7 {front_top - 2} 8.6 {front_top - 3.5} 10.5 {front_top - 3.5} H53.5 C55.4 {front_top - 3.5} 57 {front_top - 2} 57 {front_top} V48.5 C57 51.5 54.5 54 51.5 54 H12.5 C9.5 54 7 51.5 7 48.5 Z" fill="url(#front)"/>
  <path d="M10.5 {front_top - 3.0} H53.5" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1" stroke-linecap="round"/>
  <rect x="12" y="{front_top - 1}" width="11" height="2" rx="1" fill="{style["spine"]}"/>
  {glyph_svg}
</svg>
"""

    return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="back" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["back_hi"]}"/>
      <stop offset="100%" stop-color="{style["back_lo"]}"/>
    </linearGradient>
    <linearGradient id="front" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["front_hi"]}"/>
      <stop offset="100%" stop-color="{style["front_lo"]}"/>
    </linearGradient>
  </defs>
  <rect x="8" y="52.5" width="48" height="3.2" rx="1.6" fill="#000000" fill-opacity="0.26"/>
  <path d="M8 14 C8 11.8 9.8 10 12 10 H24.5 C26.1 10 27.6 10.7 28.6 12 L31.2 15.2 H52 C54.2 15.2 56 17 56 19.2 V28 H8 Z" fill="url(#back)" stroke="{style["border"]}" stroke-width="1.2"/>
  <rect x="12" y="{paper_y}" width="40" height="8" rx="1.8" fill="{style["paper"]}" fill-opacity="0.82"/>
  <path d="M7 {front_top} C7 {front_top - 2} 8.6 {front_top - 3.5} 10.5 {front_top - 3.5} H53.5 C55.4 {front_top - 3.5} 57 {front_top - 2} 57 {front_top} V48.5 C57 51.5 54.5 54 51.5 54 H12.5 C9.5 54 7 51.5 7 48.5 Z" fill="url(#front)" stroke="{style["border"]}" stroke-width="1.3"/>
  <path d="M10.5 {front_top - 2.6} H53.5" stroke="{style["top_rim"]}" stroke-opacity="{style["top_opacity"]}" stroke-width="1" stroke-linecap="round"/>
  <rect x="11.5" y="{front_top - 0.5}" width="12" height="1.8" rx="0.9" fill="{style["spine"]}"/>
  {glyph_svg}
</svg>
"""


def render_trash_svg(style, full=False):
    stroke_attr = f' stroke="{style["border"]}" stroke-width="1.25"' if not style["classic"] else ""
    paper_svg = (
        f'  <path d="M21 20 L25.5 9.5 L38 12 L35.5 20 Z" fill="{style["paper"]}" fill-opacity="0.92"{stroke_attr}/>\n'
        f'  <path d="M29.5 20 L33 11 L43 13.5 L40.5 20 Z" fill="{style["paper"]}" fill-opacity="0.78"/>\n'
    ) if full else ""
    return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="lid" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["back_hi"]}"/>
      <stop offset="100%" stop-color="{style["back_lo"]}"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["front_hi"]}"/>
      <stop offset="100%" stop-color="{style["front_lo"]}"/>
    </linearGradient>
  </defs>
  <rect x="16" y="53" width="32" height="3.2" rx="1.6" fill="#000000" fill-opacity="0.26"/>
{paper_svg}  <path d="M25.5 15.5 C25.5 13.8 26.8 12.5 28.5 12.5 H35.5 C37.2 12.5 38.5 13.8 38.5 15.5 V18 H25.5 Z" fill="url(#lid)"{stroke_attr}/>
  <path d="M16.5 20.5 L19.8 50.2 C20.1 52.4 21.9 54 24.1 54 H39.9 C42.1 54 43.9 52.4 44.2 50.2 L47.5 20.5 Z" fill="url(#body)"{stroke_attr}/>
  <rect x="14" y="16.5" width="36" height="5.5" rx="2.7" fill="url(#lid)"{stroke_attr}/>
  <path d="M17.5 17.7 H46.5" stroke="{style["top_rim"]}" stroke-opacity="{style["top_opacity"]}" stroke-width="1" stroke-linecap="round"/>
  <rect x="20" y="23.5" width="24" height="2" rx="1" fill="{style["spine"]}"/>
  <path d="M25.5 29.5 V47.5 M32 29.5 V47.5 M38.5 29.5 V47.5" stroke="{style["emblem"]}" stroke-opacity="0.45" stroke-width="2" stroke-linecap="round"/>
</svg>
"""


def render_drive_svg(style, removable=False):
    stroke_attr = f' stroke="{style["border"]}" stroke-width="1.25"' if not style["classic"] else ""
    usb_plug = (
        f'  <rect x="22" y="8" width="20" height="8" rx="1.6" fill="url(#back)"{stroke_attr}/>\n'
        f'  <rect x="25.5" y="10.2" width="4.5" height="3.2" rx="0.7" fill="{style["emblem"]}" fill-opacity="0.55"/>\n'
        f'  <rect x="34" y="10.2" width="4.5" height="3.2" rx="0.7" fill="{style["emblem"]}" fill-opacity="0.55"/>\n'
    ) if removable else ""
    top_y = 14.5 if removable else 12.0
    body_h = 38.5 if removable else 41.0
    return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="back" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["back_hi"]}"/>
      <stop offset="100%" stop-color="{style["back_lo"]}"/>
    </linearGradient>
    <linearGradient id="front" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["front_hi"]}"/>
      <stop offset="100%" stop-color="{style["front_lo"]}"/>
    </linearGradient>
  </defs>
  <rect x="13" y="53" width="38" height="3.2" rx="1.6" fill="#000000" fill-opacity="0.26"/>
{usb_plug}  <rect x="12" y="{top_y}" width="40" height="{body_h}" rx="5" fill="url(#front)"{stroke_attr}/>
  <rect x="14.5" y="{top_y + 2.5}" width="35" height="{body_h - 14}" rx="3.2" fill="url(#back)" fill-opacity="0.65"/>
  <path d="M16.5 {top_y + 1.2} H47.5" stroke="{style["top_rim"]}" stroke-opacity="{style["top_opacity"]}" stroke-width="1" stroke-linecap="round"/>
  <circle cx="32" cy="{top_y + 13.5}" r="7" fill="none" stroke="{style["emblem"]}" stroke-opacity="0.48" stroke-width="1.6"/>
  <circle cx="32" cy="{top_y + 13.5}" r="2.2" fill="{style["emblem"]}" fill-opacity="0.55"/>
  <rect x="16" y="45.2" width="22" height="2.4" rx="1.2" fill="{style["spine"]}"/>
  <circle cx="45" cy="46.4" r="1.8" fill="{style["paper"]}"/>
</svg>
"""


def render_files_app_svg(style):
    stroke_attr = f' stroke="{style["border"]}" stroke-width="1.25"' if not style["classic"] else ""
    return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="shell" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["back_hi"]}"/>
      <stop offset="100%" stop-color="{style["back_lo"]}"/>
    </linearGradient>
    <linearGradient id="drawer" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{style["front_hi"]}"/>
      <stop offset="100%" stop-color="{style["front_lo"]}"/>
    </linearGradient>
  </defs>
  <rect x="10" y="53" width="44" height="3.2" rx="1.6" fill="#000000" fill-opacity="0.26"/>
  <rect x="9" y="10" width="46" height="44" rx="6" fill="url(#shell)"{stroke_attr}/>
  <path d="M14 11.3 H50" stroke="{style["top_rim"]}" stroke-opacity="{style["top_opacity"]}" stroke-width="1" stroke-linecap="round"/>
  <rect x="13" y="14" width="38" height="17" rx="3.4" fill="url(#drawer)"{stroke_attr}/>
  <rect x="13" y="34" width="38" height="16.5" rx="3.4" fill="url(#drawer)"{stroke_attr}/>
  <rect x="16.5" y="15.8" width="14" height="2" rx="1" fill="{style["spine"]}"/>
  <rect x="25" y="21.5" width="14" height="3" rx="1.5" fill="{style["paper"]}" fill-opacity="0.92"/>
  <rect x="25" y="40.8" width="14" height="3" rx="1.5" fill="{style["paper"]}" fill-opacity="0.92"/>
</svg>
"""


def _num(v):
    return f"{v:.2f}".rstrip("0").rstrip(".") if abs(v) >= 0.005 else "0"


def _flatten_arc(x0, y0, r, large, sweep, x1, y1):
    """Points along a circular SVG arc (rx == ry), start excluded."""
    dx, dy = (x1 - x0) / 2.0, (y1 - y0) / 2.0
    half = math.hypot(dx, dy)
    r = max(r, half)
    off = math.sqrt(max(0.0, r * r - half * half)) / (half or 1.0)
    sign = 1.0 if large != sweep else -1.0
    cx = (x0 + x1) / 2.0 - sign * off * dy
    cy = (y0 + y1) / 2.0 + sign * off * dx
    a0, a1 = math.atan2(y0 - cy, x0 - cx), math.atan2(y1 - cy, x1 - cx)
    if sweep and a1 < a0:
        a1 += math.tau
    elif not sweep and a1 > a0:
        a1 -= math.tau
    steps = max(2, math.ceil(abs(a1 - a0) / math.radians(10)))
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / steps), cy + r * math.sin(a0 + (a1 - a0) * i / steps))
            for i in range(1, steps + 1)]


def _flatten_path(d):
    """[(points, closed)] for the absolute M L H V C A Z paths used by the symbolics."""
    toks = re.findall(r"[A-Za-z]|-?\d*\.?\d+", d)
    out, pts, cmd, i = [], [], "", 0

    def take(n):
        nonlocal i
        vals = [float(v) for v in toks[i:i + n]]
        i += n
        return vals

    while i < len(toks):
        if toks[i].isalpha():
            cmd = toks[i]
            i += 1
        if cmd == "M":
            if len(pts) > 1:
                out.append((pts, False))
            pts = [tuple(take(2))]
            cmd = "L"
        elif cmd == "L":
            pts.append(tuple(take(2)))
        elif cmd == "H":
            pts.append((take(1)[0], pts[-1][1]))
        elif cmd == "V":
            pts.append((pts[-1][0], take(1)[0]))
        elif cmd == "C":
            x0, y0 = pts[-1]
            x1, y1, x2, y2, x3, y3 = take(6)
            for k in range(1, 7):
                t = k / 6.0
                m = 1.0 - t
                pts.append(tuple(m**3 * a + 3 * m * m * t * b + 3 * m * t * t * c + t**3 * e
                                 for a, b, c, e in ((x0, x1, x2, x3), (y0, y1, y2, y3))))
        elif cmd == "A":
            x0, y0 = pts[-1]
            rx, _ry, _rot, large, sweep, x1, y1 = take(7)
            pts.extend(_flatten_arc(x0, y0, rx, bool(large), bool(sweep), x1, y1))
        elif cmd == "Z":
            out.append((pts, True))
            pts = [pts[0]]
        else:
            raise ValueError(f"unsupported path command {cmd!r} in {d!r}")
    if len(pts) > 1:
        out.append((pts, False))
    return out


def _capsule(p0, p1, hw):
    """Round-capped segment. Every capsule winds the same way, so overlaps stay filled."""
    (x0, y0), (x1, y1) = p0, p1
    length = math.hypot(x1 - x0, y1 - y0)
    if length < 1e-6:
        return ""
    nx, ny = -(y1 - y0) / length * hw, (x1 - x0) / length * hw
    h = _num(hw)
    return (f"M{_num(x0 - nx)} {_num(y0 - ny)}L{_num(x1 - nx)} {_num(y1 - ny)}"
            f"A{h} {h} 0 0 1 {_num(x1 + nx)} {_num(y1 + ny)}L{_num(x0 + nx)} {_num(y0 + ny)}"
            f"A{h} {h} 0 0 1 {_num(x0 - nx)} {_num(y0 - ny)}Z")


def expand_strokes(body):
    """Turn stroked shapes into filled outlines.

    GTK and St recolour a symbolic icon with `rect,circle,path {fill: fg !important}`.
    That overrides fill="none" and never touches strokes, so a stroked icon comes out
    as a solid blob with fixed grey edges. Only filled shapes recolour correctly.
    """
    out = []
    for el in ET.fromstring(f"<g>{body}</g>"):
        a = dict(el.attrib)
        if "stroke" not in a:
            out.append(ET.tostring(el, encoding="unicode").replace(" />", "/>"))
            continue
        colour, width = a["stroke"], float(a["stroke-width"])
        if el.tag == "rect":
            x, y, w, h = (float(a[k]) for k in ("x", "y", "width", "height"))
            out.append(_rounded_frame_path(
                x - width / 2, y - width / 2, w + width, h + width,
                float(a.get("rx", 0)) + width / 2, width, f'fill="{colour}"'))
            continue
        if el.tag == "circle":
            cx, cy, rad = (float(a[k]) for k in ("cx", "cy", "r"))
            ring = "".join(
                f"M{_num(cx - q)} {_num(cy)}A{_num(q)} {_num(q)} 0 1 1 {_num(cx + q)} {_num(cy)}"
                f"A{_num(q)} {_num(q)} 0 1 1 {_num(cx - q)} {_num(cy)}Z"
                for q in (rad + width / 2, rad - width / 2))
            out.append(f'<path fill-rule="evenodd" fill="{colour}" d="{ring}"/>')
            continue
        if el.tag == "polygon":
            nums = [float(v) for v in re.findall(r"-?\d*\.?\d+", a["points"])]
            runs = [(list(zip(nums[::2], nums[1::2])), True)]
        else:
            runs = _flatten_path(a["d"])
        d = ""
        for pts, closed in runs:
            for p0, p1 in zip(pts, pts[1:] + ([pts[0]] if closed else [])):
                d += _capsule(p0, p1, width / 2)
        out.append(f'<path fill="{colour}" d="{d}"/>')
    return "".join(out)


def render_symbolic_svg(body):
    body = expand_strokes(body)
    return f"""<!-- Copyright (C) Hamza Gouda -->
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
  {body}
</svg>
"""


def build_folder_themes(data, out_root=None):
    target_root = out_root or ROOT
    bordeaux = tl.variant_tokens(data, "Bordeaux")
    merlot = tl.variant_tokens(data, "Merlot-Day")

    specs = (
        ("Bordeaux-Folders", "Papirus-Dark,Yaru-dark,Yaru,hicolor", "Smoked Alcantara architectural folders & clean symbolics", {
            "back_hi": "#6A4854", "back_lo": "#49323B",
            "front_hi": "#523843", "front_lo": "#38272E",
            "border": "#8F6E79", "top_rim": "#FFF4F0", "top_opacity": "0.22",
            "spine": "#B83856", "paper": "#ECE3DE", "emblem": "#F2EAE6", "sw": "1.65", "classic": False,
        }),
        ("Bordeaux-Folders-Light", "Papirus,Yaru,hicolor", "Ivory Linen architectural folders & clean symbolics", {
            "back_hi": "#DDD1BF", "back_lo": "#CCBFA9",
            "front_hi": "#F4EDE3", "front_lo": "#E6DCD0",
            "border": "#B8A692", "top_rim": "#FFFFFF", "top_opacity": "0.85",
            "spine": "#7A1C34", "paper": "#FFFFFF", "emblem": "#2B1A1E", "sw": "1.65", "classic": False,
        }),
        ("Bordeaux-Minimal", "Papirus-Dark,Yaru-dark,Yaru,hicolor", "Monochrome Graphite architectural folders", {
            "back_hi": "#5E575B", "back_lo": "#423D40",
            "front_hi": "#4A4548", "front_lo": "#343033",
            "border": "#857A7E", "top_rim": "#FFFFFF", "top_opacity": "0.18",
            "spine": "#B83348", "paper": "#E6E2E0", "emblem": "#EAE5E2", "sw": "1.55", "classic": False,
        }),
        ("Bordeaux-Folders-Classic", "Papirus-Dark,Yaru-dark,Yaru,hicolor", "Classic v1 warm burgundy folder icons", {
            "back_hi": hexc(bordeaux["accent"]), "back_lo": hexc(bordeaux["accent-press"]),
            "front_hi": hexc(bordeaux["accent-hi"]), "front_lo": hexc(bordeaux["accent"]),
            "border": hexc(bordeaux["accent-press"]), "top_rim": "#FFFFFF", "top_opacity": "0.22",
            "spine": hexc(bordeaux["gold"]), "paper": hexc(bordeaux["on-accent"]),
            "emblem": hexc(bordeaux["on-accent"]), "sw": "2.0", "classic": True,
        }),
        ("Bordeaux-Folders-Classic-Light", "Papirus,Yaru,hicolor", "Classic v1 warm merlot & ivory folder icons", {
            "back_hi": hexc(merlot["accent"]), "back_lo": hexc(merlot["accent-press"]),
            "front_hi": hexc(merlot["accent-hi"]), "front_lo": hexc(merlot["accent"]),
            "border": hexc(merlot["accent-press"]), "top_rim": "#FFFFFF", "top_opacity": "0.22",
            "spine": hexc(merlot["gold"]), "paper": hexc(merlot["on-accent"]),
            "emblem": hexc(merlot["on-accent"]), "sw": "2.0", "classic": True,
        }),
    )
    fixed_drives = (
        "drive-harddisk",
        "drive-harddisk-solidstate",
        "drive-harddisk-system",
    )
    removable_drives = (
        "drive-harddisk-usb",
        "drive-removable-media",
        "drive-removable-media-usb",
        "media-removable",
        "media-flash",
    )
    for theme_name, inherits, comment, style in specs:
        root = target_root / "icons" / theme_name
        places = root / "scalable" / "places"
        devices = root / "scalable" / "devices"
        apps_dir = root / "scalable" / "apps"
        status = root / "scalable" / "status"
        for d in (places, devices, apps_dir, status):
            d.mkdir(parents=True, exist_ok=True)
        index = "\n".join([
            "# Copyright (C) Hamza Gouda",
            "# SPDX-License-Identifier: GPL-3.0-or-later",
            "[Icon Theme]",
            f"Name={theme_name}",
            f"Comment={comment}",
            f"Inherits={inherits}",
            "Example=folder",
            "Directories=scalable/places,scalable/devices,scalable/apps,scalable/status",
            "",
            "[scalable/places]",
            "Context=Places",
            "Size=64",
            "MinSize=16",
            "MaxSize=256",
            "Type=Scalable",
            "",
            "[scalable/devices]",
            "Context=Devices",
            "Size=64",
            "MinSize=16",
            "MaxSize=256",
            "Type=Scalable",
            "",
            "[scalable/apps]",
            "Context=Applications",
            "Size=64",
            "MinSize=16",
            "MaxSize=256",
            "Type=Scalable",
            "",
            "[scalable/status]",
            "Context=Status",
            "Size=16",
            "MinSize=16",
            "MaxSize=64",
            "Type=Scalable",
            "",
        ])
        (root / "index.theme").write_text(index, encoding="utf-8")
        for icon_name in FOLDER_GLYPHS:
            if icon_name in ("user-trash", "user-trash-full"):
                svg = render_trash_svg(style, full=(icon_name == "user-trash-full"))
            else:
                svg = render_folder_svg(icon_name, style, is_open=(icon_name in ("folder-open", "folder-visiting")))
            (places / f"{icon_name}.svg").write_text(svg, encoding="utf-8")
        drive_fixed_svg = render_drive_svg(style, removable=False)
        drive_removable_svg = render_drive_svg(style, removable=True)
        for dname in fixed_drives:
            (devices / f"{dname}.svg").write_text(drive_fixed_svg, encoding="utf-8")
        for dname in removable_drives:
            (devices / f"{dname}.svg").write_text(drive_removable_svg, encoding="utf-8")
        files_svg = render_files_app_svg(style)
        for aname in ("org.gnome.Nautilus", "system-file-manager"):
            (apps_dir / f"{aname}.svg").write_text(files_svg, encoding="utf-8")
        for sym_name, sym_body in SYMBOLIC_PLACES.items():
            if sym_body in SYMBOLIC_PLACES:
                sym_body = SYMBOLIC_PLACES[sym_body]
            (places / f"{sym_name}.svg").write_text(render_symbolic_svg(sym_body), encoding="utf-8")
        for sym_name, sym_body in SYMBOLIC_STATUS.items():
            (status / f"{sym_name}.svg").write_text(render_symbolic_svg(sym_body), encoding="utf-8")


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
    # The help badge is filled with the accent: use whichever of core/rim is lighter on it.
    glyph_c = max(core_c, rim_c, key=lambda c: sum(c[:3])) if kind == "help" else rim_c
    cr.set_source_rgba(*glyph_c)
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

    elif kind in ("xterm", "vertical-text"):
        cr.save()
        if kind == "vertical-text":
            cr.translate(12.0, 12.0)
            cr.rotate(math.pi / 2.0)
            cr.translate(-12.0, -12.0)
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
        cr.restore()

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
        cr.arc(12, 12, 7.3, 0, math.tau)
        cr.set_source_rgba(*rim)
        cr.set_line_width(3.0)
        cr.stroke()
        cr.arc(12, 12, 7.1, 0, math.tau)
        _stroke_fill(cr, core, accent, 1.7)
        cr.move_to(7.5, 7.5)
        cr.line_to(16.5, 16.5)
        cr.set_source_rgba(*rim)
        cr.set_line_width(1.9)
        cr.set_line_cap(cairo.LINE_CAP_ROUND)
        cr.stroke()

    elif kind in ("zoom-in", "zoom-out"):
        # Handle first, two-tone like every other glyph, so it survives any backdrop.
        cr.set_line_cap(cairo.LINE_CAP_ROUND)
        for lw, col in ((4.0, rim), (1.9, core)):
            cr.move_to(14.6, 14.6)
            cr.line_to(19.2, 19.2)
            cr.set_source_rgba(*col)
            cr.set_line_width(lw)
            cr.stroke()
        cr.arc(10.5, 10.5, 5.2, 0, math.tau)
        _stroke_fill(cr, core, rim, 1.2)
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


CURSOR_SIZES = (24, 32, 48, 64)
CURSOR_PRIMARIES = (
    "left_ptr", "hand2", "xterm", "vertical-text", "watch", "left_ptr_watch",
    "crosshair", "plus", "fleur",
    "sb_v_double_arrow", "sb_h_double_arrow", "bd_double_arrow", "fd_double_arrow",
    "col-resize", "row-resize",
    "left_side", "right_side", "top_side", "bottom_side",
    "top_left_corner", "top_right_corner", "bottom_left_corner", "bottom_right_corner",
    "not-allowed", "grab", "grabbing", "help",
    "copy", "link", "context-menu", "zoom-in", "zoom-out", "pencil", "color-picker",
)
CURSOR_ANIMATED = {"watch", "left_ptr_watch"}


def cursor_specs(data):
    bordeaux_toks = tl.variant_tokens(data, "Bordeaux")
    return (
        ("Bordeaux-Cursor", "DMZ-Black,Yaru,hicolor", {
            "core": (15, 12, 13, 255),
            "rim": (246, 243, 241, 255),
            "accent": rgba(bordeaux_toks["accent-hi"]),
        }),
        ("Bordeaux-Cursor-Light", "DMZ-White,Yaru,hicolor", {
            "core": (250, 248, 246, 255),
            "rim": (24, 18, 20, 255),
            "accent": rgba(bordeaux_toks["accent"]),
        }),
        ("Bordeaux-Cursor-Alabaster", "DMZ-White,Yaru,hicolor", {
            "core": (248, 246, 244, 255),
            "rim": (15, 12, 13, 255),
            "accent": rgba(bordeaux_toks["accent-hi"]),
        }),
        # Vintage is the preserved v1 look: fixed colours, so palette changes leave it alone.
        ("Bordeaux-Cursor-Vintage", "DMZ-Black,Yaru,hicolor", {
            "core": rgba("#151112"),
            "rim": rgba("#C9AE86"),
            "accent": rgba("#A8354F"),
        }),
        ("Bordeaux-Cursor-Vintage-Light", "DMZ-White,Yaru,hicolor", {
            "core": rgba("#FDFBF7"),
            "rim": rgba("#7A1C34"),
            "accent": rgba("#936E38"),
        }),
    )


def cursor_index_text(theme_name, inherits):
    return "\n".join([
        "# Copyright (C) Hamza Gouda",
        "# SPDX-License-Identifier: GPL-3.0-or-later",
        "[Icon Theme]",
        f"Name={theme_name}",
        f"Inherits={inherits}",
        "",
    ])


def build_cursor_themes(data):
    sizes = CURSOR_SIZES
    specs = cursor_specs(data)
    primaries = CURSOR_PRIMARIES
    animated = CURSOR_ANIMATED
    n_frames = 12
    frame_delay_ms = 55

    for theme_name, inherits, colors in specs:
        root = ROOT / "icons" / theme_name
        cur_dir = root / "cursors"
        if cur_dir.exists():
            shutil.rmtree(cur_dir)
        cur_dir.mkdir(parents=True, exist_ok=True)
        (root / "index.theme").write_text(cursor_index_text(theme_name, inherits), encoding="utf-8")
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


def check_all(data):
    stale = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp_root = pathlib.Path(tmp)
        build_folder_themes(data, out_root=tmp_root)
        for gen_path in sorted(tmp_root.rglob("*")):
            if not gen_path.is_file():
                continue
            rel = gen_path.relative_to(tmp_root)
            live = ROOT / rel
            if not live.is_file() or live.read_text(encoding="utf-8") != gen_path.read_text(encoding="utf-8"):
                stale.append(str(rel))

    for theme_name, inherits, _colors in cursor_specs(data):
        tdir = ROOT / "icons" / theme_name
        idx = tdir / "index.theme"
        cur_theme = tdir / "cursor.theme"
        if not idx.is_file() or idx.read_text(encoding="utf-8") != cursor_index_text(theme_name, inherits):
            stale.append(f"icons/{theme_name}/index.theme")
        want_ct = f"[Icon Theme]\nInherits={theme_name}\n"
        if not cur_theme.is_file() or cur_theme.read_text(encoding="utf-8") != want_ct:
            stale.append(f"icons/{theme_name}/cursor.theme")
        cur_dir = tdir / "cursors"
        for cname in CURSOR_PRIMARIES:
            cpath = cur_dir / cname
            if not cpath.is_file() or cpath.is_symlink():
                stale.append(f"icons/{theme_name}/cursors/{cname}")
                continue
            raw = cpath.read_bytes()
            if len(raw) < XCUR_HEADER_SIZE:
                stale.append(f"icons/{theme_name}/cursors/{cname}")
                continue
            magic, hdr, ver, ntoc = struct.unpack_from("<4sIII", raw, 0)
            want_toc = len(CURSOR_SIZES) * (12 if cname in CURSOR_ANIMATED else 1)
            if (magic, hdr, ver, ntoc) != (XCUR_MAGIC, XCUR_HEADER_SIZE, XCUR_VERSION, want_toc):
                stale.append(f"icons/{theme_name}/cursors/{cname}")
                continue
            sizes_seen = {struct.unpack_from("<III", raw, 16 + i * 12)[1] for i in range(ntoc)}
            if sizes_seen != set(CURSOR_SIZES):
                stale.append(f"icons/{theme_name}/cursors/{cname}")
        for alias, target in CURSOR_SYMLINKS.items():
            link = cur_dir / alias
            if not link.is_symlink() or link.readlink() != pathlib.Path(target) or not (cur_dir / target).is_file():
                stale.append(f"icons/{theme_name}/cursors/{alias}")
    return stale


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="exit 1 if icons/ or cursors differ from generator")
    args = ap.parse_args()

    data = tl.load()
    if args.check:
        stale = check_all(data)
        if stale:
            print("stale icons/cursors (run tools/make_icons.py):", *stale, sep="\n  ", file=sys.stderr)
            sys.exit(1)
        print("5 icon themes and 5 cursor themes up to date")
        return

    build_folder_themes(data)
    build_cursor_themes(data)
    print("generated 5 icon themes and 5 PyCairo Bordeaux-Cursor themes")


if __name__ == "__main__":
    main()
