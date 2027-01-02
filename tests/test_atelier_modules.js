// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Pure unit tests for Atelier motion profiles, chrome formatters, and lockscreen stylesheet paths.
// Run: gjs -m tests/test_atelier_modules.js

import GLib from 'gi://GLib';
import System from 'system';
import {
    MOTION_PROFILES,
    computePreviewBufferFix,
    computeSeamSnap,
    computeSymmetricOverviewHorizontal,
    enableUnredirect,
    hasOsdLevel,
    motionTimings,
    resolvePreviewSurfaceRect,
    shouldDeferOverviewRelayout,
    shouldStartOnDesktop,
} from '../extensions/bordeaux-aura@hamza-gouda/motionLogic.js';
import {
    bevelSpec,
    clampOverampVolume,
    formatPercent,
    resolveSliderReadout,
    shouldShowOsdPercent,
    slabInset,
    snapBrightnessPercent,
    snapVolumeToStep,
} from '../extensions/bordeaux-aura@hamza-gouda/chromeLogic.js';
import {lockStylesheetPaths} from '../extensions/bordeaux-aura@hamza-gouda/lockscreenLogic.js';
import {buildOps} from '../extensions/bordeaux-aura@hamza-gouda/follow.js';
import {SettingsWriter} from '../extensions/bordeaux-aura@hamza-gouda/followApply.js';
import {
    AURA_FRAGMENT,
    CARD_LIQUID_FRAGMENT,
    LIQUID_DECLARATIONS,
    LIQUID_FRAGMENT,
} from '../extensions/bordeaux-aura@hamza-gouda/liquidShaders.js';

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

