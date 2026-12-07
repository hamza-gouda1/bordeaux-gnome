#!/usr/bin/env python3
# Copyright (C) Hamza Gouda
# SPDX-License-Identifier: GPL-3.0-or-later
"""Synthesize damped acoustic Bordeaux Freedesktop sound theme into sounds/bordeaux/."""

import argparse
import io
import pathlib
import shutil
import subprocess
import sys
import wave

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "sounds" / "bordeaux"
STEREO_DIR = OUT_DIR / "stereo"
SR = 44100


def env_attack_decay(n, attack_s, decay_tau_s):
    t = np.arange(n, dtype=np.float64) / SR
    a_n = max(1, int(attack_s * SR))
    atk = np.ones(n, dtype=np.float64)
    atk[:a_n] = 0.5 * (1.0 - np.cos(np.pi * np.arange(a_n) / a_n))
    tail_fade = max(1, int(0.012 * SR))
    rel = np.ones(n, dtype=np.float64)
    rel[-tail_fade:] = 0.5 * (1.0 + np.cos(np.pi * np.arange(tail_fade) / tail_fade))
    return atk * np.exp(-t / max(0.005, decay_tau_s)) * rel


def modal_note(freq, dur_s, decay_s=0.14, partials=(1.0, 0.28, 0.08), attack_s=0.004):
    n = int(dur_s * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n, dtype=np.float64)
    for k, amp in enumerate(partials, start=1):
        # Slightly faster decay on upper partials emulates warm wooden damping.
        e = env_attack_decay(n, attack_s, decay_s / (1.0 + 0.65 * (k - 1)))
        sig += amp * np.sin(2.0 * np.pi * (freq * k) * t) * e
    return sig


def bandpass_noise(rng, n, low_hz, high_hz):
    noise = rng.normal(0.0, 1.0, n)
    spec = np.fft.rfft(noise)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    weight = np.zeros_like(freqs)
    in_band = (freqs >= low_hz) & (freqs <= high_hz)
    if np.any(in_band):
        span = max(1.0, high_hz - low_hz)
        weight[in_band] = 0.5 * (1.0 - np.cos(2.0 * np.pi * (freqs[in_band] - low_hz) / span))
    filtered = np.fft.irfft(spec * weight, n=n)
    peak = float(np.max(np.abs(filtered)))
    return filtered / peak if peak > 1e-9 else filtered


def place_stereo(buf, offset_s, mono, pan=0.0):
    start = int(offset_s * SR)
    end = min(buf.shape[0], start + len(mono))
    if end <= start:
        return
    seg = mono[:end - start]
    l_gain = np.sqrt(0.5 * (1.0 - pan))
    r_gain = np.sqrt(0.5 * (1.0 + pan))
    buf[start:end, 0] += seg * l_gain
    buf[start:end, 1] += seg * r_gain


def normalize(buf, peak=0.45):
    out = buf.copy()
    tail_n = min(out.shape[0], max(1, int(0.005 * SR)))
    fade = 0.5 * (1.0 + np.cos(np.pi * np.arange(tail_n) / tail_n))
    out[-tail_n:, :] *= fade[:, None]
    m = float(np.max(np.abs(out)))
    if m > 1e-6:
        out = out * (peak / m)
    return np.clip(out, -1.0, 1.0)


