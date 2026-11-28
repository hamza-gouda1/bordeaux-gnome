#!/usr/bin/env python3
# Copyright (C) Hamza Gouda
# SPDX-License-Identifier: GPL-3.0-or-later
"""Synthesize damped acoustic Bordeaux Freedesktop sound theme into sounds/bordeaux/."""

import io
import pathlib
import shutil
import subprocess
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
    m = float(np.max(np.abs(buf)))
    if m > 1e-6:
        buf = buf * (peak / m)
    return np.clip(buf, -1.0, 1.0)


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


def write_clip(name, buf, use_vorbis):
    wav_data = encode_wav_bytes(normalize(buf))
    if use_vorbis:
        out_path = STEREO_DIR / f"{name}.oga"
        proc = subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-f", "wav", "-i", "pipe:0",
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

    b = np.zeros((int(0.30 * SR), 2))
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

    # Camera shutter: refined two-curtain mechanical leaf shutter
    n_shut = int(0.135 * SR)
    b = np.zeros((n_shut, 2))
    blade_noise = bandpass_noise(rng, n_shut, 2200.0, 5200.0) * env_attack_decay(n_shut, 0.0006, 0.0055)
    blade_body = modal_note(620.0, 0.032, decay_s=0.011, partials=(1.0, 0.35, 0.12), attack_s=0.0008) * 0.32
    latch_noise = bandpass_noise(rng, n_shut, 2800.0, 6200.0) * env_attack_decay(n_shut, 0.0006, 0.0070) * 0.78
    latch_body = modal_note(980.0, 0.036, decay_s=0.013, partials=(1.0, 0.25), attack_s=0.0008) * 0.22
    place_stereo(b, 0.0, blade_noise, -0.04)
    place_stereo(b, 0.0, blade_body, -0.04)
    place_stereo(b, 0.048, latch_noise, 0.04)
    place_stereo(b, 0.048, latch_body, 0.04)
    clips["screen-capture"] = b

    # Soft filtered brush sweep for trash empty
    n_trash = int(0.26 * SR)
    b = np.zeros((n_trash, 2))
    sweep = rng.normal(0.0, 0.4, n_trash)
    for _ in range(4):
        sweep = 0.5 * sweep + 0.5 * np.roll(sweep, 1)
    sweep *= env_attack_decay(n_trash, 0.015, 0.075)
    place_stereo(b, 0.0, sweep, -0.06)
    place_stereo(b, 0.012, sweep * 0.9, 0.06)
    clips["trash-empty"] = b

    # Warm architectural login bloom
    b = np.zeros((int(0.85 * SR), 2))
    chord = ((0.0, 146.83, -0.15), (0.04, 293.66, -0.05), (0.09, 369.99, 0.08),
             (0.14, 440.00, -0.08), (0.19, 554.37, 0.14))
    for off, freq, pan in chord:
        place_stereo(b, off, modal_note(freq, 0.65, decay_s=0.26, partials=(1.0, 0.24, 0.06), attack_s=0.012), pan)
    clips["desktop-login"] = b

    return clips


def main():
    STEREO_DIR.mkdir(parents=True, exist_ok=True)
    for old in STEREO_DIR.glob("*"):
        if old.is_file():
            old.unlink()

    use_vorbis = can_vorbis()
    total_bytes = 0
    for name, buf in build_clips().items():
        path = write_clip(name, buf, use_vorbis)
        total_bytes += path.stat().st_size

    index_theme = "\n".join([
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
    (OUT_DIR / "index.theme").write_text(index_theme, encoding="utf-8")
    fmt = "oga (Vorbis)" if use_vorbis else "wav"
    print(f"generated {len(build_clips())} clips ({fmt}, {total_bytes // 1024} KB total) in {OUT_DIR.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