// --- motion profiles (v3 + v2 + v1 preserved)
for (const name of ['liquid', 'silk', 'spring', 'cinema', 'atelier', 'velvet', 'crisp']) {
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
ok(MOTION_PROFILES.liquid.popupMode === 'quart' && MOTION_PROFILES.liquid.liftMode === 'quart',
    'liquid profile uses poised quart curves without rubbery back bounce');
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

// --- chrome formatters, step snapping & bevels
eq(formatPercent(0), '0%', 'zero percent');
eq(formatPercent(0.624), '62%', 'rounded percentage');
eq(formatPercent(1.0), '100%', '100% boundary exact');
eq(formatPercent(1.05), '105%', '105% over-amplified step exact');
eq(formatPercent(1.45), '145%', '145% over-amplified step exact');
eq(formatPercent(1.5), '150%', '150% ceiling exact');
eq(formatPercent(1.526245), '150%', 'over-amplified +11 dB displays as 150%');
eq(formatPercent(-0.4), '0%', 'negative clamped to 0%');
eq(formatPercent('nan'), '0%', 'non-finite clamped to 0%');

// Hardware backlight quantization (+/-1% around 5% multiples)
eq(formatPercent(0.49), '50%', '49% backlight quantization displays 50%');
eq(formatPercent(0.51), '50%', '51% backlight quantization displays 50%');
eq(formatPercent(0.44), '45%', '44% step-down quantization displays 45%');
eq(formatPercent(0.96), '95%', '96% step-up quantization displays 95%');
eq(formatPercent(0.04), '5%', '4% near-bottom step displays 5%');
eq(formatPercent(0.01), '1%', 'minimum 1% backlight not collapsed to 0%');
eq(formatPercent(0.33), '33%', 'discrete keyboard backlight 33% preserved');
eq(formatPercent(0.67), '67%', 'discrete keyboard backlight 67% preserved');
eq(formatPercent(0.64, {snapStep: 0}), '64%', 'manual drag disables snapping');

// Full nvidia_wmi_ec_backlight (span 99) down & up hardware sequences map to clean 5% multiples
const rawDown = [100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 1];
const reportedDown = rawDown.map(r => Math.round(((r - 1) * 100) / 99));
eq(reportedDown.map(p => formatPercent(p / 100)),
    Array.from({length: 21}, (_, i) => `${100 - i * 5}%`),
    'full span=99 step-down sequence renders clean 100%..0%');
const rawUp = [1, 6, 11, 16, 21, 26, 31, 36, 41, 46, 51, 56, 61, 66, 71, 76, 81, 86, 91, 96, 100];
const reportedUp = rawUp.map(r => Math.round(((r - 1) * 100) / 99));
eq(reportedUp.map(p => formatPercent(p / 100)),
    Array.from({length: 21}, (_, i) => `${i * 5}%`),
    'full span=99 step-up sequence renders clean 0%..100%');

eq(clampOverampVolume(100024, 65536), 98304, 'clamps +11 dB (152.62%) stream down to exact 150%');
eq(clampOverampVolume(98304, 65536), null, 'exact 150% ceiling untouched (no recursion)');
eq(clampOverampVolume(65536, 65536), null, '100% normal ceiling untouched');

eq(snapBrightnessPercent(49, 55), null, '49% around 50% skipped to avoid write loops');
eq(snapBrightnessPercent(51, 45), null, '51% around 50% skipped to avoid write loops');
eq(snapBrightnessPercent(47, 42), 50, 'off-grid increase from 42 to 47 snaps up to 50%');
eq(snapBrightnessPercent(42, 47), 40, 'off-grid decrease from 47 to 42 snaps down to 40%');

eq(snapVolumeToStep(100024, 65536, 5, 150), 98304, 'clamps over-amplified stream cleanly onto 150%');
eq(snapVolumeToStep(65520, 65536, 5, 150), null, '99.98% stays untouched (already on 100% step)');
eq(snapVolumeToStep(Math.round(0.67 * 65536), 65536, 5, 150), Math.round(0.65 * 65536),
    'snaps off-grid 67% volume cleanly onto 65%');

// --- slider readout resolution (no release flick, preserves hardware Fn-key quantization)
{
    let r = resolveSliderReadout(null, {value: 0.49, nowMs: 100});
    eq(r.text, '50%', 'initial/hardware 49% snaps to 50%');
    eq(r.state.manualExact, false, 'initial/hardware readout stays non-manual');
    r = resolveSliderReadout(r.state, {value: 0.44, nowMs: 200});
    eq(r.text, '45%', 'hardware 44% snaps to 45%');

    // Drag 40% -> 42%, release, D-Bus echo 42%
    r = resolveSliderReadout(r.state, {value: 0.40, isDragging: true, nowMs: 1000});
    eq(r.text, '40%', 'drag start shows exact 40%');
    r = resolveSliderReadout(r.state, {value: 0.42, isDragging: true, nowMs: 1050});
    eq(r.text, '42%', 'drag move shows exact 42%');
    r = resolveSliderReadout(r.state, {value: 0.42, isDragging: false, userInput: true, nowMs: 1100});
    eq(r.text, '42%', 'drag release keeps exact 42%');
    r = resolveSliderReadout(r.state, {value: 0.42, nowMs: 1150});
    eq(r.text, '42%', 'D-Bus echo keeps exact 42%');

    // Drag 40% -> 49%, release, D-Bus echo 49% (must never flick to 50%)
    r = resolveSliderReadout(r.state, {value: 0.49, isDragging: true, nowMs: 2000});
    eq(r.text, '49%', 'drag to 49% shows exact 49%');
    r = resolveSliderReadout(r.state, {value: 0.49, isDragging: false, userInput: true, nowMs: 2050});
    eq(r.text, '49%', 'release at 49% stays 49% instead of flicking to 50%');
    r = resolveSliderReadout(r.state, {value: 0.49, nowMs: 2120});
    eq(r.text, '49%', 'D-Bus echo at 49% stays 49%');

    // D-Bus int32 truncation echo within echo window (49.8% -> 49%)
    r = resolveSliderReadout(null, {value: 0.498, isDragging: false, userInput: true, nowMs: 3000});
    eq(r.text, '50%', 'rounded 49.8% release shows 50%');
    r = resolveSliderReadout(r.state, {value: 0.49, nowMs: 3030});
    eq(r.text, '49%', 'truncated int32 echo 49% stays exact inside echo window');
    eq(r.state.manualExact, true, 'truncated echo stays in manual exact mode');

    // Scroll/keyboard stepping 47 -> 49 -> 51 -> 53
    r = resolveSliderReadout(null, {value: 0.47, userInput: true, nowMs: 4000});
    eq(r.text, '47%', 'scroll step 47% exact');
    r = resolveSliderReadout(r.state, {value: 0.49, userInput: true, nowMs: 4100});
    eq(r.text, '49%', 'scroll step 49% exact');
    r = resolveSliderReadout(r.state, {value: 0.51, userInput: true, nowMs: 4200});
    eq(r.text, '51%', 'scroll step 51% exact');
    r = resolveSliderReadout(r.state, {value: 0.53, userInput: true, nowMs: 4300});
    eq(r.text, '53%', 'scroll step 53% exact');

    // External Fn-key step after manual drag resets back to hardware 5% quantization
    r = resolveSliderReadout(null, {value: 0.49, userInput: true, nowMs: 5000});
    eq(r.text, '49%', 'manual 49% exact before external step');
    r = resolveSliderReadout(r.state, {value: 0.44, nowMs: 7000});
    eq(r.text, '45%', 'external 44% after manual 49% snaps to 45%');
    eq(r.state.manualExact, false, 'external step clears manualExact');
    r = resolveSliderReadout(r.state, {value: 0.39, nowMs: 7200});
    eq(r.text, '40%', 'subsequent external 39% snaps to 40%');

    // Unchanged value after echo window stays exact; external +-1% after window snaps
    r = resolveSliderReadout(null, {value: 0.49, userInput: true, nowMs: 8000});
    r = resolveSliderReadout(r.state, {value: 0.49, nowMs: 13000});
    eq(r.text, '49%', 'unchanged manual 49% stays exact after echo window');
    r = resolveSliderReadout(null, {value: 0.50, userInput: true, nowMs: 14000});
    r = resolveSliderReadout(r.state, {value: 0.49, nowMs: 19000});
    eq(r.text, '50%', 'external -1% change after echo window snaps back to 50%');
    eq(r.state.manualExact, false, 'external -1% change clears manualExact');

    // Bounds and invalid inputs
    eq(resolveSliderReadout(null, {value: 0, userInput: true}).text, '0%', 'zero slider readout');
    eq(resolveSliderReadout(null, {value: -0.1, userInput: true}).text, '0%', 'negative clamped to 0%');
    eq(resolveSliderReadout(null, {value: NaN, userInput: true}).text, '0%', 'NaN clamped to 0%');
    eq(resolveSliderReadout(null, {value: 1.526245, userInput: true}).text, '150%', 'overamp clamped to 150%');
}

const darkBevel = bevelSpec(false, 22);
const lightBevel = bevelSpec(true, 22);
ok(darkBevel.topRgba[3] < lightBevel.topRgba[3], 'light bevel stronger than dark catchlight');

// --- OSD percentage readout visibility
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: true, iconNames: ['power-profile-power-saver-symbolic']}),
    false, 'Quiet/power-saver mode OSD hides percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: true, iconNames: ['speedometer-symbolic.svg']}),
    false, 'custom speedometer/fan mode OSD hides percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: true, iconNames: []}),
    false, 'labeled OSD with unknown/empty icon names hides percentage');
