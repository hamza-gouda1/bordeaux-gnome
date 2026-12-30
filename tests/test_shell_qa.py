# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Check the Shell QA runner's geometry, pixel, and log guards without GNOME Shell."""

import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import shell_qa


def _write_scene_png(path, size=(400, 300), bg=(20, 15, 18), popover=None, button=None,
                     button_fill=None, text_fill=(243, 236, 238)):
    im = Image.new("RGB", size, bg)
    draw = ImageDraw.Draw(im)
    # Top panel background strip
    draw.rectangle((0, 0, size[0], 56), fill=(26, 20, 23))
    if button and button_fill:
        bx, by, bw, bh = button["x"], button["y"], button["w"], button["h"]
        draw.rounded_rectangle((bx, by, bx + bw, by + bh), radius=14, fill=button_fill)
        draw.rectangle((bx + 12, by + 12, bx + bw - 12, by + 18), fill=text_fill)
    if popover:
        px, py, pw, ph = popover["x"], popover["y"], popover["w"], popover["h"]
        draw.rounded_rectangle((px, py, px + pw, py + ph), radius=20, fill=bg)
        # Draw legible foreground rows inside the popover
        for row in range(3):
            y0 = py + 18 + row * 36
            draw.rectangle((px + 18, y0, px + pw - 18, y0 + 14), fill=text_fill)
    im.save(path)


