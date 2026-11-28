# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Verify generated cross-app themes, sounds, icons/cursors, 24h wallpapers, and bordeaux-ctl."""

import json
import os
import pathlib
import struct
import subprocess
import sys
import tempfile
import tomllib
import unittest
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import make_apps  # noqa: E402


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
            status = ROOT / "icons" / theme / "scalable" / "status"
            place_svgs = list(places.glob("*.svg"))
            status_svgs = list(status.glob("*.svg"))
            self.assertGreaterEqual(len(place_svgs), 24)
            self.assertGreaterEqual(len(status_svgs), 6)
            for svg in [*place_svgs, *status_svgs]:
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
                expected_tocs = 36 if cur.name in ("watch", "left_ptr_watch") else 3
                self.assertEqual(ntoc, expected_tocs, f"unexpected ntoc in {theme}/{cur.name}")
                for i in range(ntoc):
                    _t, nom, off = struct.unpack_from("<III", raw, 16 + i * 12)
                    ch_hdr, ch_t, _n, _v, w, h, _xh, _yh, _d = struct.unpack_from("<9I", raw, off)
                    self.assertEqual((ch_hdr, ch_t, w, h), (36, 0xFFFD0002, nom, nom))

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
