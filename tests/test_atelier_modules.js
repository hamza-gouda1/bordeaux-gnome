// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Pure unit tests for Atelier motion profiles, chrome formatters, and lockscreen stylesheet paths.
// Run: gjs -m tests/test_atelier_modules.js

import System from 'system';
import {MOTION_PROFILES, computeSeamSnap, motionTimings} from '../extensions/bordeaux-aura@hamza-gouda/motionLogic.js';
import {bevelSpec, formatPercent} from '../extensions/bordeaux-aura@hamza-gouda/chromeLogic.js';
import {lockStylesheetPaths} from '../extensions/bordeaux-aura@hamza-gouda/lockscreenLogic.js';

let passed = 0, failed = 0;
function ok(cond, msg) {
    if (cond) {
        passed++;
    } else {
        failed++;
        print(`FAIL ${msg}`);
    }
}
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);

// --- motion profiles (v2 + v1 preserved)
for (const name of ['silk', 'spring', 'cinema', 'atelier', 'velvet', 'crisp']) {
    const t = motionTimings(name);
    ok(t.map > 0 && t.popupOpen > 0 && t.osdShow > 0 && t.workspace > 0, `${name}: positive durations`);
    ok(t.scaleIn > 0.8 && t.scaleIn < 1.0, `${name}: scaleIn < 1.0`);
    ok(t.liftHover > 1.0 && t.liftPress < 1.0, `${name}: tactile lift/press scale bounds`);
    ok(typeof t.openMode === 'string' && typeof t.closeMode === 'string', `${name}: easing modes defined`);
}
ok(MOTION_PROFILES.velvet.map > MOTION_PROFILES.atelier.map &&
   MOTION_PROFILES.atelier.map > MOTION_PROFILES.crisp.map, 'velvet > atelier > crisp duration ordering');
ok(MOTION_PROFILES.cinema.map > MOTION_PROFILES.spring.map &&
   MOTION_PROFILES.spring.map > MOTION_PROFILES.silk.map, 'cinema > spring > silk duration ordering');
eq(motionTimings('unknown'), motionTimings('silk'), 'unknown profile falls back to silk');

// --- tiled resize seam snapper
const leftHalf = {x: 0, y: 56, width: 900, height: 1000};
const seamE = computeSeamSnap(leftHalf, ['E'], [
    {id: 2, rect: {x: 904, y: 56, width: 1016, height: 1000}},
    {id: 3, rect: {x: 950, y: 56, width: 500, height: 1000}}, // gap > maxGap ignored
    {id: 4, rect: {x: 904, y: 1200, width: 400, height: 300}}, // no vertical overlap ignored
]);
eq(seamE, [{id: 2, rect: {x: 900, y: 56, width: 1020, height: 1000}}], 'closes 4px E-edge seam');

const rightHalf = {x: 900, y: 56, width: 1020, height: 1000};
const seamW = computeSeamSnap(rightHalf, ['W'], [{id: 1, rect: {x: 0, y: 56, width: 895, height: 1000}}]);
eq(seamW, [{id: 1, rect: {x: 0, y: 56, width: 900, height: 1000}}], 'closes 5px W-edge seam');

const seamS = computeSeamSnap({x: 0, y: 56, width: 1920, height: 500}, ['S'], [
    {id: 5, rect: {x: 0, y: 562, width: 1920, height: 500}},
]);
eq(seamS, [{id: 5, rect: {x: 0, y: 556, width: 1920, height: 506}}], 'closes 6px S-edge seam');

const flushAlready = computeSeamSnap(leftHalf, ['E'], [{id: 2, rect: {x: 900, y: 56, width: 1020, height: 1000}}]);
eq(flushAlready, [], 'zero gap leaves partner unchanged');

// --- chrome formatters & bevels
eq(formatPercent(0), '0%', 'zero percent');
eq(formatPercent(0.624), '62%', 'rounded percentage');
eq(formatPercent(1.25), '125%', 'over-amplified volume supported cleanly');
eq(formatPercent(1.526245, 1.526245), '150%', 'over-amplified +11 dB max maps cleanly to 150%');
eq(formatPercent(1.2631225, 1.526245), '125%', 'over-amplified midpoint maps cleanly to 125%');
eq(formatPercent(1.0, 1.526245), '100%', '100% boundary preserved when over-amplified max set');
eq(formatPercent(1.53), '150%', 'clamped at 150% without maxValue');
eq(formatPercent(-0.4), '0%', 'negative clamped to 0%');
eq(formatPercent('nan'), '0%', 'non-finite clamped to 0%');

const darkBevel = bevelSpec(false, 22);
const lightBevel = bevelSpec(true, 22);
ok(darkBevel.topRgba[3] < lightBevel.topRgba[3], 'light bevel stronger than dark catchlight');

// --- lockscreen stylesheet resolver
eq(lockStylesheetPaths('/themes', 'Bordeaux', false),
    ['/themes/Bordeaux/gnome-shell/gnome-shell.css'], 'base lockscreen path');
eq(lockStylesheetPaths('/themes', 'Merlot-Day', true),
    ['/themes/Merlot-Day/gnome-shell/gnome-shell.css', '/themes/Merlot-Day/gnome-shell/lock-ceremonial.css'],
    'ceremonial adds display font sheet');

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
