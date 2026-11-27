// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Pure unit tests for Atelier motion profiles, chrome formatters, and lockscreen stylesheet paths.
// Run: gjs -m tests/test_atelier_modules.js

import System from 'system';
import {MOTION_PROFILES, motionTimings} from '../extensions/bordeaux-aura@hamza-gouda/motionLogic.js';
import {bevelSpec, footerMetadata, formatPercent} from '../extensions/bordeaux-aura@hamza-gouda/chromeLogic.js';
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

// --- motion profiles
for (const name of ['atelier', 'velvet', 'crisp']) {
    const t = motionTimings(name);
    ok(t.map > 0 && t.popupOpen > 0 && t.osdShow > 0 && t.workspace > 0, `${name}: positive durations`);
    ok(t.scaleIn > 0.8 && t.scaleIn < 1.0, `${name}: scaleIn < 1.0`);
    ok(t.liftHover > 1.0 && t.liftPress < 1.0, `${name}: tactile lift/press scale bounds`);
}
ok(MOTION_PROFILES.velvet.map > MOTION_PROFILES.atelier.map &&
   MOTION_PROFILES.atelier.map > MOTION_PROFILES.crisp.map, 'velvet > atelier > crisp duration ordering');
eq(motionTimings('unknown'), motionTimings('atelier'), 'unknown profile falls back to atelier');

// --- chrome formatters & bevels
eq(formatPercent(0), '0%', 'zero percent');
eq(formatPercent(0.624), '62%', 'rounded percentage');
eq(formatPercent(1.25), '125%', 'over-amplified volume supported up to 150%+');
eq(formatPercent(-0.4), '0%', 'negative clamped to 0%');
eq(formatPercent('nan'), '0%', 'non-finite clamped to 0%');

const darkBevel = bevelSpec(false, 22);
const lightBevel = bevelSpec(true, 22);
ok(darkBevel.topRgba[3] < lightBevel.topRgba[3], 'light bevel stronger than dark catchlight');
eq(footerMetadata('Bordeaux'), {monogram: 'BORDEAUX ATELIER', subtitle: 'QUIET WINE'}, 'footer Bordeaux');
eq(footerMetadata('Oxblood-Noir').subtitle, 'OBSIDIAN OXBLOOD', 'footer Oxblood');
eq(footerMetadata('Merlot-Day').subtitle, 'IVORY MERLOT', 'footer Merlot');

// --- lockscreen stylesheet resolver
eq(lockStylesheetPaths('/themes', 'Bordeaux', false),
    ['/themes/Bordeaux/gnome-shell/gnome-shell.css'], 'base lockscreen path');
eq(lockStylesheetPaths('/themes', 'Merlot-Day', true),
    ['/themes/Merlot-Day/gnome-shell/gnome-shell.css', '/themes/Merlot-Day/gnome-shell/lock-ceremonial.css'],
    'ceremonial adds display font sheet');

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
