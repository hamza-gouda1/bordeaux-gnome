# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Load every GTK stylesheet with GTK's own parser.

A rule GTK cannot parse is skipped, and every app that reads the sheet logs a
"Theme parser error" at startup. Text checks cannot see that. GTK 3 and GTK 4 cannot
share a process, so each version runs in its own. No display is needed.
"""

import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]

PARSE = """
import sys
import gi
try:
    gi.require_version("Gtk", sys.argv[1])
    from gi.repository import Gtk
except (ImportError, ValueError) as e:
    print(f"GTK {sys.argv[1]} is not available: {e}")
    sys.exit(77)

problems = []


def report(_provider, section, error, path):
    line = section.get_start_line() if sys.argv[1] == "3.0" else section.get_start_location().lines
    problems.append(f"{path}:{line + 1}: {error.message}")


for path in sys.argv[2:]:
    provider = Gtk.CssProvider()
    provider.connect("parsing-error", report, path)
    try:
        provider.load_from_path(path)
    except gi.repository.GLib.Error:
        pass  # GTK 3 also raises; the signal has already reported it
print("\\n".join(problems))
sys.exit(1 if problems else 0)
"""


def parse(version, paths):
    return subprocess.run([sys.executable, "-c", PARSE, version, *map(str, paths)],
                          capture_output=True, text=True, check=False)


class GtkParseTests(unittest.TestCase):
    def check(self, version, sheets):
        self.assertTrue(sheets, f"no GTK {version} sheets found")
        res = parse(version, sheets)
        if res.returncode == 77:
            self.skipTest(res.stdout.strip())
        self.assertEqual(res.returncode, 0, f"GTK {version} cannot parse:\n{res.stdout}{res.stderr[-600:]}")

    def test_gtk4_sheets(self):
        sheets = sorted(ROOT.glob("themes/*/gtk-4.0/gtk.css"))
        self.check("4.0", [*sheets, ROOT / "studio/crates/bordeaux-studio/src/style.css"])

    def test_gtk3_sheets(self):
        self.check("3.0", sorted(ROOT.glob("themes/*/gtk-3.0/gtk.css")))

    def test_a_bad_rule_is_reported(self):
        """Without this, a parser that silently reports nothing would pass every sheet."""
        with tempfile.TemporaryDirectory() as tmp:
            bad = pathlib.Path(tmp) / "bad.css"
            bad.write_text("button { color: red; }\nbutton:no-such-state { color: red; }\n")
            for version in ("3.0", "4.0"):
                with self.subTest(version=version):
                    res = parse(version, [bad])
                    if res.returncode == 77:
                        self.skipTest(res.stdout.strip())
                    self.assertEqual(res.returncode, 1, res.stderr[-600:])
                    self.assertIn("bad.css:2:", res.stdout)


if __name__ == "__main__":
    unittest.main()
