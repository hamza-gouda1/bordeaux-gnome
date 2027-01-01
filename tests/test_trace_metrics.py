# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Verify headless frame-trace smoothness assertions and regression gates."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT / "tools" / "qa"))

import shell_qa
import trace_metrics


def _generate_real_liquid_trace(profile="liquid"):
    """Run real liquidLogic.js math through all 6 NotchLiquidSurface transitions under gjs."""
    logic_uri = (ROOT / "extensions" / "bordeaux-aura@hamza-gouda" / "liquidLogic.js").as_uri()
    script = f"""
import System from 'system';
import {{
    FramePacer,
    MARGIN_CLOSED_X,
    MARGIN_CLOSED_Y,
    MARGIN_OPEN,
    SpringRect,
    clamp,
    closeMergeFactor,
    computeBufferBounds,
    computeCloseStageRect,
    computePourSeed,
    computeRetractRect,
    needsFastPacing,
    pourStream,
    pourTimingsForProfile,
    shouldSkipDrop,
    springPhaseParams,
    unionRects,
}} from '{logic_uri}';

const MONITOR = {{x: 0, y: 0, width: 1920, height: 1200}};
const QS_NOTCH = {{x: 1760, y: 8, width: 144, height: 40}};
const QS_CARD = {{x: 1470, y: 60, width: 434, height: 480}};
const CAL_NOTCH = {{x: 840, y: 8, width: 240, height: 40}};
const CAL_CARD = {{x: 610, y: 60, width: 700, height: 520}};
const DROP_SIZE = 54;

class HeadlessSurface {{
    constructor(notch, align) {{
        this._notch = {{...notch}};
        this._align = align;
        this._tm = pourTimingsForProfile('{profile}');
        this._body = new SpringRect();
        this._pacer = new FramePacer(30);
        this._card = null;
        this._reachRect = null;
        this._since = this._tm.pourSeconds;
        this._stream = 0;
        this._merge = 0;
        this._tucked = false;
        this._closeTargetW = 20;
        this._bounds = {{x: 0, y: 0, width: 1, height: 1}};
        this._uniforms = {{}};
        this._resetBody();
        this._resize();
        this._draw();
    }}

    _resetBody() {{
        this._tucked = false;
        const r = computeRetractRect(this._notch, {{scale: 1}});
        this._body.aim(r.x, r.y, r.width, r.height);
        this._body.snap();
    }}

    _aim() {{
        const n = this._notch;
        if (this._card && this._since < this._tm.dropSeconds) {{
            const seed = computePourSeed(n, this._card, {{
                align: this._align,
                dropSize: DROP_SIZE,
                dropGap: 12,
                scale: 1,
            }});
            this._body.aim(seed.x, seed.y, seed.width, seed.height);
        }} else if (this._card) {{
            this._body.aim(this._card.x, this._card.y, this._card.width, this._card.height);
        }} else {{
            if (!this._tucked && this._body.pos[1] + this._body.pos[3] <= n.y + n.height + 2)
                this._tucked = true;
            if (this._tucked) {{
                const r = computeRetractRect(n, {{scale: 1}});
                this._body.aim(r.x, r.y, r.width, r.height);
            }} else {{
                const st = computeCloseStageRect(n, this._closeTargetW, {{scale: 1}});
                this._body.aim(st.x, st.y, st.width, st.height);
            }}
        }}
    }}

    _resize() {{
        const open = this._card !== null || this._since < this._tm.pourSeconds || !this._body.settled;
        const margin = open ? MARGIN_OPEN : {{x: MARGIN_CLOSED_X, y: MARGIN_CLOSED_Y}};
        if (this._card)
            this._reachRect = {{...this._card}};
        else if (!open)
            this._reachRect = null;
        let target = this._notch;
        if (open) {{
            const bodyBox = {{
                x: this._body.pos[0],
                y: this._body.pos[1],
                width: this._body.pos[2],
                height: this._body.pos[3],
            }};
            target = unionRects(this._reachRect ?? this._notch, bodyBox);
        }}
        this._bounds = computeBufferBounds(this._notch, target, margin, MONITOR);
    }}

    _draw() {{
        const b = this._bounds;
        const n = this._notch;
        const hasBody = this._card !== null || this._since < this._tm.pourSeconds || !this._body.settled;
        this._uniforms = {{
            u_size_x: b.width,
            u_size_y: b.height,
            u_has_body: hasBody ? 1 : 0,
            u_stream: this._stream,
            u_merge: this._merge,
            u_notch_x: n.x - b.x,
            u_notch_y: n.y - b.y,
            u_notch_w: n.width,
            u_notch_h: n.height,
            u_body_x: this._body.pos[0] - b.x,
            u_body_y: this._body.pos[1] - b.y,
            u_body_w: this._body.pos[2],
            u_body_h: this._body.pos[3],
        }};
    }}

    _fast() {{
        return needsFastPacing({{
            isOpen: this._card !== null,
            pouring: this._since < this._tm.pourSeconds,
            bodySettled: this._body.settled,
        }});
    }}

    open(rect) {{
        const skip = shouldSkipDrop(this._body.pos[2], this._body.pos[3], DROP_SIZE);
        this._card = {{...rect}};
        this._merge = 0;
        this._tucked = false;
        this._stream = 0;
        if (!skip)
            this._resetBody();
        this._since = skip ? this._tm.snapSeconds : 0;
        this._pacer.setRate(60);
        this._pacer.reset();
        this._aim();
        this._resize();
        this._draw();
    }}

    close() {{
        this._card = null;
        this._since = 0;
        this._stream = 0;
        this._tucked = false;
        const seedSize = Math.max(8, Math.min(20, this._notch.height - 4, this._notch.width));
        this._closeTargetW = clamp(this._body.pos[2], seedSize, Math.max(seedSize, this._notch.width - 4));
        this._pacer.setRate(this._fast() ? 60 : 30);
        this._aim();
        this._resize();
        this._draw();
    }}

    step(dt) {{
        this._since += dt;
        this._aim();
        const pouring = this._since < this._tm.pourSeconds;
        const {{stiffness, damping}} = springPhaseParams(this._tm, {{
            isOpen: this._card !== null,
            pouring,
            tucked: this._tucked,
        }});
        const prevY = this._body.pos[1];
        this._body.step(dt, stiffness, damping);
        if (this._card && this._since >= this._tm.dropSeconds &&
            prevY >= this._card.y - 0.05 && this._body.pos[1] < this._card.y) {{
            this._body.pos[1] = this._card.y;
            if (this._body.vel[1] < 0)
                this._body.vel[1] = 0;
        }}
        this._body.clampSize(8);
        this._merge = this._card || this._tucked ? 0 : closeMergeFactor(
            this._notch.y + this._notch.height,
            this._body.pos[1],
            this._body.pos[3],
            Math.max(8, this._notch.height - 4),
            !this._body.settled,
            1,
        );
        const ps = pourStream(this._since, {{
            dropSeconds: this._tm.dropSeconds,
            snapSeconds: this._tm.snapSeconds,
            opening: this._card !== null,
        }});
        this._stream = ps.stream;
        if (!this._card && !pouring && this._body.settled && this._reachRect !== null) {{
            this._pacer.setRate(30);
            this._merge = 0;
            this._stream = 0;
            this._resetBody();
            this._resize();
        }}
        this._pacer.setRate(this._fast() ? 60 : 30);
        this._draw();
    }}

    sample() {{
        const fast = this._fast();
        const settled = this._body.settled && this._since >= this._tm.pourSeconds;
        const u = this._uniforms;
        return {{
            holderVis: true,
            liquidAlloc: [this._bounds.width, this._bounds.height],
            uSize: [u.u_size_x, u.u_size_y],
            drawnNotch: {{
                x: this._bounds.x + u.u_notch_x,
                y: this._bounds.y + u.u_notch_y,
                w: u.u_notch_w,
                h: u.u_notch_h,
                r: Math.min(20, u.u_notch_h * 0.5),
            }},
            drawnBody: {{
                x: this._bounds.x + u.u_body_x,
                y: this._bounds.y + u.u_body_y,
                w: u.u_body_w,
                h: u.u_body_h,
                r: 22,
            }},
            hasBody: u.u_has_body >= 0.5,
            stream: u.u_stream,
            merge: u.u_merge,
            settled: this._body.settled,
            driver: settled ? 'idle' : (fast ? 'timeline' : 'timer'),
            pacerFps: Math.round((1e6 / this._pacer._interval) * 100) / 100,
        }};
    }}
}}

function runSeg(surf, eventsAtMs, durationMs) {{
    const stepMs = 1000 / 60;
    const steps = Math.round(durationMs / stepMs);
    const frames = [];
    const events = [];
    let nextEv = 0;
    frames.push({{tMs: 0, dtMs: 0, painted: false, event: 'begin', bx: surf.sample()}});
    for (let i = 1; i <= steps; i++) {{
        const tMs = Math.round(i * stepMs * 1000) / 1000;
        while (nextEv < eventsAtMs.length && tMs >= eventsAtMs[nextEv].atMs) {{
            const ev = eventsAtMs[nextEv++];
            events.push({{tMs, label: ev.label}});
            ev.fn(surf);
        }}
        surf.step(1 / 60);
        frames.push({{tMs, dtMs: Math.round(stepMs * 1000) / 1000, painted: true, bx: surf.sample()}});
    }}
    return {{meta: {{}}, events, frames, drawEvents: {{}}}};
}}

const qs = new HeadlessSurface(QS_NOTCH, 'right');
const cal = new HeadlessSurface(CAL_NOTCH, 'center');
const segments = {{}};
segments['qs-open'] = runSeg(qs, [{{atMs: 0, label: 'open', fn: s => s.open(QS_CARD)}}], 900);
segments['qs-close'] = runSeg(qs, [{{atMs: 0, label: 'close', fn: s => s.close()}}], 900);
segments['qs-open-while-closing'] = (() => {{
    runSeg(qs, [{{atMs: 0, label: 'open', fn: s => s.open(QS_CARD)}}], 900);
    return runSeg(qs, [
        {{atMs: 0, label: 'close', fn: s => s.close()}},
        {{atMs: 110, label: 'reopen', fn: s => s.open(QS_CARD)}},
    ], 1000);
}})();
segments['qs-close-while-opening'] = (() => {{
    runSeg(qs, [{{atMs: 0, label: 'close', fn: s => s.close()}}], 900);
    return runSeg(qs, [
        {{atMs: 0, label: 'open', fn: s => s.open(QS_CARD)}},
        {{atMs: 110, label: 'reclose', fn: s => s.close()}},
    ], 1000);
}})();
segments['cal-open'] = runSeg(cal, [{{atMs: 0, label: 'open', fn: s => s.open(CAL_CARD)}}], 900);
segments['cal-close'] = runSeg(cal, [{{atMs: 0, label: 'close', fn: s => s.close()}}], 900);

print(JSON.stringify({{segments}}));
"""
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=True) as f:
        f.write(script)
        f.flush()
        proc = subprocess.run(["gjs", "-m", f.name], check=True, capture_output=True, text=True)
    return json.loads(proc.stdout)


class TraceMetricsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.trace_data = _generate_real_liquid_trace()

    def test_real_liquid_logic_trace_passes_all_smoothness_gates(self):
        failures, notes = trace_metrics.check_trace(self.trace_data)
        self.assertEqual(failures, [], f"smoothness trace regressions: {failures}")
        self.assertTrue(any("trace checks passed=" in n for n in notes))

        with tempfile.TemporaryDirectory() as tmp:
            tpath = Path(tmp) / "trace.json"
            tpath.write_text(json.dumps(self.trace_data), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(ROOT / "tools" / "qa" / "trace_metrics.py"), "--check", str(tpath)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
            self.assertIn("PASS:", proc.stdout)

    def test_silk_default_profile_trace_passes_all_smoothness_gates(self):
        silk_trace = _generate_real_liquid_trace("silk")
        failures, _ = trace_metrics.check_trace(silk_trace)
        self.assertEqual(failures, [], f"silk default trace regressions: {failures}")

    def test_stream_snaps_cleanly_and_merge_is_close_only(self):
        open_frames = self.trace_data["segments"]["qs-open"]["frames"][1:]
        self.assertTrue(any(f["bx"]["stream"] > 0 for f in open_frames))
        self.assertTrue(all(f["bx"]["merge"] == 0 for f in open_frames))
        self.assertEqual(open_frames[-1]["bx"]["stream"], 0)
        snapped_idx = next(i for i, f in enumerate(open_frames) if f["tMs"] >= 280.0)
        self.assertTrue(all(f["bx"]["stream"] == 0 for f in open_frames[snapped_idx:]))

        close_frames = self.trace_data["segments"]["qs-close"]["frames"][1:]
        self.assertTrue(all(f["bx"]["stream"] == 0 for f in close_frames))
        self.assertTrue(any(f["bx"]["merge"] > 0 for f in close_frames))
        self.assertEqual(close_frames[-1]["bx"]["merge"], 0)

        reopen_seg = self.trace_data["segments"]["qs-open-while-closing"]
        reopen_t = reopen_seg["events"][-1]["tMs"]
        post_reopen = [f for f in reopen_seg["frames"] if f["tMs"] > reopen_t]
        self.assertTrue(all(f["bx"]["stream"] == 0 for f in post_reopen))
        self.assertTrue(all(f["bx"]["merge"] == 0 for f in post_reopen))

    def test_alloc_vs_usize_mismatch_is_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        broken["segments"]["qs-open"]["frames"][2]["bx"]["uSize"][0] += 12.0
        failures, _ = trace_metrics.check_trace({"segments": {"qs-open": broken["segments"]["qs-open"]}})
        self.assertTrue(any("alloc_vs_u_size_mismatch == 0" in f for f in failures), failures)

    def test_slow_30fps_while_moving_is_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        broken["segments"]["qs-open"]["frames"][3]["bx"]["pacerFps"] = 30.0
        broken["segments"]["qs-open"]["frames"][3]["bx"]["driver"] = "timer"
        failures, _ = trace_metrics.check_trace({"segments": {"qs-open": broken["segments"]["qs-open"]}})
        self.assertTrue(any("slow_30fps_frames == 0" in f for f in failures), failures)

    def test_premature_close_reset_is_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        seg = broken["segments"]["qs-close"]
        seg["frames"][18]["bx"]["settled"] = False
        seg["frames"][18]["bx"]["hasBody"] = False
        failures, _ = trace_metrics.check_trace({"segments": {"qs-close": seg}})
        self.assertTrue(any("premature_close_reset_frames == 0" in f for f in failures), failures)

    def test_top_edge_y_overshoot_and_excess_width_overshoot_are_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        seg = broken["segments"]["qs-open"]
        seg["frames"][12]["bx"]["drawnBody"]["y"] += 4.5
        seg["frames"][12]["bx"]["drawnBody"]["w"] += 95.0
        failures, _ = trace_metrics.check_trace({"segments": {"qs-open": seg}})
        joined = "\n".join(failures)
        self.assertIn("top edge y overshoot <= 0.5", joined)
        self.assertIn("w overshoot in [2.0%, 6.5%]", joined)

    def test_close_rebound_and_floor_hit_are_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        seg = broken["segments"]["qs-close"]
        seg["frames"][12]["bx"]["drawnBody"]["h"] = 8.0
        seg["frames"][13]["bx"]["drawnBody"]["h"] = 24.0
        failures, _ = trace_metrics.check_trace({"segments": {"qs-close": seg}})
        joined = "\n".join(failures)
        self.assertIn("close min_h >= 16.0", joined)
        self.assertIn("close rebound_h <= 3.0", joined)

    def test_reopen_droplet_yank_is_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        seg = broken["segments"]["qs-open-while-closing"]
        reopen_idx = next(i for i, f in enumerate(seg["frames"]) if f["tMs"] > seg["events"][-1]["tMs"])
        seg["frames"][reopen_idx + 2]["bx"]["drawnBody"]["h"] = 42.0
        failures, _ = trace_metrics.check_trace({"segments": {"qs-open-while-closing": seg}})
        joined = "\n".join(failures)
        self.assertIn("reopen yank_delta >= -20.0", joined)
        self.assertIn("reopen min_h >= 55.0", joined)

    def test_notch_vertical_relayout_flash_is_caught(self):
        broken = json.loads(json.dumps(self.trace_data))
        seg = broken["segments"]["qs-open"]
        seg["frames"][4]["bx"]["drawnNotch"]["h"] = 53.0
        failures, _ = trace_metrics.check_trace({"segments": {"qs-open": seg}})
        self.assertTrue(any("notch_h_jump_max <= 0.5" in f for f in failures), failures)

    def test_shell_qa_check_integrates_trace_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            (out / "metrics.json").write_text("{}", encoding="utf-8")
            (out / "DONE").write_text("ok", encoding="utf-8")
            (out / "trace.json").write_text(json.dumps(self.trace_data), encoding="utf-8")
            bad, notes = shell_qa.check("Bordeaux", out)
            self.assertEqual(bad, [], f"expected clean trace in shell_qa.check: {bad}")
            self.assertTrue(any("Bordeaux: trace:" in n for n in notes))

            broken = json.loads(json.dumps(self.trace_data))
            broken["segments"]["qs-open"]["frames"][2]["bx"]["uSize"][0] += 8.0
            (out / "trace.json").write_text(json.dumps(broken), encoding="utf-8")
            bad_after, _ = shell_qa.check("Bordeaux", out)
            self.assertTrue(any("Bordeaux: trace:" in item for item in bad_after))

    def test_open_overshoot_uses_pre_event_baseline_even_if_first_paint_is_late(self):
        seg = json.loads(json.dumps(self.trace_data["segments"]["qs-open"]))
        # Simulate first post-open painted frame arriving after initial spring advance
        early_end = next(i for i, f in enumerate(seg["frames"]) if f["tMs"] > 120)
        seg["frames"] = [seg["frames"][0]] + seg["frames"][early_end:]
        seg["frames"][0]["bx"]["drawnBody"] = None
        seg["frames"][0]["bx"]["springBody"] = {"x": 1822.0, "y": 18.0, "w": 20.0, "h": 20.0}
        seg["events"][0]["tMs"] = 0.8
        failures, _ = trace_metrics.check_trace({"segments": {"qs-open": seg}})
        self.assertEqual(failures, [], f"late first paint should still measure from t=0 baseline: {failures}")


if __name__ == "__main__":
    unittest.main()