eq(shouldShowOsdPercent({levelVisible: false, labelVisible: false, iconNames: ['audio-volume-high-symbolic']}),
    false, 'hidden level bar hides percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: false, iconNames: ['display-brightness-symbolic']}),
    true, 'display brightness OSD shows percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: false, iconNames: ['keyboard-brightness-symbolic']}),
    true, 'keyboard backlight OSD shows percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: true, iconNames: ['audio-volume-medium-symbolic']}),
    true, 'volume OSD with Bluetooth device name label shows percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: true, iconNames: ['microphone-sensitivity-high-symbolic']}),
    true, 'microphone sensitivity OSD shows percentage');
eq(shouldShowOsdPercent({levelVisible: true, labelVisible: false, iconNames: []}),
    true, 'unlabeled fallback level OSD shows percentage');

// --- bevel geometry follows the painted slab, not its arrow space or margins
{
    const actor = (x1, y1, x2, y2, parent = null) => ({
        allocation: {x1, y1, x2, y2},
        get_allocation_box: () => {
            throw new Error('forces a relayout, which crashes the Shell during a repaint');
        },
        get_parent: () => parent,
    });
    const boxPointer = actor(1400, 48, 1830, 520);
    const bin = actor(0, 8, 430, 472, boxPointer);
    const box = actor(0, 0, 422, 464, bin);
    eq(slabInset(box, boxPointer), {x: 0, y: 8, width: 422},
        'Quick Settings slab starts below the arrow rise and stops before its margin');
    eq(slabInset(boxPointer, boxPointer), {x: 0, y: 0, width: 430}, 'a target can be its own slab');
    eq(slabInset(box, actor(0, 0, 9, 9)), null, 'a slab outside the target has no inset');
    eq(slabInset(null, boxPointer), null, 'a missing slab has no inset');
}

