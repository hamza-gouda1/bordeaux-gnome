# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Verify generated cross-app themes, sounds, icons/cursors, 24h wallpapers, and bordeaux-ctl."""

import json
import os
import pathlib
import re
import struct
import subprocess
import sys
import tempfile
import tomllib
import unittest
import xml.etree.ElementTree as ET
from unittest import mock

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import make_apps  # noqa: E402
import make_boot  # noqa: E402
import make_icons  # noqa: E402
import make_palette  # noqa: E402
import tokenlib as tl  # noqa: E402


class AtelierAssetsAndAppsTests(unittest.TestCase):
    def test_cross_app_themes_up_to_date_and_valid(self):
        expected = make_apps.render_all()
        self.assertGreaterEqual(len(expected), 30)
        for path, text in expected.items():
            self.assertTrue(path.is_file(), f"missing generated app file: {path}")
            self.assertEqual(path.read_text(encoding="utf-8"), text)
            if path.suffix == ".json":
                parsed = json.loads(text)
                if path.parts[-3] == "chromium":
                    for k, rgb in parsed["theme"]["colors"].items():
                        self.assertIsInstance(rgb, list, f"{k} must be RGB int array")
                        self.assertEqual(len(rgb), 3)
                        self.assertTrue(all(isinstance(c, int) and 0 <= c <= 255 for c in rgb))
            elif path.suffix == ".toml":
                tomllib.loads(text)
            elif path.suffix in (".xml", ".svg"):
                ET.fromstring(text)
            elif path.parts[-2] == "qt6ct":
                self.assertIn("active_colors=", text)
                cols = [line for line in text.splitlines() if line.startswith("active_colors=")][0].split("=", 1)[1].split(",")
                self.assertEqual(len(cols), 22)

    def test_fzf_selected_match_contrast(self):
        for name, variant in tl.load()["variant"].items():
            script = (ROOT / "apps" / "fzf" / f"{name}.sh").read_text()
            colors = dict(re.findall(r"(bg[+]|hl[+]):(#[a-fA-F0-9]{6})", script))
            fg, bg = (tl.parse_color(colors[key]) for key in ("hl+", "bg+"))
            self.assertGreaterEqual(tl.ratio(fg, bg), 5.32, name)
            if name != "Merlot-Day":
                self.assertEqual(colors["hl+"].upper(), variant["palette"]["gold"])

    def test_studio_variant_cards_match_the_tokens(self):
        cards = (ROOT / "studio/crates/bordeaux-studio/src/pages/atelier.rs").read_text()
        for name, var in tl.load()["variant"].items():
            pal = var["palette"]
            want = [pal["bg-1"], pal["accent"], pal["gold"]]
            card = re.search(
                rf'id: "{name}",.*?subtitle: "(.*?)",\s*bg: "(.*?)",\s*accent: "(.*?)",\s*gold: "(.*?)"', cards, re.S)
            self.assertIsNotNone(card, f"no Studio card for {name}")
            self.assertEqual([card[1], *card.groups()[1:]], [var["description"], *want], name)

    def test_boot_and_palette_text_assets_up_to_date(self):
        """PNG bytes depend on the Pillow build and fonts, so only the text output is compared."""
        pal = tl.variant_tokens(tl.load(), "Bordeaux")
        self.assertEqual((ROOT / "boot/grub/bordeaux/theme.txt").read_text(), make_boot.render_grub_theme(pal),
                         "stale GRUB theme: run tools/make_boot.py")
        script = (ROOT / "boot/plymouth/bordeaux/bordeaux.script").read_text()
        self.assertEqual(script, make_boot.update_plymouth_script(script, pal),
                         "stale Plymouth background: run tools/make_boot.py")
        self.assertEqual((ROOT / "docs/palette.svg").read_text(), make_palette.render(),
                         "stale palette: run tools/make_palette.py")

    def test_dynamic_24h_wallpaper_sums_to_86400_and_references_exist(self):
        dyn = ROOT / "wallpapers" / "dynamic"
        tmpl = dyn / "bordeaux-24h.xml.tmpl"
        self.assertTrue(tmpl.is_file())
        tree = ET.fromstring(tmpl.read_text(encoding="utf-8"))
        durations = [float(el.text) for el in tree.findall(".//duration")]
        self.assertAlmostEqual(sum(durations), 86400.0, places=3)
        for tag in ("file", "from", "to"):
            for el in tree.findall(f".//{tag}"):
                fname = el.text.removeprefix("${BG_DIR}/")
                exists = (ROOT / "wallpapers" / fname).is_file() or (dyn / fname).is_file()
                self.assertTrue(exists, f"missing dynamic wallpaper target: {fname}")

    def test_icons_and_xcursor_binaries_valid(self):
        icon_themes = (
            "Bordeaux-Folders",
            "Bordeaux-Folders-Light",
            "Bordeaux-Minimal",
            "Bordeaux-Folders-Classic",
            "Bordeaux-Folders-Classic-Light",
        )
        for theme in icon_themes:
            places = ROOT / "icons" / theme / "scalable" / "places"
            devices = ROOT / "icons" / theme / "scalable" / "devices"
            apps_dir = ROOT / "icons" / theme / "scalable" / "apps"
            status = ROOT / "icons" / theme / "scalable" / "status"
            place_svgs = list(places.glob("*.svg"))
            device_svgs = list(devices.glob("*.svg"))
            app_svgs = list(apps_dir.glob("*.svg"))
            status_svgs = list(status.glob("*.svg"))
            self.assertGreaterEqual(len(place_svgs), 24)
            self.assertGreaterEqual(len(device_svgs), 6)
            self.assertGreaterEqual(len(app_svgs), 2)
            self.assertTrue((apps_dir / "org.gnome.Nautilus.svg").is_file())
            self.assertGreaterEqual(len(status_svgs), 6)
            for svg in [*place_svgs, *device_svgs, *app_svgs, *status_svgs]:
                ET.parse(svg)

        cursor_themes = (
            "Bordeaux-Cursor",
            "Bordeaux-Cursor-Light",
            "Bordeaux-Cursor-Alabaster",
            "Bordeaux-Cursor-Vintage",
            "Bordeaux-Cursor-Vintage-Light",
        )
        required_aliases = (
            "default", "pointer", "text", "wait", "progress",
            "col-resize", "row-resize", "ew-resize", "ns-resize",
            "nwse-resize", "nesw-resize", "e-resize", "w-resize",
            "n-resize", "s-resize", "nw-resize", "ne-resize", "sw-resize", "se-resize",
        )
        for theme in cursor_themes:
            cdir = ROOT / "icons" / theme / "cursors"
            files = [p for p in cdir.iterdir() if not p.is_symlink()]
            links = [p for p in cdir.iterdir() if p.is_symlink()]
            self.assertGreaterEqual(len(files), 30)
            self.assertGreaterEqual(len(links), 60)
            for alias in required_aliases:
                self.assertTrue((cdir / alias).exists(), f"missing/broken cursor {theme}/{alias}")
            for cur in files:
                raw = cur.read_bytes()
                magic, hdr, ver, ntoc = struct.unpack_from("<4sIII", raw, 0)
                self.assertEqual((magic, hdr, ver), (b"Xcur", 16, 0x10000))
                expected_tocs = 48 if cur.name in ("watch", "left_ptr_watch") else 4
                self.assertEqual(ntoc, expected_tocs, f"unexpected ntoc in {theme}/{cur.name}")
                for i in range(ntoc):
                    _t, nom, off = struct.unpack_from("<III", raw, 16 + i * 12)
                    ch_hdr, ch_t, _n, _v, w, h, _xh, _yh, _d = struct.unpack_from("<9I", raw, off)
                    self.assertEqual((ch_hdr, ch_t, w, h), (36, 0xFFFD0002, nom, nom))

    def test_dark_collections_stay_in_wine_not_coral(self):
        for path in sorted((ROOT / "wallpapers/collections").glob("*.jpg")):
            if "Merlot-Day" in path.name:
                continue
            with Image.open(path) as im:
                red = im.convert("RGB").resize((320, 200)).getchannel("R").histogram()
            bright = sum(red[216:]) / sum(red)
            self.assertLess(bright, 0.01, f"{path.name}: highlights blow out to coral")

    def test_symbolics_are_fill_only_and_inside_the_canvas(self):
        """GTK and St recolour fills only: a stroke or fill="none" renders as a grey-edged blob."""
        for svg in ROOT.glob("icons/Bordeaux-*/scalable/*/*-symbolic.svg"):
            for el in ET.parse(svg).getroot().iter():
                where = f"{svg.relative_to(ROOT)}: {el.tag}"
                self.assertNotIn("stroke", el.attrib, where)
                self.assertNotEqual(el.get("fill"), "none", where)
                # Capsule subpaths: both edges of every segment must sit on the 16px canvas.
                for x, y in re.findall(r"[ML](-?[\d.]+) (-?[\d.]+)", el.get("d", "")):
                    self.assertTrue(0 <= float(x) <= 16 and 0 <= float(y) <= 16, f"{where} clips at {x},{y}")

    def test_dark_folders_stay_visible_on_dark_surfaces(self):
        palettes = {n: v["palette"] for n, v in tl.load()["variant"].items() if v["scheme"] == "dark"}
        for theme in ("Bordeaux-Folders", "Bordeaux-Minimal"):
            svg = (ROOT / "icons" / theme / "scalable/places/folder.svg").read_text()
            rim = re.search(r'fill="url\(#front\)" stroke="(#\w{6})"', svg).group(1)
            for name, pal in palettes.items():
                for surface in ("bg-0", "bg-1"):
                    ratio = tl.ratio(tl.parse_color(rim), tl.parse_color(pal[surface]))
                    self.assertGreaterEqual(ratio, 3.0, f"{theme} rim on {name} {surface}")

    def test_icon_generator_output_is_committed(self):
        """Folder and symbolic SVGs must match a fresh render (cursors are checked by structure)."""
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.object(make_icons, "ROOT", pathlib.Path(tmp)):
                make_icons.build_folder_themes(tl.load())
            fresh = sorted(pathlib.Path(tmp).rglob("*.svg"))
            self.assertGreater(len(fresh), 300)
            for path in fresh:
                rel = path.relative_to(tmp)
                self.assertEqual((ROOT / rel).read_text(), path.read_text(), f"stale {rel}: run tools/make_icons.py")

    def test_sound_theme_present_and_nonempty(self):
        sdir = ROOT / "sounds" / "bordeaux"
        self.assertTrue((sdir / "index.theme").is_file())
        clips = list((sdir / "stereo").iterdir())
        self.assertGreaterEqual(len(clips), 17)
        self.assertTrue(all(p.stat().st_size > 1000 for p in clips))

    def test_bordeaux_ctl_smoke_in_temp_home(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = dict(os.environ, HOME=tmp, XDG_CONFIG_HOME=f"{tmp}/.config",
                       XDG_DATA_HOME=f"{tmp}/.local/share", XDG_STATE_HOME=f"{tmp}/.local/state",
                       GSETTINGS_BACKEND="memory")
            for cmd in (["--help"], ["status"], ["doctor"]):
                res = subprocess.run([str(ROOT / "bin" / "bordeaux-ctl"), *cmd],
                                     env=env, capture_output=True, text=True, check=False)
                self.assertEqual(res.returncode, 0, res.stderr)


if __name__ == "__main__":
    unittest.main()
