# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda

"""Computes frame timing, shader sync, velocity continuity, and overshoot metrics."""

import argparse
import json
import math
import pathlib
import sys

OPEN_SEGMENTS = {"open", "qs-open", "cal-open"}
CLOSE_SEGMENTS = {"close", "qs-close", "cal-close"}
REOPEN_SEGMENTS = {"open-while-closing", "qs-open-while-closing", "cal-open-while-closing"}
MOTION_SEGMENTS = OPEN_SEGMENTS | CLOSE_SEGMENTS | REOPEN_SEGMENTS | {
    "close-while-opening",
    "qs-close-while-opening",
    "cal-close-while-opening",
}


def percentile(vals, p):
    if not vals:
        return None
    s = sorted(vals)
    idx = (len(s) - 1) * p
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return s[lo]
    return s[lo] + (s[hi] - s[lo]) * (idx - lo)


def fmt(v, digits=2):
    if v is None:
        return "n/a"
    return f"{v:.{digits}f}"


def max_channel_jumps(frames, getter, channels=("x", "y", "w", "h", "r")):
    best = {c: (0.0, None) for c in channels}
    prev = None
    for f in frames:
        cur = getter(f)
        if cur is None or prev is None:
            prev = cur
            continue
        for c in channels:
            a = prev.get(c)
            b = cur.get(c)
            if a is not None and b is not None:
                d = abs(b - a)
                if d > best[c][0]:
                    best[c] = (d, f.get("tMs"))
        prev = cur
    return best


def max_scalar_jump(frames, getter):
    best = 0.0
    best_t = None
    prev = None
    for f in frames:
        cur = getter(f)
        if cur is not None and prev is not None:
            d = abs(cur - prev)
            if d > best:
                best = d
                best_t = f.get("tMs")
        if cur is not None:
            prev = cur
    return best, best_t


def velocity_stats(frames, getter, event_times, channels=("x", "y", "w", "h")):
    pts = []
    for f in frames:
        r = getter(f)
        if r is not None:
            pts.append((f["tMs"], r))
    if len(pts) < 3:
        return {"maxDv": {}, "reversals": {}}

    final = pts[-1][1]
    max_dv = {}
    reversals = {}
    for c in channels:
        vels = []
        for i in range(1, len(pts)):
            t0, r0 = pts[i - 1]
            t1, r1 = pts[i]
            dt_s = (t1 - t0) / 1000.0
            v0 = r0.get(c)
            v1 = r1.get(c)
            if dt_s > 1e-4 and v0 is not None and v1 is not None:
                vels.append((t1, (v1 - v0) / dt_s, v1))
        best_dv = 0.0
        best_dv_t = None
        rev_list = []
        for i in range(1, len(vels)):
            t_prev, vp, _ = vels[i - 1]
            t_cur, vc, pos_cur = vels[i]
            dv = abs(vc - vp)
            if dv > best_dv:
                best_dv = dv
                best_dv_t = t_cur
            near_event = any(abs(t_cur - et) <= 35.0 or abs(t_prev - et) <= 35.0 for et in event_times)
            far_from_target = final.get(c) is not None and abs(pos_cur - final[c]) > 3.0
            if not near_event and far_from_target and vp * vc < -25.0:
                rev_list.append((t_cur, round(vp, 1), round(vc, 1), round(pos_cur, 2)))
        max_dv[c] = (best_dv, best_dv_t)
        reversals[c] = rev_list
    return {"maxDv": max_dv, "reversals": reversals}


def analyze_draw_dts(draw_times, t_start, t_end):
    times = [t for t in draw_times if t >= t_start - 1.0 and t <= t_end]
    dts = [times[i] - times[i - 1] for i in range(1, len(times)) if times[i] > times[i - 1]]
    if not dts:
        return {"count": len(times), "p50": None, "p95": None, "max": None, "drops": 0}
    return {
        "count": len(times),
        "p50": percentile(dts, 0.50),
        "p95": percentile(dts, 0.95),
        "max": max(dts),
        "drops": sum(1 for d in dts if d > 22.0),
    }


def detect_surface_key(frames):
    for f in frames:
        if "bx" in f:
            return "bx"
        if "hp" in f:
            return "hp"
    return "bx"