def encode_wav_bytes(buf):
    pcm = (buf * 32767.0).astype(np.int16)
    bio = io.BytesIO()
    with wave.open(bio, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    return bio.getvalue()


def can_vorbis():
    ff = shutil.which("ffmpeg")
    if not ff:
        return False
    res = subprocess.run([ff, "-hide_banner", "-encoders"], capture_output=True, text=True, check=False)
    return "libvorbis" in res.stdout


def write_clip(name, buf, ffmpeg_bin):
    wav_data = encode_wav_bytes(normalize(buf))
    if ffmpeg_bin:
        out_path = STEREO_DIR / f"{name}.oga"
        proc = subprocess.run(
            [ffmpeg_bin, "-y", "-v", "error", "-f", "wav", "-i", "pipe:0",
             "-fflags", "+bitexact", "-flags:a", "+bitexact",
             "-c:a", "libvorbis", "-q:a", "3", str(out_path)],
            input=wav_data,
            check=True,
        )
        _ = proc
        return out_path
    out_path = STEREO_DIR / f"{name}.wav"
    out_path.write_bytes(wav_data)
    return out_path


def build_clips():
    rng = np.random.default_rng(1962)
    clips = {}

    # Tactile detents & alerts
    b = np.zeros((int(0.095 * SR), 2))
    place_stereo(b, 0.0, modal_note(293.66, 0.09, decay_s=0.032, partials=(1.0, 0.22), attack_s=0.002), -0.04)
    clips["audio-volume-change"] = b

    b = np.zeros((int(0.32 * SR), 2))
    place_stereo(b, 0.0, modal_note(587.33, 0.30, decay_s=0.11, partials=(1.0, 0.35, 0.10)), -0.06)
    place_stereo(b, 0.004, modal_note(880.0, 0.28, decay_s=0.09, partials=(0.35, 0.10)), 0.08)
    clips["bell"] = b

    b = np.zeros((int(0.46 * SR), 2))
    place_stereo(b, 0.0, modal_note(392.00, 0.26, decay_s=0.10), -0.10)
    place_stereo(b, 0.075, modal_note(587.33, 0.36, decay_s=0.14), 0.10)
    clips["complete"] = b

    b = np.zeros((int(0.28 * SR), 2))
    place_stereo(b, 0.0, modal_note(440.00, 0.26, decay_s=0.10), -0.05)
    place_stereo(b, 0.03, modal_note(554.37, 0.24, decay_s=0.09, partials=(0.6, 0.15)), 0.06)
    clips["dialog-information"] = b

    b = np.zeros((int(0.30 * SR), 2))
    place_stereo(b, 0.0, modal_note(440.00, 0.18, decay_s=0.07), -0.08)
    place_stereo(b, 0.085, modal_note(554.37, 0.20, decay_s=0.09), 0.08)
    clips["dialog-question"] = b

    b = np.zeros((int(0.36 * SR), 2))
    place_stereo(b, 0.0, modal_note(349.23, 0.20, decay_s=0.08, partials=(1.0, 0.32, 0.14)), -0.06)
    place_stereo(b, 0.095, modal_note(293.66, 0.25, decay_s=0.11, partials=(1.0, 0.28)), 0.06)
    clips["dialog-warning"] = b

    b = np.zeros((int(0.38 * SR), 2))
    place_stereo(b, 0.0, modal_note(220.00, 0.22, decay_s=0.09, partials=(1.0, 0.35, 0.15)), -0.05)
    place_stereo(b, 0.11, modal_note(164.81, 0.26, decay_s=0.12, partials=(1.0, 0.30, 0.12)), 0.05)
    clips["dialog-error"] = b

    b = np.zeros((int(0.32 * SR), 2))
    place_stereo(b, 0.0, modal_note(440.00, 0.20, decay_s=0.08), -0.08)
    place_stereo(b, 0.055, modal_note(659.25, 0.25, decay_s=0.10), 0.08)
    clips["message"] = b

    b = np.zeros((int(0.24 * SR), 2))
    place_stereo(b, 0.0, modal_note(659.25, 0.22, decay_s=0.08, partials=(1.0, 0.30, 0.08)), 0.04)
    clips["message-new-instant"] = b

    b = np.zeros((int(0.26 * SR), 2))
    for i, freq in enumerate((293.66, 369.99, 440.00)):
        place_stereo(b, i * 0.038, modal_note(freq, 0.16, decay_s=0.065), -0.10 + i * 0.10)
    clips["device-added"] = b

    b = np.zeros((int(0.26 * SR), 2))
    for i, freq in enumerate((440.00, 369.99, 293.66)):
        place_stereo(b, i * 0.038, modal_note(freq, 0.16, decay_s=0.065), 0.10 - i * 0.10)
    clips["device-removed"] = b

    b = np.zeros((int(0.32 * SR), 2))
    for i, freq in enumerate((293.66, 440.00, 587.33)):
        place_stereo(b, i * 0.02, modal_note(freq, 0.26, decay_s=0.10, partials=(0.8, 0.2)), 0.0)
    clips["power-plug"] = b

    b = np.zeros((int(0.26 * SR), 2))
    place_stereo(b, 0.0, modal_note(440.00, 0.16, decay_s=0.06), 0.06)
    place_stereo(b, 0.07, modal_note(293.66, 0.18, decay_s=0.08), -0.06)
    clips["power-unplug"] = b

    b = np.zeros((int(0.44 * SR), 2))
    place_stereo(b, 0.0, modal_note(329.63, 0.16, decay_s=0.06), -0.05)
    place_stereo(b, 0.18, modal_note(293.66, 0.22, decay_s=0.09), 0.05)
    clips["battery-low"] = b

    b = np.zeros((int(0.46 * SR), 2))
    place_stereo(b, 0.0, modal_note(293.66, 0.16, decay_s=0.06), -0.06)
    place_stereo(b, 0.17, modal_note(246.94, 0.24, decay_s=0.09, partials=(1.0, 0.30)), 0.06)
    clips["battery-caution"] = b

    # Camera shutter: refined two-curtain mechanical leaf shutter
    n_shut = int(0.135 * SR)
    n_blade = int(0.045 * SR)
    n_latch = int(0.084 * SR)
    b = np.zeros((n_shut, 2))
    blade_noise = bandpass_noise(rng, n_blade, 2200.0, 5200.0) * env_attack_decay(n_blade, 0.0006, 0.0055)
    blade_body = modal_note(620.0, 0.032, decay_s=0.011, partials=(1.0, 0.35, 0.12), attack_s=0.0008) * 0.32
    latch_noise = bandpass_noise(rng, n_latch, 2800.0, 6200.0) * env_attack_decay(n_latch, 0.0006, 0.0070) * 0.78
    latch_body = modal_note(980.0, 0.036, decay_s=0.013, partials=(1.0, 0.25), attack_s=0.0008) * 0.22
    place_stereo(b, 0.0, blade_noise, -0.04)
    place_stereo(b, 0.0, blade_body, -0.04)
    place_stereo(b, 0.048, latch_noise, 0.04)
    place_stereo(b, 0.048, latch_body, 0.04)
    clips["screen-capture"] = b

    # Soft filtered brush sweep for trash empty
    n_trash = int(0.26 * SR)
    b = np.zeros((int(0.275 * SR), 2))
    sweep = rng.normal(0.0, 0.4, n_trash)
    for _ in range(4):
        sweep = 0.5 * sweep + 0.5 * np.concatenate(([0.0], sweep[:-1]))
    sweep *= env_attack_decay(n_trash, 0.015, 0.075)
    place_stereo(b, 0.0, sweep, -0.06)
    place_stereo(b, 0.012, sweep * 0.9, 0.06)
    clips["trash-empty"] = b

    b = np.zeros((int(0.32 * SR), 2))
    place_stereo(b, 0.0, modal_note(392.00, 0.16, decay_s=0.06), -0.08)
    place_stereo(b, 0.065, modal_note(587.33, 0.24, decay_s=0.09), 0.08)
    clips["network-connectivity-established"] = b

    b = np.zeros((int(0.32 * SR), 2))
    place_stereo(b, 0.0, modal_note(440.00, 0.16, decay_s=0.06), 0.06)
    place_stereo(b, 0.075, modal_note(329.63, 0.22, decay_s=0.09), -0.06)
    clips["network-connectivity-lost"] = b

    # Warm architectural login & logout blooms
    b = np.zeros((int(0.85 * SR), 2))
    chord = ((0.0, 146.83, -0.15), (0.04, 293.66, -0.05), (0.09, 369.99, 0.08),
             (0.14, 440.00, -0.08), (0.19, 554.37, 0.14))
    for off, freq, pan in chord:
        place_stereo(b, off, modal_note(freq, 0.65, decay_s=0.26, partials=(1.0, 0.24, 0.06), attack_s=0.012), pan)
    clips["desktop-login"] = b

    b = np.zeros((int(0.75 * SR), 2))
    logout_chord = ((0.0, 554.37, 0.12), (0.05, 440.00, -0.06), (0.11, 369.99, 0.05), (0.17, 293.66, -0.10))
    for off, freq, pan in logout_chord:
        place_stereo(b, off, modal_note(freq, 0.54, decay_s=0.22, partials=(1.0, 0.22, 0.05), attack_s=0.010), pan)
    clips["desktop-logout"] = b

    return clips


def render_index_theme():
    return "\n".join([
        "# Copyright (C) Hamza Gouda",
        "# SPDX-License-Identifier: GPL-3.0-or-later",
        "[Sound Theme]",
        "Name=Bordeaux",
        "Comment=Damped rosewood, felt, and crystal soundscape for Bordeaux GNOME",
        "Inherits=freedesktop",
        "Directories=stereo",
        "",
        "[stereo]",
        "OutputProfile=stereo",
        "",
    ])


def check_sounds():
    problems = []
    idx = OUT_DIR / "index.theme"
    if not idx.is_file() or idx.read_text(encoding="utf-8") != render_index_theme():
        problems.append("sounds/bordeaux/index.theme is missing or stale")
    clips = build_clips()
    ext = ".oga" if can_vorbis() else ".wav"
    ff = shutil.which("ffmpeg")
    for name, buf in clips.items():
        path = STEREO_DIR / f"{name}{ext}"
        if not path.is_file():
            alt = STEREO_DIR / f"{name}.wav"
            if not alt.is_file():
                problems.append(f"missing clip: {path.relative_to(ROOT)}")
                continue
            path = alt
        raw = path.read_bytes()
        if len(raw) <= 1000 or raw[:4] not in (b"OggS", b"RIFF"):
            problems.append(f"invalid audio header/size: {path.relative_to(ROOT)}")
            continue
        if path.suffix == ".oga" and ff:
            res = subprocess.run(
                [ff, "-v", "error", "-i", str(path), "-f", "s16le", "-ac", "2", "-ar", str(SR), "pipe:1"],
                capture_output=True, check=False,
            )
            if res.returncode != 0 or not res.stdout:
                problems.append(f"corrupt vorbis stream: {path.relative_to(ROOT)}")
                continue
            samples = np.frombuffer(res.stdout, dtype=np.int16).astype(np.float64) / 32768.0
            peak = float(np.max(np.abs(samples)))
            if peak > 0.65:
                problems.append(f"peak too high ({peak:.2f}) in {path.relative_to(ROOT)}")
            tail = samples[-min(len(samples), 256):]
            if float(np.max(np.abs(tail))) > 0.02:
                problems.append(f"non-silent tail ({float(np.max(np.abs(tail))):.4f}) in {path.relative_to(ROOT)}")
    return problems, len(clips)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="verify sound theme index and audio clips")
    args = ap.parse_args()

    if args.check:
        problems, n_clips = check_sounds()
        if problems:
            print("sound theme check failed:", *problems, sep="\n  ", file=sys.stderr)
            sys.exit(1)
        print(f"{n_clips} sound clips and index.theme valid")
        return

    STEREO_DIR.mkdir(parents=True, exist_ok=True)
    for old in STEREO_DIR.glob("*"):
        if old.is_file():
            old.unlink()

    ffmpeg_bin = shutil.which("ffmpeg") if can_vorbis() else None
    total_bytes = 0
    clips = build_clips()
    for name, buf in clips.items():
        path = write_clip(name, buf, ffmpeg_bin)
        total_bytes += path.stat().st_size

    (OUT_DIR / "index.theme").write_text(render_index_theme(), encoding="utf-8")
    fmt = "oga (Vorbis)" if ffmpeg_bin else "wav"
    print(f"generated {len(clips)} clips ({fmt}, {total_bytes // 1024} KB total) in {OUT_DIR.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
