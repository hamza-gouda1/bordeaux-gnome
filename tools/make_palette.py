#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Draw docs/palette.svg from tokens/tokens.toml."""
import argparse
import pathlib
import sys
from xml.sax.saxutils import escape

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import tokenlib as tl  # noqa: E402

SWATCHES = [
    ("view", "bg-0"),
    ("window", "bg-1"),
    ("header", "bg-2"),
    ("sidebar", "sidebar"),
    ("accent", "accent"),
    ("lit", "accent-hi"),
    ("gold", "gold"),
    ("text", "fg-0"),
]


def render():
    data = tl.load()
    shell = tl.variant_tokens(data, "Bordeaux")
    variants = list(data["variant"].items())

    W, ROW, SW, GAP, X0 = 960, 104, 88, 6, 176
    H = 62 + ROW * len(variants)
    FONT = "'Geist', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
    MONO = "'Geist Mono', ui-monospace, monospace"

    out = [
        "<!-- SPDX-License-Identifier: GPL-3.0-or-later -->",
        "<!-- Copyright (C) Hamza Gouda -->",
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="{FONT}">',
        f'<rect width="{W}" height="{H}" rx="16" fill="{shell["bg-0"]}" stroke="{shell["border"]}" stroke-width="1"/>',
        f'<circle cx="31" cy="27" r="3" fill="{shell["gold"]}"/>',
        f'<text x="42" y="31" font-size="11" font-weight="600" letter-spacing="1.5" fill="{shell["gold-text"]}">BORDEAUX ATELIER PALETTE</text>',
    ]

    for i, (name, meta) in enumerate(variants):
        colors = tl.variant_tokens(data, name)
        y = 58 + i * ROW
        out.append(
            f'<rect x="20" y="{y - 8}" width="{W - 40}" height="{ROW - 12}" rx="12" fill="{shell["bg-1"]}" stroke="{shell["border"]}" stroke-opacity="0.7"/>'
        )
        out.append(
            f'<text x="36" y="{y + 24}" font-size="15" font-weight="600" fill="{shell["fg-0"]}">{escape(name.replace("-", " "))}</text>'
        )
        out.append(
            f'<text x="36" y="{y + 44}" font-size="11.5" fill="{shell["fg-2"]}">{escape(meta["scheme"])} · {escape(meta["description"])}</text>'
        )
        for j, (label, key) in enumerate(SWATCHES):
            x = X0 + j * (SW + GAP)
            c = colors[key]
            out.append(
                f'<rect x="{x}" y="{y + 2}" width="{SW}" height="46" rx="8" fill="{c}" stroke="{shell["border-strong"]}" stroke-opacity="0.55"/>'
            )
            out.append(f'<text x="{x + 2}" y="{y + 64}" font-size="10.5" fill="{shell["fg-1"]}">{label}</text>')
            out.append(
                f'<text x="{x + SW - 2}" y="{y + 64}" font-size="10" font-family="{MONO}" text-anchor="end" fill="{shell["fg-2"]}">{c.upper()}</text>'
            )

    out.append("</svg>")
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="fail if docs/palette.svg is stale")
    args = ap.parse_args()

    out_path = ROOT / "docs" / "palette.svg"
    rendered = render()
    if args.check:
        if not out_path.is_file() or out_path.read_text(encoding="utf-8") != rendered:
            print("stale palette (run tools/make_palette.py): docs/palette.svg", file=sys.stderr)
            sys.exit(1)
        print("docs/palette.svg up to date")
    else:
        (ROOT / "docs").mkdir(exist_ok=True)
        out_path.write_text(rendered, encoding="utf-8")
        print("wrote docs/palette.svg")