def analyze_segment(name, seg, detail=False):
    lines = []
    checks = []

    def gate(label, ok, val_desc):
        checks.append((f"{name}: {label}", bool(ok), val_desc))

    frames = seg.get("frames", [])
    events = seg.get("events", [])
    draw_events = seg.get("drawEvents", {})
    if not frames:
        return [f"=== {name}: NO FRAMES ==="], [(f"{name}: frames", False, "0 frames")]

    t_first_ev = events[0]["tMs"] if events else 0.0
    t_end = frames[-1]["tMs"]
    ev_times = [e["tMs"] for e in events]
    primary_key = detect_surface_key(frames)

    def surf(f):
        return f.get(primary_key) or {}

    active_frames = [f for f in frames if f["tMs"] >= t_first_ev]
    painted_frames = [f for f in active_frames if f.get("painted")]
    stage_dts = [f["dtMs"] for f in active_frames[1:] if f.get("dtMs", 0) > 0]
    painted_dts = [
        painted_frames[i]["tMs"] - painted_frames[i - 1]["tMs"]
        for i in range(1, len(painted_frames))
    ]

    moving_drivers = set()
    moving_fps = set()
    timer_30_while_moving = 0
    prev_body = None
    for f in active_frames:
        s = surf(f)
        b = s.get("drawnBody")
        moving = not s.get("settled", True)
        if b and prev_body and s.get("hasBody", True):
            if any(abs((b.get(c) or 0) - (prev_body.get(c) or 0)) > 0.15 for c in ("x", "y", "w", "h")):
                moving = True
        if moving:
            moving_drivers.add(s.get("driver"))
            moving_fps.add(s.get("pacerFps"))
            if s.get("driver") == "timer" or (s.get("pacerFps") is not None and s.get("pacerFps") <= 31):
                timer_30_while_moving += 1
        prev_body = b

    lines.append(f"=== {name} (surface={primary_key}) ===")
    ev_str = ", ".join(f"{e['label']}@{fmt(e['tMs'], 1)}ms" for e in events)
    lines.append(f"  events: {ev_str or 'none'} | frames={len(frames)} painted={len(painted_frames)} span={fmt(t_end - t_first_ev, 1)}ms")
    lines.append(
        f"  stage_dt(ms): p50={fmt(percentile(stage_dts, 0.5))} p95={fmt(percentile(stage_dts, 0.95))} "
        f"max={fmt(max(stage_dts) if stage_dts else None)} drops(>22ms)={sum(1 for d in stage_dts if d > 22)}"
    )
    if painted_dts:
        lines.append(
            f"  paint_dt(ms): p50={fmt(percentile(painted_dts, 0.5))} p95={fmt(percentile(painted_dts, 0.95))} "
            f"max={fmt(max(painted_dts))} drops(>22ms)={sum(1 for d in painted_dts if d > 22)}"
        )

    for probe_name, dtimes in draw_events.items():
        if not dtimes:
            continue
        ds = analyze_draw_dts(dtimes, t_first_ev, t_end)
        lines.append(
            f"  draw_dt[{probe_name}]: draws={ds['count']} p50={fmt(ds['p50'])} p95={fmt(ds['p95'])} "
            f"max={fmt(ds['max'])} drops(>22ms)={ds['drops']}"
        )

    lines.append(
        f"  pacing_while_moving: drivers={sorted(str(x) for x in moving_drivers)} "
        f"pacerFps={sorted(x for x in moving_fps if x is not None)} "
        f"slow_30fps_frames={timer_30_while_moving}"
    )
    if name in MOTION_SEGMENTS:
        gate("slow_30fps_frames == 0", timer_30_while_moving == 0, str(timer_30_while_moving))

    alloc_mismatches = []
    for f in active_frames:
        s = surf(f)
        alloc = s.get("liquidAlloc") or s.get("alloc")
        usize = s.get("uSize")
        if alloc and usize and s.get("holderVis", True):
            dw = abs(alloc[0] - usize[0])
            dh = abs(alloc[1] - usize[1])
            if dw > 0.5 or dh > 0.5:
                alloc_mismatches.append((f["tMs"], dw, dh, alloc, usize, f.get("painted")))
    gate("alloc_vs_u_size_mismatch == 0", len(alloc_mismatches) == 0, f"{len(alloc_mismatches)} frames")
    if alloc_mismatches:
        max_m = max(alloc_mismatches, key=lambda x: max(x[1], x[2]))
        painted_m = sum(1 for x in alloc_mismatches if x[5])
        lines.append(
            f"  FLAG alloc_vs_u_size_mismatch: count={len(alloc_mismatches)} (painted={painted_m}) "
            f"max=({fmt(max_m[1])}, {fmt(max_m[2])})px at t={fmt(max_m[0], 1)}ms "
            f"alloc={max_m[3]} uSize={max_m[4]}"
        )
    else:
        lines.append("  alloc_vs_u_size_mismatch: 0 frames > 0.5px")

    bj = max_channel_jumps(active_frames, lambda f: surf(f).get("drawnBody"))
    nj = max_channel_jumps(active_frames, lambda f: surf(f).get("drawnNotch"))
    gate("notch_y_jump_max <= 0.5", nj["y"][0] <= 0.5, f"{fmt(nj['y'][0])}px")
    gate("notch_h_jump_max <= 0.5", nj["h"][0] <= 0.5, f"{fmt(nj['h'][0])}px")
    lines.append(
        "  max_jump[drawnBody]: "
        + " ".join(f"{c}={fmt(bj[c][0])}(@{fmt(bj[c][1], 0)})" for c in ("x", "y", "w", "h", "r"))
    )
    lines.append(
        "  max_jump[drawnNotch]: "
        + " ".join(f"{c}={fmt(nj[c][0])}(@{fmt(nj[c][1], 0)})" for c in ("x", "y", "w", "h", "r"))
        + f" | notch_y_jump_max={fmt(nj['y'][0])} notch_h_jump_max={fmt(nj['h'][0])}"
    )

    vs = velocity_stats(active_frames, lambda f: surf(f).get("drawnBody"), ev_times)
    if vs["maxDv"]:
        lines.append(
            "  max_dv[drawnBody](px/s): "
            + " ".join(f"{c}={fmt(vs['maxDv'][c][0], 0)}(@{fmt(vs['maxDv'][c][1], 0)})" for c in ("x", "y", "w", "h"))
        )
        revs = {c: v for c, v in vs["reversals"].items() if v}
        if revs:
            lines.append(f"  FLAG velocity_reversals[drawnBody]: { {c: len(v) for c, v in revs.items()} }")

    bodies = [(f["tMs"], surf(f).get("drawnBody")) for f in active_frames if surf(f).get("drawnBody")]
    baseline_b = next(
        (
            surf(f).get("drawnBody") or surf(f).get("springBody")
            for f in reversed(frames)
            if f["tMs"] <= t_first_ev and (surf(f).get("drawnBody") or surf(f).get("springBody"))
        ),
        None,
    )
    if len(bodies) >= 2:
        start_b = baseline_b or bodies[0][1]
        end_b = bodies[-1][1]
        overshoots = {}
        for c in ("x", "y", "w", "h"):
            s0, s1 = start_b[c], end_b[c]
            travel = s1 - s0
            vals = [b[c] for _, b in bodies]
            if abs(travel) < 1.0:
                max_dev = max(abs(v - s1) for v in vals)
                overshoots[c] = (max_dev, None)
            elif travel > 0:
                ov = max(0.0, max(vals) - s1)
                overshoots[c] = (ov, 100.0 * ov / travel)
            else:
                ov = max(0.0, s1 - min(vals))
                overshoots[c] = (ov, 100.0 * ov / abs(travel))
        min_h = min(b["h"] for _, b in bodies)
        min_h_idx = next(i for i, (_, b) in enumerate(bodies) if b["h"] == min_h)
        rebound_h = max((b["h"] for _, b in bodies[min_h_idx:]), default=min_h) - min_h
        lines.append(
            "  overshoot[drawnBody]: "
            + " ".join(
                f"{c}={fmt(overshoots[c][0])}px"
                + (f"({fmt(overshoots[c][1], 1)}%)" if overshoots[c][1] is not None else "")
                for c in ("x", "y", "w", "h")
            )
            + f" min_h={fmt(min_h)} rebound_h={fmt(rebound_h)}px"
        )
        if name in OPEN_SEGMENTS:
            w_pct = overshoots["w"][1] or 0.0
            h_pct = overshoots["h"][1] or 0.0
            y_ov = overshoots["y"][0]
            gate("w overshoot in [2.0%, 6.5%]", 2.0 <= w_pct <= 6.5, f"{fmt(w_pct, 1)}%")
            gate("h overshoot in [2.0%, 6.5%]", 2.0 <= h_pct <= 6.5, f"{fmt(h_pct, 1)}%")
            gate("top edge y overshoot <= 0.5", y_ov <= 0.5, f"{fmt(y_ov)}px")
        if name in CLOSE_SEGMENTS:
            premature = [
                f["tMs"] for f in active_frames
                if not surf(f).get("settled", True) and surf(f).get("hasBody") is False
            ]
            gate("premature_close_reset_frames == 0", len(premature) == 0, str(len(premature)))
            gate("close min_h >= 16.0", min_h >= 16.0, f"{fmt(min_h)}px")
            gate("close rebound_h <= 3.0", rebound_h <= 3.0, f"{fmt(rebound_h)}px")

        ref_t = events[-1]["tMs"] if name in (REOPEN_SEGMENTS | {"close-while-opening", "qs-close-while-opening", "cal-close-while-opening"}) else t_first_ev
        settle_geom = None
        for i in range(len(bodies) - 1, -1, -1):
            _t_b, b = bodies[i]
            if any(abs(b[c] - end_b[c]) > 1.0 for c in ("x", "y", "w", "h")):
                if i + 1 < len(bodies):
                    settle_geom = bodies[i + 1][0] - ref_t
                break
        else:
            settle_geom = 0.0
        settle_flag = next((f["tMs"] - ref_t for f in active_frames if f["tMs"] > ref_t + 20 and surf(f).get("settled")), None)
        idle_t = next((f["tMs"] - ref_t for f in active_frames if f["tMs"] > ref_t + 20 and surf(f).get("driver") == "idle"), None)
        lines.append(f"  settle_ms(from t={fmt(ref_t, 1)}): body<=1px={fmt(settle_geom, 1)} spring.settled={fmt(settle_flag, 1)} driver_idle={fmt(idle_t, 1)}")

    if name in REOPEN_SEGMENTS and len(events) >= 2:
        t_int = events[-1]["tMs"]
        after_b = [
            (f["tMs"] - t_int, surf(f).get("drawnBody"))
            for f in active_frames
            if f["tMs"] > t_int and surf(f).get("drawnBody")
        ]
        if after_b:
            h_at_reopen = after_b[0][1]["h"]
            min_after = min(after_b[:15], key=lambda x: x[1]["h"])
            yank_delta = min_after[1]["h"] - h_at_reopen
            lines.append(
                f"  reopen_yank_check: h_at_reopen={fmt(h_at_reopen)} min_h_within_15f={fmt(min_after[1]['h'])} "
                f"(delta={fmt(yank_delta)}px at +{fmt(min_after[0], 1)}ms)"
            )
            gate("reopen yank_delta >= -20.0", yank_delta >= -20.0, f"{fmt(yank_delta)}px")
            gate("reopen min_h >= 55.0", min_after[1]["h"] >= 55.0, f"{fmt(min_after[1]['h'])}px")
        else:
            gate("reopen frames captured", False, "0 post-reopen frames")

    if detail and active_frames:
        lines.append("  sample_frames:")
        for f in active_frames[:15]:
            s = surf(f)
            db = s.get("drawnBody") or {}
            lines.append(
                f"    t={fmt(f['tMs'], 1)} drv={s.get('driver')} fps={s.get('pacerFps')} "
                f"settled={s.get('settled')} body=({fmt(db.get('x'))},{fmt(db.get('y'))},{fmt(db.get('w'))},{fmt(db.get('h'))})"
            )

    return lines, checks


