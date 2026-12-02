// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Pure unit tests for Atelier v3 liquid math, analytical springs, waves, pour seeds,
// buffer bounds, and Hippocrene yield logic.
// Run: gjs -m tests/test_liquid_logic.js

import System from 'system';
import {
    DARK_TEXT_LUMINANCE_CAP,
    DEFAULT_LIQUID_PALETTES,
    LIGHT_TEXT_LUMINANCE_FLOOR,
    SpringRect,
    SpringValue,
    Waves,
    computeBufferBounds,
    computePourSeed,
    foldTime,
    parseLiquidPalette,
    pourTimingsForProfile,
    shouldYieldCenterNotch,
} from '../extensions/bordeaux-aura@hamza-gouda/liquidLogic.js';

let passed = 0, failed = 0;
function ok(cond, msg) {
    if (cond) {
        passed++;
    } else {
        failed++;
        print(`FAIL ${msg}`);
    }
}
const approx = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);

// --- exact analytical spring step invariance
{
    const a = new SpringValue(0);
    const b = new SpringValue(0);
    a.aim(100);
    b.aim(100);
    a.step(0.016, 280, 0.68);
    a.step(0.016, 280, 0.68);
    b.step(0.032, 280, 0.68);
    approx(a.pos, b.pos, 1e-9, '1D spring two half-steps match one full step');
    approx(a.vel, b.vel, 1e-9, '1D spring velocity invariant across frame rates');
    for (let i = 0; i < 120; i++)
        a.step(0.016, 280, 0.68);
    ok(a.settled && Math.abs(a.pos - 100) < 0.05, '1D spring settles onto target');
}

{
    const r1 = new SpringRect();
    const r2 = new SpringRect();
    r1.aim(100, 50, 420, 560);
    r2.aim(100, 50, 420, 560);
    r1.step(0.016, [280, 340, 300, 240], 0.68);
    r1.step(0.016, [280, 340, 300, 240], 0.68);
    r2.step(0.032, [280, 340, 300, 240], 0.68);
    for (let i = 0; i < 4; i++)
        approx(r1.pos[i], r2.pos[i], 1e-9, `SpringRect[${i}] step invariant`);
    for (let i = 0; i < 150; i++)
        r1.step(0.016, [280, 340, 300, 240], 0.68);
    ok(r1.settled, 'SpringRect settles cleanly');
}

// --- waves ring buffer & expiry
{
    const w = new Waves();
    ok(!w.active, 'fresh waves are inactive');
    w.add(10, 20, 0.8);
    w.add(30, 40, 0.6);
    w.add(50, 60, 0.5);
    w.add(70, 80, 0.4);
    w.add(90, 100, 0.9); // overwrites slot 0
    ok(w.active, 'waves active after add');
    approx(w.data[0], 90, 1e-5, 'ring buffer overwrote oldest slot');
    w.step(1.0);
    ok(w.active, 'waves remain active at 1.0s');
    w.step(1.5);
    ok(!w.active, 'waves expire completely at 2.5s');
}

// --- pour seed geometry (left, center, right alignment + clamping inside body)
{
    const rightNotch = {x: 1760, y: 8, width: 144, height: 40};
    const qsBody = {x: 1470, y: 56, width: 434, height: 480};
    const rightSeed = computePourSeed(rightNotch, qsBody, {align: 'right', dropSize: 54, dropGap: 10});
    ok(rightSeed.x >= qsBody.x + 12 && rightSeed.x + rightSeed.width <= qsBody.x + qsBody.width - 12,
        'right-aligned Quick Settings seed clamped inside body');
    ok(rightSeed.y === 58, 'seed sits directly below notch gap');

    const centerNotch = {x: 860, y: 8, width: 200, height: 40};
    const calBody = {x: 610, y: 56, width: 700, height: 500};
    const centerSeed = computePourSeed(centerNotch, calBody, {align: 'center', dropSize: 54, dropGap: 10});
    approx(centerSeed.x + centerSeed.width / 2, 960, 1, 'center seed aligns with center notch');

    const leftNotch = {x: 16, y: 8, width: 84, height: 40};
    const leftBody = {x: 16, y: 56, width: 260, height: 300};
    const leftSeed = computePourSeed(leftNotch, leftBody, {align: 'left', dropSize: 54, dropGap: 10});
    ok(leftSeed.x >= leftBody.x + 12, 'left seed clamped inside left edge');
}

// --- monitor-edge buffer bounds clamping
{
    const mon = {x: 0, y: 0, width: 1920, height: 1080};
    const rightNotch = {x: 1760, y: 8, width: 144, height: 40};
    const qsBody = {x: 1470, y: 56, width: 434, height: 480};
    const b = computeBufferBounds(rightNotch, qsBody, 56, mon);
    eq([b.x + b.width, b.y, b.clampRight, b.clampTop, b.clampLeft],
        [1920, 0, 1, 1, 0], 'clamps right and top buffer edges cleanly to monitor');
}

// --- Hippocrene center notch yield detection
ok(shouldYieldCenterNotch('panel-box hippocrene-joined'), 'yields on space-separated hippocrene-joined');
ok(shouldYieldCenterNotch(['hippocrene-joined', 'bordeaux-liquid-notch']), 'yields on iterable class list');
ok(!shouldYieldCenterNotch('bordeaux-liquid-notch'), 'does not yield without hippocrene-joined');
ok(!shouldYieldCenterNotch(null), 'handles null safely');

// --- palettes & luminance constants
{
    ok(DARK_TEXT_LUMINANCE_CAP < 0.129, 'dark luminance cap ensures >= 4.5:1 for #dfe2e8/#f3ecee');
    ok(LIGHT_TEXT_LUMINANCE_FLOOR >= 0.70, 'light luminance floor ensures >= 4.5:1 for #2B1A1E');
    ok(!DEFAULT_LIQUID_PALETTES.Bordeaux.isLight && !DEFAULT_LIQUID_PALETTES['Oxblood-Noir'].isLight,
        'dark variants keep isLight=false');
    ok(DEFAULT_LIQUID_PALETTES['Merlot-Day'].isLight, 'Merlot-Day sets isLight=true');

    const parsed = parseLiquidPalette({
        variant: 'Merlot-Day',
        scheme: 'light',
        liquid: {base: '#F6F0E8', deep: '#E7D5CE', vein: '#B87A88', key: '#FFFFFF', rim: '#9A5A6A'},
    });
    ok(parsed.isLight && Math.abs(parsed.base[0] - 0xF6 / 255) < 1e-6, 'parses light doc liquid block');
    approx(foldTime(950, 900), 850, 1e-6, 'foldTime reflects at limit');
    ok(pourTimingsForProfile('liquid').pourSeconds < pourTimingsForProfile('velvet').pourSeconds,
        'liquid profile pours snappier than velvet');
}

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