class ShellQARunnerTests(unittest.TestCase):
    def test_metrics_alone_do_not_prove_completion(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            (out / "metrics.json").write_text("{}")
            failures, _ = shell_qa.check("Bordeaux", out)
            self.assertTrue(failures)

    def test_scope_failure_blocks_publication_even_with_metrics(self):
        with tempfile.TemporaryDirectory() as tmp:
            results = []
            for variant, status in (("Bordeaux", 0), ("Merlot-Day", 124)):
                out = Path(tmp) / variant
                out.mkdir()
                (out / "metrics.json").write_text("{}")
                (out / "DONE").write_text("ok")
                results.append((out, status))
            argv = ["shell_qa.py", "--variant", "Bordeaux,Merlot-Day", "--scene", "desktop",
                    "--out", tmp, "--publish", str(Path(tmp) / "screenshots")]
            with patch.object(sys, "argv", argv), contextlib.redirect_stdout(io.StringIO()), \
                    patch.object(shell_qa, "run_variant", side_effect=results), \
                    patch.object(shell_qa, "publish") as publish, \
                    self.assertRaises(SystemExit) as failure:
                shell_qa.main()
            self.assertEqual(failure.exception.code, 1)
            publish.assert_not_called()

    def test_active_pill_geometry_compact_vs_bloated(self):
        panel = {"x": 0, "y": 0, "w": 1920, "h": 56}
        island = {"x": 1600, "y": 8, "w": 304, "h": 40}
        good = {"x": 1750, "y": 12, "w": 146, "h": 32}
        self.assertEqual(
            shell_qa.check_active_panel_button_geometry("Bordeaux", "quick-settings", panel, good, island),
            [],
        )
        bloated = {"x": 1750, "y": 2, "w": 146, "h": 52}
        self.assertTrue(
            shell_qa.check_active_panel_button_geometry("Bordeaux", "quick-settings", panel, bloated, island)
        )
        escaped = {"x": 1750, "y": -2, "w": 146, "h": 32}
        self.assertTrue(
            shell_qa.check_active_panel_button_geometry("Bordeaux", "calendar", panel, escaped, island)
        )

    def test_active_pill_red_oval_regression_caught_across_variants(self):
        # Translucent recessed glass pill passes (dark and light variants)
        dark_glass = [(48, 22, 30)] * 80 + [(243, 236, 238)] * 20
        light_glass = [(224, 202, 200)] * 80 + [(43, 26, 30)] * 20
        for sample in (dark_glass, light_glass):
            stats = shell_qa.analyze_active_pill_pixels(sample)
            self.assertLessEqual(stats["highChromaRedFraction"], 0.25)
            self.assertLessEqual(stats["meanRedExcess"], 42.0)

        # Solid opaque crimson oval blobs fail across all three variant accents
        for accent_rgb in ((158, 42, 71), (168, 42, 62), (122, 28, 52)):
            red_oval = [accent_rgb] * 75 + [(243, 236, 238)] * 25
            stats = shell_qa.analyze_active_pill_pixels(red_oval)
            self.assertTrue(
                stats["highChromaRedFraction"] > 0.25 or stats["meanRedExcess"] > 42.0,
                f"expected red oval {accent_rgb} to trigger guard: {stats}",
            )

    def test_check_catches_calendar_red_oval_and_accepts_translucent_pill(self):
        panel_box = {"x": 0, "y": 0, "w": 400, "h": 56}
        island_box = {"x": 120, "y": 8, "w": 160, "h": 40}
        btn_box = {"x": 128, "y": 12, "w": 144, "h": 32}
        cal_box = {"x": 80, "y": 68, "w": 240, "h": 180}

        for pill_rgb, expect_ok in (((48, 22, 30), True), ((158, 42, 71), False)):
            with tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp)
                _write_scene_png(out / "calendar.png", popover=cal_box, button=btn_box, button_fill=pill_rgb)
                metrics = {
                    "scenes": [{"name": "calendar", "labels": {"cut": [], "minPx": 16.0}, "box": cal_box}],
                    "activeButtons": {
                        "calendar": {
                            "panelBox": panel_box,
                            "islandBox": island_box,
                            "buttonBox": btn_box,
                        }
                    },
                    "calLiquidCards": 3,
                }
                (out / "metrics.json").write_text(json.dumps(metrics))
                (out / "DONE").write_text("ok")
                bad, _ = shell_qa.check("Bordeaux", out)
                if expect_ok:
                    self.assertEqual(bad, [], f"unexpected failures: {bad}")
                else:
                    self.assertTrue(any("high-chroma red pill" in f for f in bad), f"expected red pill failure: {bad}")

    def test_frame_sanity_and_popover_contrast_guards(self):
        black_stats = shell_qa.analyze_frame_pixels([(0, 0, 0)] * 100)
        self.assertGreaterEqual(black_stats["pureBlackFraction"], 0.98)

        white_stats = shell_qa.analyze_frame_pixels([(255, 255, 255)] * 100)
        self.assertGreaterEqual(white_stats["pureWhiteFraction"], 0.98)

        flat_stats = shell_qa.analyze_frame_pixels([(34, 28, 31)] * 100)
        self.assertLess(flat_stats["lumaRange"], 0.02)

        # Readable dark and light popovers pass >= 4.5:1
        dark_pop = shell_qa.analyze_popover_contrast([(28, 22, 25)] * 90 + [(243, 236, 238)] * 10)
        self.assertGreaterEqual(dark_pop["bestContrast"], 4.5)
        light_pop = shell_qa.analyze_popover_contrast([(246, 240, 232)] * 90 + [(43, 26, 30)] * 10)
        self.assertGreaterEqual(light_pop["bestContrast"], 4.5)

        # Unreadable / low-contrast popover fails < 4.5:1
        mud_pop = shell_qa.analyze_popover_contrast([(40, 34, 37)] * 90 + [(92, 82, 86)] * 10)
        self.assertLess(mud_pop["bestContrast"], 4.5)

    def test_shell_log_catches_extension_and_shader_errors(self):
        log = "\n".join([
            "GNOME Shell-Message: 12:00:00.000: GNOME Shell started",
            "Clutter-CRITICAL **: 15:51:35.047: clutter_input_focus_set_cursor_location: assertion 'clutter_input_focus_is_focused (focus)' failed",
            "Clutter-CRITICAL **: 15:51:35.047: clutter_input_focus_set_surrounding: assertion 'clutter_input_focus_is_focused (focus)' failed",
            "GNOME Shell-WARNING **: 15:51:56.322: [focus-keys] Bogus is invalid or already taken by another shortcut; not bound",
            "GNOME Shell-WARNING **: 15:52:03.567: [focus-keys] not-installed.desktop is not installed",
            "Gjs-CRITICAL **: 12:00:01.000: Object St.Widget was already disposed",
            "Cogl-WARNING **: 12:00:02.000: Failed to compile GLSL snippet: syntax error",
            "JS ERROR: Extension focus-keys@hamza-gouda: TypeError: x is null",
            "bordeaux-aura@hamza-gouda: unknown uniform u_bad in shader",
            "Clutter-CRITICAL **: 12:00:03.000: clutter_actor_paint: assertion failed",
            "Clutter-WARNING **: 12:00:04.000: Can't update stage views actor unnamed [Gjs_ui_windowPreview_WindowPreview] is on because it needs an allocation.",
            "Clutter-WARNING **: 12:00:05.000: ../clutter/clutter/clutter-actor.c:8692: Actor 'unnamed [Gjs_ui_windowPreview_WindowPreview]' tried to allocate a size of -55.15 x -32.87",
            "Gjs-WARNING **: 12:00:06.000: Object Clutter.Clone (0x55), has been already disposed — impossible to access it.",
        ])
        hits = shell_qa.scan_shell_log(log)
        self.assertEqual(len(hits), 8)

    def test_capture_state_thresholds_and_dry_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            metrics = {
                "calLiquidCards": 1,
                "auraCpu": {"idleOn": 250, "idleOff": 10, "sweepOn": 300, "sweepOff": 50},
                "osd": {"volume": {"visible": False, "box": None}, "brightness": {"visible": True, "box": {"x": 10, "y": 10, "w": 100, "h": 40}}},
                "notificationBanner": {"hasBanner": False, "box": {"x": 0, "y": 0, "w": 0, "h": 0}},
                "lockState": {"locked": False, "lockBox": {"x": 0, "y": 0, "w": 0, "h": 0}},
            }
            (out / "metrics.json").write_text(json.dumps(metrics))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            joined = "\n".join(bad)
            self.assertIn("Calendar has only 1 liquid cards", joined)
            self.assertIn("aura idle CPU too high", joined)
            self.assertIn("OSD volume did not show cleanly", joined)
            self.assertIn("notification banner did not render", joined)
            self.assertIn("lock screen did not activate cleanly", joined)

    def test_dock_number_overlay_and_search_alignment_guards(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            metrics = {
                "dockNumberOverlay": {"count": 5, "maxWidth": 20, "maxHeight": 20, "overflowPx": 0},
                "dockRebaseRecovery": {
                    "rebuilt": True,
                    "hasLiquidHost": True,
                    "hasLiquidSlab": True,
                    "hasDashHook": True,
                    "iconAuraCount": 8,
                },
                "overviewSearchAlignment": {"deltaToClock": 0.5, "deltaToMonitor": 0.0},
                "overviewSwipeUp": {"enteredPicker": True, "enteredAppGrid": True, "returnedHidden": True, "watchersAfterHide": 0},
            }
            (out / "metrics.json").write_text(json.dumps(metrics))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            self.assertEqual(bad, [])

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            metrics = {
                "dockNumberOverlay": {"count": 5, "maxWidth": 110, "maxHeight": 20, "overflowPx": 30},
                "dockRebaseRecovery": {
                    "rebuilt": True,
                    "hasLiquidHost": False,
                    "hasLiquidSlab": False,
                    "hasDashHook": False,
                    "iconAuraCount": 0,
                },
                "overviewSearchAlignment": {"deltaToClock": 50.5, "deltaToMonitor": 50.5},
                "overviewSwipeUp": {"enteredPicker": False, "enteredAppGrid": False, "returnedHidden": False, "watchersAfterHide": 2},
            }
            (out / "metrics.json").write_text(json.dumps(metrics))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            joined = "\n".join(bad)
            self.assertIn("dock number overlay oversized", joined)
            self.assertIn("dock number overlay overflows dock slab", joined)
            self.assertIn("dock did not recover aura/liquid slab after rebase", joined)
            self.assertIn("overview search bar is 50.5px off the top clock notch", joined)
            self.assertIn("overview search bar is 50.5px off the monitor center", joined)
            self.assertIn("overview 3-finger swipe did not settle in WINDOW_PICKER", joined)
            self.assertIn("overview 3-finger swipe did not settle in APP_GRID", joined)
            self.assertIn("overview 3-finger swipe did not return cleanly to HIDDEN", joined)
            self.assertIn("overview swipe left 2 preview watchers active after hide", joined)

        with patch.object(sys, "argv", ["shell_qa.py", "--dry-run", "--variant", "Bordeaux", "--scene", "desktop,quick-settings"]), \
                patch.object(shell_qa, "run_variant") as run_variant, \
                contextlib.redirect_stdout(io.StringIO()) as stdout:
            shell_qa.main()
        run_variant.assert_not_called()
        self.assertIn("QA dry-run: variants=Bordeaux", stdout.getvalue())

    def test_dock_autohide_slab_regression_guard(self):
        # Solid Bordeaux/Oxblood/Merlot glass vs wallpaper passes; identical pixels fail.
        good = shell_qa.analyze_dock_slab_pixels([(39, 25, 29)] * 100, [(20, 10, 14)] * 100)
        self.assertGreaterEqual(good["meanRgbDistance"], 10.0)
        self.assertGreaterEqual(good["opaqueFraction"], 0.75)

        gone = shell_qa.analyze_dock_slab_pixels([(20, 10, 14)] * 100, [(20, 10, 14)] * 100)
        self.assertLess(gone["meanRgbDistance"], 10.0)
        self.assertLess(gone["opaqueFraction"], 0.75)

        from PIL import ImageOps
        bg = {"x": 16, "y": 300, "w": 80, "h": 260}
        icons = [{"x": 32, "y": 330, "w": 48, "h": 48}, {"x": 32, "y": 400, "w": 48, "h": 48}]
        wp_src = Path(__file__).resolve().parents[1] / "wallpapers" / "Bordeaux.jpg"

        # Rendered pill passes.
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            with Image.open(wp_src) as wp:
                frame = ImageOps.fit(wp.convert("RGB"), (1920, 1200), method=Image.Resampling.LANCZOS)
            draw = ImageDraw.Draw(frame)
            draw.rounded_rectangle((bg["x"], bg["y"], bg["x"] + bg["w"], bg["y"] + bg["h"]),
                                   radius=30, fill=(246, 240, 232))
            frame.save(out / "dock-autohide-reveal.png")
            metrics = {
                "dockAutohideSlab": {
                    "hiddenBg": {"x": -96, "y": 300, "w": 80, "h": 260},
                    "edgeBg": {"x": -95, "y": 300, "w": 80, "h": 260},
                    "revealedBg": bg,
                    "offMonitor": True,
                    "edgeSlabOffMonitor": True,
                    "icons": icons,
                    "hasLiquidHost": True,
                    "hasLiquidSlab": True,
                    "dashOffscreenRedirect": True,
                }
            }
            (out / "metrics.json").write_text(json.dumps(metrics))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            self.assertEqual(bad, [], f"unexpected failures: {bad}")

        # Raw wallpaper behind icons reproduces the vanished pill and fails.
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            with Image.open(wp_src) as wp:
                frame = ImageOps.fit(wp.convert("RGB"), (1920, 1200), method=Image.Resampling.LANCZOS)
            frame.save(out / "dock-autohide-reveal.png")
            metrics = {
                "dockAutohideSlab": {
                    "hiddenBg": {"x": 0, "y": 300, "w": 80, "h": 260},
                    "edgeBg": {"x": 0, "y": 300, "w": 80, "h": 260},
                    "revealedBg": bg,
                    "offMonitor": False,
                    "edgeSlabOffMonitor": False,
                    "icons": icons,
                    "hasLiquidHost": True,
                    "hasLiquidSlab": False,
                    "dashOffscreenRedirect": True,
                }
            }
            (out / "metrics.json").write_text(json.dumps(metrics))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            joined = "\n".join(bad)
            self.assertIn("did not hide dock off-monitor", joined)
            self.assertIn("lacks SlabLiquidEffect attachment", joined)
            self.assertIn("liquid pill disappeared", joined)

    def test_calendar_layout_and_joined_notch_guards(self):
        good_cal = {
            "centerDeltaPx": 0.0,
            "cardCount": 10,
            "vscrollVisible": True,
            "vscroll": {"x": 890, "y": 80, "w": 10, "h": 600},
            "cardScrollbarOverlapPx": 0,
            "minCardScrollbarGapPx": 8,
            "controlsOverlapPx": 0,
            "indicatorBox": {"x": 990, "y": 21, "w": 14, "h": 14},
        }
        good_joined = {
            "anchoredToCenter": True,
            "centerDeltaPx": 0.0,
            "clockDeltaPx": 105.0,
            "notchGap": 12,
            "cardScrollbarOverlapPx": 0,
            "restoredAnchor": True,
            "restoredCenterDeltaPx": 0.0,
        }
        bad, notes = shell_qa.check_calendar_layout("Bordeaux", {
            "calLayout": good_cal,
            "calJoinedLayout": good_joined,
        })
        self.assertEqual(bad, [], f"unexpected failures: {bad}")
        self.assertEqual(len(notes), 2)

        bad_cal = {
            "centerDeltaPx": 0.0,
            "cardCount": 10,
            "vscrollVisible": True,
            "vscroll": {"x": 890, "y": 80, "w": 18, "h": 600},
            "cardScrollbarOverlapPx": 6,
            "minCardScrollbarGapPx": -6,
            "controlsOverlapPx": 4,
            "indicatorBox": {"x": 990, "y": 17, "w": 22, "h": 22},
        }
        bad_joined = {
            "anchoredToCenter": False,
            "centerDeltaPx": -95.0,
            "clockDeltaPx": 0.0,
            "notchGap": 6,
            "cardScrollbarOverlapPx": 6,
            "restoredAnchor": False,
            "restoredCenterDeltaPx": -12.0,
        }
        bad, _ = shell_qa.check_calendar_layout("Merlot-Day", {
            "calLayout": bad_cal,
            "calJoinedLayout": bad_joined,
        })
        joined = "\n".join(bad)
        self.assertIn("vertical scrollbar is 18px wide", joined)
        self.assertIn("overlaps scrollbar by 6px", joined)
        self.assertIn("scrollbar gap is -6px", joined)
        self.assertIn("overlaps controls by 4px", joined)
        self.assertIn("indicator dot oversized: 22x22px", joined)
        self.assertIn("not anchored to _centerBox", joined)
        self.assertIn("-95.0px off _centerBox center", joined)
        self.assertIn("stayed near left-half clock", joined)
        self.assertIn("6px below center notch", joined)
        self.assertIn("did not restore to dateMenu", joined)

        # Joined active clock pill must fail if high-chroma red oval leaks back in.
        panel_box = {"x": 0, "y": 0, "w": 400, "h": 56}
        island_box = {"x": 80, "y": 8, "w": 240, "h": 40}
        btn_box = {"x": 88, "y": 13, "w": 110, "h": 30}
        cal_box = {"x": 80, "y": 60, "w": 240, "h": 180}
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            _write_scene_png(out / "calendar-joined.png", popover=cal_box, button=btn_box, button_fill=(158, 42, 71))
            metrics = {
                "scenes": [{"name": "calendar-joined", "labels": {"cut": [], "minPx": 16.0}, "box": cal_box}],
                "activeButtons": {
                    "calendar-joined": {
                        "panelBox": panel_box,
                        "islandBox": island_box,
                        "buttonBox": btn_box,
                    }
                },
            }
            (out / "metrics.json").write_text(json.dumps(metrics))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            self.assertTrue(any("high-chroma red pill" in f for f in bad), f"expected red pill failure: {bad}")

    def test_edge_clearance_guards(self):
        good_metrics = {
            "dock": {
                "background": {"x": 16, "y": 305, "w": 78, "h": 645},
                "margins": {"left": 15, "right": 15, "top": 15, "bottom": 15},
                "aura": [
                    {"box": {"x": 36, "y": 325, "w": 37, "h": 37}, "haloPx": 11},
                    {"box": {"x": 36, "y": 830, "w": 37, "h": 37}, "haloPx": 11},
                ],
            },
            "panel": {
                "islands": {
                    "left": {"x": 16, "y": 8, "w": 79, "h": 40},
                    "center": {"x": 855, "y": 8, "w": 211, "h": 40},
                    "right": {"x": 1732, "y": 8, "w": 172, "h": 40},
                },
                "boxes": {
                    "left": [
                        {"cls": "", "box": {"x": 27, "y": 9, "w": 0, "h": 38}},
                        {"cls": "panel-button", "box": {"x": 29, "y": 13, "w": 53, "h": 30}},
                    ],
                    "center": [
                        {"cls": "panel-button clock-display", "box": {"x": 868, "y": 13, "w": 185, "h": 30}},
                    ],
                    "right": [
                        {"cls": "panel-button", "box": {"x": 1745, "y": 13, "w": 146, "h": 30}},
                    ],
                },
            },
        }
        bad, notes = shell_qa.check_edge_clearance("Bordeaux", good_metrics)
        self.assertEqual(bad, [], f"unexpected failures: {bad}")
        self.assertEqual(len(notes), 2)

        bad_metrics = {
            "dock": {
                "background": {"x": 16, "y": 309, "w": 70, "h": 637},
                "margins": {"left": 11, "right": 11, "top": 11, "bottom": 11},
                "aura": [
                    {"box": {"x": 30, "y": 325, "w": 41, "h": 41}, "haloPx": 13},
                ],
            },
            "panel": {
                "islands": {
                    "left": {"x": 16, "y": 8, "w": 67, "h": 40},
                },
                "boxes": {
                    "left": [
                        {"cls": "panel-button", "box": {"x": 23, "y": 13, "w": 53, "h": 30}},
                    ],
                },
            },
        }
        bad, _ = shell_qa.check_edge_clearance("Merlot-Day", bad_metrics)
        joined = "\n".join(bad)
        self.assertIn("dock edge margin too tight", joined)
        self.assertIn("dock aura[0] clearance 1px inside rim", joined)
        self.assertIn("panel left left edge button gap 7px", joined)
        self.assertIn("panel left right edge button gap 7px", joined)

    def test_left_menu_dock_stacking_and_occlusion_guards(self):
        # Clean uniform glass passes on both dark and light variants.
        for base in ((28, 18, 22), (244, 236, 228)):
            clean = [base] * 250
            stats = shell_qa.analyze_menu_dock_occlusion(clean, clean)
            self.assertEqual(stats["bleedFraction"], 0.0)
            self.assertLess(stats["meanRgbDist"], 15.0)
            self.assertLess(stats["p98RgbDist"], 30.0)
            self.assertLess(stats["overlapLumaRange"], 0.08)

        # Bright dock icons bleeding through dark or light glass fail.
        dark_bleed = shell_qa.analyze_menu_dock_occlusion(
            [(28, 18, 22)] * 160 + [(235, 110, 40)] * 60 + [(40, 210, 90)] * 30,
            [(28, 18, 22)] * 250,
        )
        self.assertGreater(dark_bleed["bleedFraction"], 0.02)
        self.assertGreater(dark_bleed["p98RgbDist"], 30.0)
        light_bleed = shell_qa.analyze_menu_dock_occlusion(
            [(244, 236, 228)] * 160 + [(30, 140, 50)] * 60 + [(220, 70, 30)] * 30,
            [(244, 236, 228)] * 250,
        )
        self.assertGreater(light_bleed["bleedFraction"], 0.02)
        self.assertGreater(light_bleed["meanRgbDist"], 15.0)

        def base_metrics():
            return {
                "scenes": [{"name": "left-menu-dock", "labels": {"cut": [], "minPx": 16.0},
                            "box": {"x": 16, "y": 68, "w": 380, "h": 420}}],
                "leftMenuDock": {
                    "overviewVisible": True,
                    "dockVisible": True,
                    "bpLiquid": True,
                    "hasLiquidHost": True,
                    "dockBg": {"x": 16, "y": 140, "w": 78, "h": 320},
                    "menuBox": {"x": 16, "y": 68, "w": 380, "h": 420},
                    "probeBox": {"x": 32, "y": 100, "w": 348, "h": 350},
                    "overlapBox": {"x": 34, "y": 150, "w": 44, "h": 200},
                    "cleanBox": {"x": 160, "y": 150, "w": 44, "h": 200},
                    "overlappedIconCount": 3,
                    "beforeOpen": {"dockIdx": 4, "panelIdx": 3, "menuIdx": 9, "topWindowGroupIdx": 5,
                                   "modalDialogGroupIdx": 6, "screenshotUIGroupIdx": 8, "keyboardBoxIdx": 7},
                    "whileOpen": {"dockIdx": 3, "panelIdx": 4, "menuIdx": 9, "topWindowGroupIdx": 5,
                                  "modalDialogGroupIdx": 6, "screenshotUIGroupIdx": 8, "keyboardBoxIdx": 7},
                    "midPourChrome": {"dockIdx": 3, "extraIdx": 4, "panelIdx": 5, "menuIdx": 10,
                                      "topWindowGroupIdx": 6, "modalDialogGroupIdx": 7,
                                      "screenshotUIGroupIdx": 9, "keyboardBoxIdx": 8},
                    "afterClose": {"dockIdx": 4, "panelIdx": 3, "menuIdx": 9, "topWindowGroupIdx": 5},
                    "panelRaisedAfterClose": False,
                },
            }

        for variant, glass_rgb, icon_rgb in (
            ("Bordeaux", (28, 18, 22), (240, 120, 40)),
            ("Merlot-Day", (244, 236, 228), (30, 150, 60)),
        ):
            # Passing case: clean glass + valid stacking order.
            with tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp)
                _write_scene_png(out / "left-menu-dock.png", size=(420, 520), bg=glass_rgb,
                                 popover={"x": 16, "y": 68, "w": 380, "h": 420})
                im = Image.open(out / "left-menu-dock.png").convert("RGB")
                draw = ImageDraw.Draw(im)
                draw.rectangle((16, 68, 396, 488), fill=glass_rgb)
                header_ink = (243, 236, 238) if variant == "Bordeaux" else (43, 26, 30)
                draw.rectangle((32, 82, 220, 102), fill=header_ink)
                draw.rectangle((32, 462, 180, 476), fill=header_ink)
                im.save(out / "left-menu-dock.png")
                (out / "metrics.json").write_text(json.dumps(base_metrics()))
                (out / "DONE").write_text("ok")
                bad, _ = shell_qa.check(variant, out)
                self.assertEqual(bad, [], f"unexpected failures for {variant}: {bad}")

            # Failing case: dock bleed + bad z-order across all transitions.
            with tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp)
                im = Image.new("RGB", (420, 520), (16, 12, 14) if variant == "Bordeaux" else (225, 215, 205))
                draw = ImageDraw.Draw(im)
                draw.rectangle((16, 68, 396, 488), fill=glass_rgb)
                draw.rectangle((34, 180, 78, 240), fill=icon_rgb)
                im.save(out / "left-menu-dock.png")
                m = base_metrics()
                m["leftMenuDock"]["whileOpen"]["dockIdx"] = 4
                m["leftMenuDock"]["whileOpen"]["panelIdx"] = 3
                m["leftMenuDock"]["midPourChrome"]["extraIdx"] = 6
                m["leftMenuDock"]["afterClose"]["panelIdx"] = 4
                m["leftMenuDock"]["afterClose"]["dockIdx"] = 3
                m["leftMenuDock"]["panelRaisedAfterClose"] = True
                (out / "metrics.json").write_text(json.dumps(m))
                (out / "DONE").write_text("ok")
                bad, _ = shell_qa.check(variant, out)
                joined = "\n".join(bad)
                self.assertIn("z-order sandwich while open", joined)
                self.assertIn("mid-pour chrome broke stacking", joined)
                self.assertIn("failed to restore panelBox", joined)
                self.assertIn("left _panelRaised=true after close", joined)
                self.assertIn("dock icons bleed through poured menu glass", joined)

        # Panel above menu.actor / top_window_group / modalDialogGroup must also fail.
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            im = Image.new("RGB", (420, 520), (28, 18, 22))
            draw = ImageDraw.Draw(im)
            draw.rectangle((0, 0, 420, 56), fill=(18, 12, 16))
            im.save(out / "left-menu-dock.png")
            m = base_metrics()
            m["leftMenuDock"]["whileOpen"].update({
                "dockIdx": 3, "panelIdx": 7, "menuIdx": 6,
                "topWindowGroupIdx": 5, "modalDialogGroupIdx": 6,
            })
            (out / "metrics.json").write_text(json.dumps(m))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            joined = "\n".join(bad)
            self.assertIn("painted above menu.actor", joined)
            self.assertIn("not below top_window_group", joined)
            self.assertIn("not below modalDialogGroupIdx", joined)

        # Missing beforeOpen / midPourChrome snapshots must fail instead of passing silently.
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            im = Image.new("RGB", (420, 520), (28, 18, 22))
            draw = ImageDraw.Draw(im)
            draw.rectangle((0, 0, 420, 56), fill=(18, 12, 16))
            im.save(out / "left-menu-dock.png")
            m = base_metrics()
            m["leftMenuDock"]["beforeOpen"] = None
            m["leftMenuDock"]["midPourChrome"] = None
            (out / "metrics.json").write_text(json.dumps(m))
            (out / "DONE").write_text("ok")
            bad, _ = shell_qa.check("Bordeaux", out)
            joined = "\n".join(bad)
            self.assertIn("missing beforeOpen uiGroup indices", joined)
            self.assertIn("missing midPourChrome uiGroup indices", joined)

    def test_brightness_slider_snap_and_readout_guards(self):
        good = {
            "found": True,
            "hasLabel": True,
            "drag42": {
                "duringDragPct": 42, "duringDragLabel": "42%",
                "afterReleasePct": 42, "afterReleaseProxy": 42, "afterReleaseLabel": "42%",
            },
            "scroll40": {"pct": 42, "proxy": 42, "label": "42%"},
            "drag49": {
                "duringDragPct": 49, "duringDragLabel": "49%",
                "afterReleasePct": 49, "afterReleaseProxy": 49, "afterReleaseLabel": "49%",
            },
            "scroll49": {"pct": 51, "proxy": 51, "label": "51%"},
            "external44": {"pct": 44, "proxy": 44, "label": "45%"},
        }
        bad, notes = shell_qa.check_brightness_slider("Bordeaux", {"qsBrightnessSlider": good})
        self.assertEqual(bad, [], f"unexpected failures: {bad}")
        self.assertEqual(len(notes), 1)

        def copy_good():
            return json.loads(json.dumps(good))

        regressed = copy_good()
        regressed["drag42"].update({"afterReleasePct": 40, "afterReleaseProxy": 40, "afterReleaseLabel": "40%"})
        regressed["scroll40"].update({"pct": 45, "proxy": 45, "label": "45%"})
        regressed["drag49"]["afterReleaseLabel"] = "50%"
        regressed["scroll49"]["label"] = "50%"
        regressed["external44"]["label"] = "44%"
        bad, _ = shell_qa.check_brightness_slider("Merlot-Day", {"qsBrightnessSlider": regressed})
        joined = "\n".join(bad)
        self.assertIn("drag42 snapped or mismatched", joined)
        self.assertIn("scroll40 jumped or mismatched", joined)
        self.assertIn("drag49 flicked or snapped", joined)
        self.assertIn("scroll49 jumped or froze label", joined)
        self.assertIn("external44 failed to snap hardware readout", joined)

    def test_overview_backdrop_flags_whitewash(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            Image.new("RGB", (1920, 1200), (235, 226, 220)).save(out / "overview.png")
            metrics = {"scenes": [{"name": "overview"}]}
            bad, _ = shell_qa.check_overview_backdrops("Merlot-Day", out, metrics)
            self.assertTrue(
                any("brightened above wallpaper" in item for item in bad),
                f"expected white-wash backdrop failure, got: {bad}",
            )


if __name__ == "__main__":
    unittest.main()