// --- OSD level bar visibility
eq(hasOsdLevel(null), false, 'null OSD level hides level bar');
eq(hasOsdLevel(undefined), false, 'undefined OSD level hides level bar');
eq(hasOsdLevel(NaN), false, 'NaN OSD level hides level bar');
eq(hasOsdLevel(0), true, '0 numeric level keeps muted/0% bar visible');
eq(hasOsdLevel(0.65), true, 'fractional level keeps bar visible');
eq(hasOsdLevel(1.5), true, 'overamplified level keeps bar visible');

// --- unredirect moved from Meta to the compositor in GNOME 48
{
    const calls = [];
    const meta = {enable_unredirect_for_display: d => calls.push(`meta:${d}`)};
    const compositor = {enable_unredirect: () => calls.push('compositor')};
    eq(enableUnredirect(meta, {display: 'd'}), true, 'GNOME 46-47 unredirect API found');
    eq(enableUnredirect({}, {display: 'd', compositor}), true, 'GNOME 48+ unredirect API found');
    eq(enableUnredirect({}, {display: 'd'}), false, 'missing unredirect API does not throw');
    eq(calls, ['meta:d', 'compositor'], 'each Shell uses its own unredirect API once');
}

// --- lockscreen stylesheet resolver
eq(lockStylesheetPaths('/themes', 'Bordeaux', false),
    ['/themes/Bordeaux/gnome-shell/lockscreen.css'], 'base lockscreen path');
eq(lockStylesheetPaths('/themes', 'Merlot-Day', true),
    ['/themes/Merlot-Day/gnome-shell/lockscreen.css', '/themes/Merlot-Day/gnome-shell/lock-ceremonial.css'],
    'ceremonial adds display font sheet');

// --- theme follower top-level accent fallback & missing-schema resilience
{
    const docTopAccent = {
        variant: 'Custom',
        scheme: 'dark',
        shellTheme: 'Bordeaux',
        gtkTheme: 'Yaru-dark',
        accent: '#A82A3E',
        keys: [],
    };
    const ops = buildOps(docTopAccent, [docTopAccent]);
    const accentOp = ops.find(o => o.schema === 'org.gnome.shell.extensions.bordeaux-aura' && o.key === 'accent');
    ok(accentOp && accentOp.value === "'#A82A3E'", 'buildOps synthesizes accent op from top-level doc.accent');

    const writer = new SettingsWriter({extDirs: ['/nonexistent-bordeaux-ext-dir']});
    for (const missingSchema of [
        'org.gnome.shell.extensions.blur-my-shell',
        'org.gnome.shell.extensions.dash-to-dock',
        'org.gnome.shell.extensions.user-theme',
    ]) {
        eq(writer.apply({schema: missingSchema, key: 'enabled', value: 'true'}), 'skip',
            `missing optional schema ${missingSchema} skips without throwing`);
    }
    writer.destroy();
}