def analyze_trace(data, detail=False):
    out_lines = []
    all_checks = []
    segments = data.get("segments", {})
    if not segments:
        return ["TRACE: NO SEGMENTS"], [("trace: segments", False, "0 segments")]
    for seg_name, seg in segments.items():
        seg_lines, seg_checks = analyze_segment(seg_name, seg, detail=detail)
        out_lines.extend(seg_lines)
        out_lines.append("")
        all_checks.extend(seg_checks)
    return out_lines, all_checks


def check_trace(data):
    """Return (failures, notes) for integration with tools/shell_qa.py."""
    lines, checks = analyze_trace(data, detail=False)
    failures = [f"{label}: got {val}" for label, ok, val in checks if not ok]
    notes = [
        f"trace checks passed={sum(1 for _l, ok, _v in checks if ok)}/{len(checks)}"
    ]
    notes.extend(line.strip() for line in lines if "overshoot[drawnBody]" in line or "reopen_yank_check" in line)
    return failures, notes


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("traces", nargs="+", help="Path(s) to trace.json")
    ap.add_argument("--detail", action="store_true", help="Print detailed transition windows")
    ap.add_argument("--check", action="store_true", help="Fail if any deterministic smoothness threshold is violated")
    args = ap.parse_args()

    out_lines = []
    all_checks = []
    for path_str in args.traces:
        p = pathlib.Path(path_str)
        data = json.loads(p.read_text(encoding="utf-8"))
        out_lines.append("############################################################")
        out_lines.append(f"TRACE: {p}")
        out_lines.append("############################################################")
        seg_lines, seg_checks = analyze_trace(data, detail=args.detail)
        out_lines.extend(seg_lines)
        all_checks.extend(seg_checks)

    if args.check:
        failures = [c for c in all_checks if not c[1]]
        if failures:
            for label, _ok, val in failures:
                print(f"FAIL {label}: got {val}", file=sys.stderr)
            print(f"FAIL: {len(failures)}/{len(all_checks)} checks failed", file=sys.stderr)
            return 1
        print(f"PASS: {len(all_checks)}/{len(all_checks)} checks passed")
        return 0

    print("\n".join(out_lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