// --- shader zero-size & GLSL ES safety guards + extension lifecycle & prefs markup checks
{
    ok(LIQUID_DECLARATIONS.includes('max(rect.zw * 0.5, vec2(1e-4))'), 'rounded_box guards zero-size rects');
    ok(LIQUID_FRAGMENT.includes('max(vec2(u_size_x, u_size_y), vec2(1.0))'), 'LIQUID_FRAGMENT guards zero u_size');
    ok(CARD_LIQUID_FRAGMENT.includes('max(vec2(u_size_x, u_size_y), vec2(1.0))'), 'CARD_LIQUID_FRAGMENT guards zero u_size');
    ok(AURA_FRAGMENT.includes('max(vec2(u_size_x, u_size_y), vec2(1.0))'), 'AURA_FRAGMENT guards zero u_size');
    ok(!/\bpow\s*\([^;]*,\s*2\.2\)/.test(LIQUID_FRAGMENT) || LIQUID_FRAGMENT.includes('max(dot('),
        'GLSL pow calls guard non-positive bases');
    for (const [label, src] of [
        ['LIQUID_FRAGMENT', LIQUID_FRAGMENT],
        ['CARD_LIQUID_FRAGMENT', CARD_LIQUID_FRAGMENT],
        ['AURA_FRAGMENT', AURA_FRAGMENT],
    ]) {
        const reversed = [];
        for (const m of src.matchAll(/\bsmoothstep\(\s*(-?\d+(?:\.\d+)?)(?:\s*\*\s*[a-zA-Z_]\w*)?\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*\*\s*[a-zA-Z_]\w*)?\s*,/g)) {
            if (Number(m[1]) >= Number(m[2]))
                reversed.push(m[0]);
        }
        eq(reversed, [], `${label} uses monotonic edge0 < edge1 in smoothstep`);
    }
    const dfIdx = LIQUID_FRAGMENT.indexOf('dFdx(d_base)');
    const reachBranchIdx = LIQUID_FRAGMENT.indexOf('if (d > reach_safe)');
    ok(dfIdx > 0 && reachBranchIdx > dfIdx &&
       LIQUID_FRAGMENT.includes('dFdy(d_base)') &&
       LIQUID_FRAGMENT.includes('vec2(dFdx(p.x), dFdy(p.y))') &&
       LIQUID_FRAGMENT.includes('length(grad)') &&
       LIQUID_FRAGMENT.includes('gl > 1e-5'),
    'LIQUID_FRAGMENT computes oriented dFdx/dFdy normals in uniform control flow with length guard');
    ok(!LIQUID_FRAGMENT.includes('liquid_sdf(p + e.xy)'),
        'LIQUID_FRAGMENT removes 4-tap finite-difference normal loop');
    ok(LIQUID_DECLARATIONS.includes('u_stream') &&
       LIQUID_DECLARATIONS.includes('u_stream_x') &&
       LIQUID_DECLARATIONS.includes('u_merge') &&
       LIQUID_DECLARATIONS.includes('top_guard') &&
       !LIQUID_DECLARATIONS.includes('u_motion * 58.0'),
    'LIQUID_DECLARATIONS adds waist-pinched u_stream/u_stream_x/u_merge and top_guard without wide open merge');
    ok(LIQUID_FRAGMENT.includes('gap_mask'),
        'LIQUID_FRAGMENT applies gap_mask to wave displacement');

    const root = GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
    const readSrc = rel => new TextDecoder().decode(GLib.file_get_contents(`${root}/${rel}`)[1]);
    const extSrc = readSrc('extensions/bordeaux-aura@hamza-gouda/extension.js');
    const chromeSrc = readSrc('extensions/bordeaux-aura@hamza-gouda/chrome.js');
    const notchSrc = readSrc('extensions/bordeaux-aura@hamza-gouda/liquidNotch.js');
    const prefsSrc = readSrc('extensions/bordeaux-aura@hamza-gouda/prefs.js');

    ok(!chromeSrc.includes('item._proxy.Brightness =') &&
       !chromeSrc.includes('globalScale.value =') &&
       !chromeSrc.includes('snapBrightnessPercent(') &&
       chromeSrc.includes('resolveSliderReadout') &&
       chromeSrc.includes("'scroll-event'") &&
       chromeSrc.includes("'key-press-event'") &&
       chromeSrc.includes('safeDisconnect(rec.slider, rec.scrollId)') &&
       chromeSrc.includes('safeDisconnect(rec.slider, rec.keyPressId)'),
        'chrome.js avoids competing brightness write-backs and manages scroll/key readout listeners');

    ok(extSrc.includes('_panelWatchIds') && extSrc.includes('_unwatchPanel()'),
        'extension.js tracks and cleans up panel watchers');
    ok(extSrc.includes('_scheduleSync()') &&
       extSrc.includes('_clearDockRetry()') &&
       extSrc.includes('boxDead') &&
       !extSrc.includes('if (DOCK_UUIDS.includes(ext?.uuid))\n                    this._sync()'),
        'extension.js resyncs dock hooks after any extension rebase or dock teardown without touching dead actors');
    ok(extSrc.includes('releaseAuraPipeline()') && notchSrc.includes('releaseLiquidPipelines()'),
        'Cogl pipelines are released on disable');
    ok(notchSrc.includes('_actorGone') && notchSrc.includes('_destroyed'),
        'NotchLiquidSurface separates actor destruction from destroy() cleanup');
    ok(!prefsSrc.includes("title: 'Motion & feel'") && prefsSrc.includes("title: 'Motion &amp; feel'"),
        'prefs.js escapes Pango ampersand in PreferencesGroup title');

    const motionSrc = readSrc('extensions/bordeaux-aura@hamza-gouda/motion.js');
    ok(motionSrc.includes('set_pivot_point?.(0, 0)') &&
       motionSrc.includes('computePreviewBufferFix') &&
       motionSrc.includes('_restoreOverviewPreviews') &&
       motionSrc.includes('Workspace.prototype._addWindowClone') &&
       motionSrc.includes('_origAddWindowClone') &&
       motionSrc.includes('_wrapAddWindowClone') &&
       motionSrc.includes('_watchOverviewPreview') &&
       motionSrc.includes("layout.connect_after('notify::bounding-box'") &&
       motionSrc.includes("metaWin.connect('size-changed'") &&
       motionSrc.includes('wc.natural_width = fix.boundingBox.width') &&
       motionSrc.includes('natural_width_set = false') &&
       motionSrc.includes('natural_height_set = false') &&
       motionSrc.includes('resolvePreviewSurfaceRect') &&
       motionSrc.includes('_measureSubsurfaceSize') &&
       motionSrc.includes('boxDrifted') &&
       !motionSrc.includes('wc.clip_to_allocation = true'),
        'motion.js wraps Workspace.prototype._addWindowClone, measures clone/subsurface bounds, handles bounding-box drift, and restores cleanly on disable');
    ok(motionSrc.includes('_hookStartupDesktop') &&
       motionSrc.includes('_unhookStartupDesktop') &&
       motionSrc.includes('shouldStartOnDesktop') &&
       !motionSrc.includes('Main.sessionMode.hasOverview = false'),
        'motion.js hooks desktop startup without clobbering Main.sessionMode.hasOverview');
    ok(motionSrc.includes('_hookOverviewAlignment') &&
       motionSrc.includes('_unhookOverviewAlignment') &&
       motionSrc.includes('computeSymmetricOverviewHorizontal') &&
       motionSrc.includes('vfunc_allocate'),
        'motion.js hooks ControlsManagerLayout.vfunc_allocate for symmetric Overview centering');
    ok(motionSrc.includes('liquidRevealTimings') &&
       motionSrc.includes('liquidRevealState') &&
       motionSrc.includes('_runLiquidReveal') &&
       motionSrc.includes('this.bin.__bxRevealCancel?.()'),
    'motion.js syncs liquid menu content reveal and cancels cleanly on close');
    ok(!motionSrc.includes("clone.connect('notify::allocation'") &&
       motionSrc.includes('shouldDeferOverviewRelayout') &&
       motionSrc.includes('_scheduleOverviewPreviewFix') &&
       motionSrc.includes('_flushDeferredOverviewFixes'),
        'motion.js coalesces preview rechecks off clone allocations and defers relayouts during Overview transitions');
    ok(!motionSrc.includes('get_maximized') &&
       !motionSrc.includes('MaximizeFlags') &&
       motionSrc.includes('maximized_horizontally') &&
       motionSrc.includes('maximized_vertically'),
        'motion.js avoids removed GNOME 49 Meta.Window.get_maximized and MaximizeFlags APIs');
    for (const uuid of ['bordeaux-aura@hamza-gouda', 'focus-keys@hamza-gouda']) {
        const extDir = `${root}/extensions/${uuid}`;
        const dir = GLib.Dir.open(extDir, 0);
        let name;
        while ((name = dir.read_name()) !== null) {
            if (!name.endsWith('.js'))
                continue;
            const src = readSrc(`extensions/${uuid}/${name}`);
            ok(!src.includes('get_maximized'), `${uuid}/${name} has zero get_maximized references`);
        }
        dir.close();
    }
    ok(notchSrc.includes('_syncSearchSlab') && notchSrc.includes('Main.overview?.searchEntry'),
        'liquidNotch.js attaches liquid slab to Main.overview.searchEntry');

    // --- Startup-on-desktop policy helper
    eq(shouldStartOnDesktop({justPerfectionStatus: 0, dockDisableOverview: false}), true,
        'just-perfection startup-status=0 lands on desktop');
    eq(shouldStartOnDesktop({justPerfectionStatus: 1, dockDisableOverview: true}), true,
        'dash-to-dock disable-overview-on-startup=true lands on desktop');
    eq(shouldStartOnDesktop({justPerfectionStatus: 0, dockDisableOverview: true}), true,
        'both desktop flags enabled lands on desktop');
    eq(shouldStartOnDesktop({justPerfectionStatus: 1, dockDisableOverview: false}), false,
        'overview startup preferences allow Overview at login');
    eq(shouldStartOnDesktop({}), false, 'missing startup preferences default to stock behavior');

    // --- Overview preview buffer_rect vs frame_rect geometry correction
    const maxFix = computePreviewBufferFix(
        {x: 0, y: 56, width: 1002, height: 1144},
        {x: 0, y: 56, width: 1920, height: 1144}
    );
    ok(maxFix !== null && maxFix.boundingBox.width === 1920 &&
       Math.abs(maxFix.scaleX - 1002 / 1920) < 1e-9 && maxFix.scaleY === 1 && maxFix.offsetRatioX === 0,
        'wide buffer desync expands boundingBox to buffer_rect and scales clone width cleanly');

    const offsetFix = computePreviewBufferFix(
        {x: 200, y: 56, width: 1002, height: 1144},
        {x: 0, y: 56, width: 1920, height: 1144}
    );
    ok(offsetFix !== null && Math.abs(offsetFix.offsetRatioX - 200 / 1002) < 1e-9 && offsetFix.offsetRatioY === 0,
        'offset buffer origin produces proportional X translation ratio');

    const tallFix = computePreviewBufferFix(
        {x: 0, y: 56, width: 1920, height: 600},
        {x: 0, y: 56, width: 1920, height: 1144}
    );
    ok(tallFix !== null && tallFix.boundingBox.height === 1144 &&
       tallFix.scaleX === 1 && Math.abs(tallFix.scaleY - 600 / 1144) < 1e-9,
        'tall buffer desync expands boundingBox height and scales clone height cleanly');

    // Simulate C clutter_actor_allocate_available_size + ShellWindowPreviewLayout::allocate
    for (const [label, frame, buffer] of [
        ['zero-offset', {x: 0, y: 56, width: 1002, height: 1144}, {x: 0, y: 56, width: 1920, height: 1144}],
        ['x-offset', {x: 200, y: 56, width: 1002, height: 1144}, {x: 0, y: 56, width: 1920, height: 1144}],
    ]) {
        const simFix = computePreviewBufferFix(frame, buffer);
        const availW = 1582;
        const availH = 939;
        const natW = simFix.boundingBox.width;
        const natH = simFix.boundingBox.height;
        const wcW = Math.min(availW, Math.max(0, natW));
        const wcH = Math.min(availH, Math.max(0, natH));
        const layoutScaleX = wcW / frame.width;
        const layoutScaleY = wcH / frame.height;
        const cloneOriginX = (buffer.x - frame.x) * layoutScaleX;
        const cloneAllocW = buffer.width * layoutScaleX;
        const cloneAllocH = buffer.height * layoutScaleY;
        const paintedW = cloneAllocW * simFix.scaleX;
        const paintedH = cloneAllocH * simFix.scaleY;
        const paintedLeft = cloneOriginX + simFix.offsetRatioX * wcW;
        ok(Math.abs(paintedW - availW) < 1e-6 &&
           Math.abs(paintedH - availH) < 1e-6 &&
           Math.abs((paintedW / paintedH) - (availW / availH)) < 1e-6 &&
           Math.abs(paintedLeft) < 1e-6,
            `${label} preview pipeline fills availW=${availW}x${availH} without aspect squish or X shift`);
    }

    eq(computePreviewBufferFix(
        {x: 100, y: 100, width: 980, height: 640},
        {x: 74, y: 74, width: 1032, height: 692}
    ), null, 'normal GTK CSD shadow buffer delta returns null');
    eq(computePreviewBufferFix(
        {x: 200, y: 200, width: 700, height: 600},
        {x: 136, y: 136, width: 828, height: 728},
        2
    ), null, '2x HiDPI CSD shadow buffer delta returns null');
    eq(computePreviewBufferFix(
        {x: 100, y: 100, width: 360, height: 480},
        {x: 36, y: 36, width: 488, height: 608}
    ), null, 'symmetric GTK4/libadwaita 64px CSD shadows on narrow windows return null');
    eq(computePreviewBufferFix(
        {x: 200, y: 150, width: 800, height: 550},
        {x: 125, y: 75, width: 950, height: 700}
    ), null, 'symmetric 75px GTK4/libadwaita CSD shadows stay within per-side shadow threshold');

    eq(computePreviewBufferFix(null, {x: 0, y: 0, width: 100, height: 100}), null, 'null rect returns null');
    eq(computePreviewBufferFix(
        {x: 0, y: 0, width: 0, height: 100},
        {x: 0, y: 0, width: 100, height: 100}
    ), null, 'zero width frame returns null');

    // --- Wayland Electron clone / wl_subsurface / maximized workarea surface resolution
    const subsurfaceEff = resolvePreviewSurfaceRect(
        {x: 0, y: 56, width: 1090, height: 1144},
        {
            cloneSize: {width: 1920, height: 1144},
            subsurfaceSize: {width: 1920, height: 1144},
        }
    );
    const subsurfaceFix = computePreviewBufferFix(
        {x: 0, y: 56, width: 1090, height: 1144},
        subsurfaceEff
    );
    ok(subsurfaceFix !== null &&
       subsurfaceFix.boundingBox.width === 1920 &&
       Math.abs(subsurfaceFix.scaleX - 1090 / 1920) < 1e-9,
        'Wayland Electron clone/subsurface overflow expands boundingBox to 1920 and scales down to frame width');

    const maxWorkareaEff = resolvePreviewSurfaceRect(
        {x: 0, y: 56, width: 1090, height: 1144},
        {
            maximizedH: true,
            maximizedV: true,
            workarea: {x: 0, y: 56, width: 1920, height: 1144},
        }
    );
    const maxWorkareaFix = computePreviewBufferFix(
        {x: 0, y: 56, width: 1090, height: 1144},
        maxWorkareaEff
    );
    ok(maxWorkareaFix !== null &&
       maxWorkareaFix.boundingBox.width === 1920 &&
       Math.abs(maxWorkareaFix.scaleX - 1090 / 1920) < 1e-9,
        'maximized horizontal Electron window falls back cleanly to workarea width when buffer_rect lags');

    const halfTiledEff = resolvePreviewSurfaceRect(
        {x: 0, y: 56, width: 960, height: 1144},
        {
            maximizedH: false,
            maximizedV: true,
            workarea: {x: 0, y: 56, width: 1920, height: 1144},
        }
    );
    eq(computePreviewBufferFix({x: 0, y: 56, width: 960, height: 1144}, halfTiledEff), null,
        'vertically tiled window with maximizedH=false keeps half-screen bounds');

    const terminalRoundedEff = resolvePreviewSurfaceRect(
        {x: 0, y: 56, width: 1912, height: 1136},
        {
            maximizedH: true,
            maximizedV: true,
            workarea: {x: 0, y: 56, width: 1920, height: 1144},
        }
    );
    eq(computePreviewBufferFix({x: 0, y: 56, width: 1912, height: 1136}, terminalRoundedEff), null,
        'maximized character-grid terminal rounding stays below buffer-fix threshold');

    // --- Symmetric Overview horizontal allocation helper
    eq(computeSymmetricOverviewHorizontal(101, 1920, 1920), {x1: 101, x2: 1819, width: 1718},
        'left dock inset is mirrored on the right edge');
    eq(computeSymmetricOverviewHorizontal(0, 1819, 1920), {x1: 101, x2: 1819, width: 1718},
        'right dock inset is mirrored on the left edge');
    eq(computeSymmetricOverviewHorizontal(0, 1920, 1920), null,
        'bottom or hidden dock needs no horizontal rebalance');
    eq(computeSymmetricOverviewHorizontal(101, 1819, 1920), null,
        'already symmetric box is left untouched');
    eq(computeSymmetricOverviewHorizontal(200, 600, 600), null,
        'narrow monitor skips mirroring when remaining width < minWidth');
    eq(computeSymmetricOverviewHorizontal(NaN, 1920, 1920), null, 'NaN input returns null');
    eq(computeSymmetricOverviewHorizontal(0, 100, 0), null, 'zero monitor width returns null');

    // --- Overview relayout deferral helper
    eq(shouldDeferOverviewRelayout({hasAllocation: false, animationInProgress: true, gestureInProgress: true}), false,
        'initial unallocated preview is not deferred before first map');
    eq(shouldDeferOverviewRelayout({hasAllocation: true, animationInProgress: true}), true,
        'relayout is deferred while Overview animationInProgress is true');
    eq(shouldDeferOverviewRelayout({hasAllocation: true, gestureInProgress: true}), true,
        'relayout is deferred during interactive Overview swipe gesture');
    eq(shouldDeferOverviewRelayout({hasAllocation: true, layoutFrozen: true}), true,
        'relayout is deferred while WorkspaceLayout is frozen');
    eq(shouldDeferOverviewRelayout({hasAllocation: true, animationInProgress: false, gestureInProgress: false, layoutFrozen: false}), false,
        'settled Overview allows deferred preview relayout');
}

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
