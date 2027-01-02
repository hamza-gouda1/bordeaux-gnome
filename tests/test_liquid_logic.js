// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Pure unit tests for Atelier v3 liquid math, analytical springs, waves, pour seeds,
// buffer bounds, and Hippocrene yield logic.
// Run: gjs -m tests/test_liquid_logic.js

import System from 'system';
import {
    CARD_ACCENT_LUMINANCE_CAP,
    CARD_DARK_LUMINANCE_CAP,
    CARD_LIGHT_LUMINANCE_FLOOR,
    CARD_WAVE_COUNT,
    DARK_TEXT_LUMINANCE_CAP,
    DEFAULT_LIQUID_PALETTES,
    FramePacer,
    HALO_REACH,
    LIGHT_TEXT_LUMINANCE_FLOOR,
    MARGIN_CLOSED_X,
    MARGIN_CLOSED_Y,
    MARGIN_OPEN,
    SLAB_MARGIN,
    SpringRect,
    SpringValue,
    Waves,
    anyMonitorIntersects,
    clamp,
    closeMergeFactor,
    computeBufferBounds,
    computeCloseStageRect,
    computeIconAuraMetrics,
    computePourOriginX,
    computePourSeed,
    computeRetractRect,
    easeOutExpo,
    foldTime,
    liquidRevealState,
    liquidRevealTimings,
    needsFastPacing,
    normalizeNotchRect,
    parseLiquidPalette,
    pourStream,
    pourTimingsForProfile,
    resolveCenterMenuAnchor,
    resolvePourPanelStacking,
    selectMonitorForRect,
    shouldSkipDrop,
    shouldYieldCenterNotch,
    springPhaseParams,
    unionRects,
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

    const cw = new Waves(CARD_WAVE_COUNT);
    ok(cw.data.length === CARD_WAVE_COUNT * 4 && cw.data.length === 8, 'card Waves allocates 2 slots (8 floats)');
    cw.add(5, 6, 0.7);
    cw.add(15, 16, 0.8);
    cw.add(25, 26, 0.9);
    ok(cw.active && cw.data[0] === 25, 'card Waves wraps at slot 0 after 2 slots');
    cw.step(2.0);
    ok(!cw.active, 'card Waves expires cleanly');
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

    const wideRightNotch = {x: 1400, y: 8, width: 500, height: 40};
    const a11yIcon = {x: 1700, y: 12, width: 32, height: 32};
    const a11yMenu = {x: 1580, y: 56, width: 260, height: 320};
    const a11ySeed = computePourSeed(wideRightNotch, a11yMenu, {align: 'right', source: a11yIcon, dropSize: 54, dropGap: 8});
    approx(a11ySeed.x + a11ySeed.width * 0.5, a11yIcon.x + a11yIcon.width * 0.5, 1e-6,
        'explicit source actor centers pour seed below clicked panel indicator');
    ok(a11ySeed.x >= a11yMenu.x + 12 && a11ySeed.x + a11ySeed.width <= a11yMenu.x + a11yMenu.width - 12,
        'source-centered seed remains clamped inside menu bounds');
}

// --- monitor-edge buffer bounds clamping
{
    const mon = {x: 0, y: 0, width: 1920, height: 1080};
    const rightNotch = {x: 1760, y: 8, width: 144, height: 40};
    const qsBody = {x: 1470, y: 56, width: 434, height: 480};
    const b = computeBufferBounds(rightNotch, qsBody, 56, mon);
    eq([b.x + b.width, b.y, b.clampRight, b.clampTop, b.clampLeft],
        [1920, 0, 1, 1, 0], 'clamps right and top buffer edges cleanly to monitor');

    const panelBounds = {x: 0, y: 0, width: 1920, height: 56};
    const closed = computeBufferBounds(rightNotch, rightNotch, {x: MARGIN_CLOSED_X, y: MARGIN_CLOSED_Y}, panelBounds);
    eq([closed.y, closed.y + closed.height], [0, 56], 'closed notch buffer fits strictly inside 56px panel');
    ok(SLAB_MARGIN < 16, 'SLAB_MARGIN stays strictly under 16px dock margin');

    const u = unionRects({x: 100, y: 50, width: 400, height: 500}, {x: 120, y: 60, width: 390, height: 700});
    eq([u.x, u.y, u.width, u.height], [100, 50, 410, 710], 'unionRects encloses full spring height');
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
    approx(parsed.accent[0], 0x7A / 255, 1e-6, 'parseLiquidPalette fills Merlot-Day accent fallback');
    approx(parsed.accentHi[0], 0x8E / 255, 1e-6, 'parseLiquidPalette fills Merlot-Day accentHi fallback');

    approx(DEFAULT_LIQUID_PALETTES.Bordeaux.accent[0], 0x9E / 255, 1e-6, 'Bordeaux accent red channel');
    approx(DEFAULT_LIQUID_PALETTES['Oxblood-Noir'].accentHi[0], 0xBF / 255, 1e-6, 'Oxblood-Noir accentHi red channel');
    ok(CARD_DARK_LUMINANCE_CAP < 0.16 && CARD_ACCENT_LUMINANCE_CAP < 0.21 && CARD_LIGHT_LUMINANCE_FLOOR >= 0.70,
        'card luminance limits stay within WCAG AA safety bounds');
    approx(foldTime(950, 900), 850, 1e-6, 'foldTime reflects at limit');
    ok(MARGIN_OPEN <= 36, 'MARGIN_OPEN trimmed to reduce fragment overdraw');
    ok(HALO_REACH > 0 && HALO_REACH < 16,
        'halo fades out inside the 16 px screen margin so open slabs stay symmetric');
    for (const profile of ['crisp', 'liquid', 'silk', 'velvet', 'spring']) {
        const pt = pourTimingsForProfile(profile);
        ok(pt.dropSeconds > 0 && pt.dropSeconds < pt.snapSeconds && pt.snapSeconds < pt.pourSeconds,
            `${profile} profile orders 0 < dropSeconds (${pt.dropSeconds}) < snapSeconds (${pt.snapSeconds}) < pourSeconds (${pt.pourSeconds})`);
    }
    ok(pourTimingsForProfile('liquid').dropSeconds <= 0.06, 'liquid profile drops briskly');
    ok(pourTimingsForProfile('crisp').pourSeconds < pourTimingsForProfile('liquid').pourSeconds &&
       pourTimingsForProfile('liquid').pourSeconds < pourTimingsForProfile('silk').pourSeconds &&
       pourTimingsForProfile('silk').pourSeconds < pourTimingsForProfile('velvet').pourSeconds,
    'pour durations progress crisp < liquid < silk < velvet');

    const topAccentDoc = parseLiquidPalette({
        variant: 'Bordeaux',
        scheme: 'dark',
        accent: '#112233',
        accentHi: '#445566',
        liquid: {base: '#140F12', deep: '#5E1D31', vein: '#9E2A47', key: '#F2DEC2', rim: '#D2B88E'},
    });
    approx(topAccentDoc.accent[0], 0x11 / 255, 1e-6, 'parseLiquidPalette reads top-level doc.accent');
    approx(topAccentDoc.accentHi[2], 0x66 / 255, 1e-6, 'parseLiquidPalette reads top-level doc.accentHi');

    const keysAccentDoc = parseLiquidPalette({
        variant: 'Bordeaux',
        scheme: 'dark',
        keys: [{schema: 'org.gnome.shell.extensions.bordeaux-aura', key: 'accent', value: "'#7A1C34'"}],
        liquid: {base: '#140F12', deep: '#5E1D31', vein: '#9E2A47', key: '#F2DEC2', rim: '#D2B88E'},
    });
    approx(keysAccentDoc.accent[0], 0x7A / 255, 1e-6, 'parseLiquidPalette falls back to doc.keys accent');
}

// --- FramePacer & backward clock skew recovery
{
    const p = new FramePacer(60);
    approx(p.tick(1000000), 1 / 60, 1e-6, 'first FramePacer tick yields 1/60s');
    ok(p.tick(1005000) === 0, 'too-early FramePacer tick skips frame');
    approx(p.tick(1020000), 0.02, 1e-6, 'normal elapsed FramePacer tick advances dt');
    approx(p.tick(500000), 1 / 60, 1e-6, 'backward monotonic clock skew resets cleanly');
    ok(p.tick(NaN) === 0, 'non-finite timestamp returns 0');
}

// --- multi-monitor culling, negative coords, and HiDPI pour seed clamping
{
    const monitors = [
        {x: -1920, y: 0, width: 1920, height: 1080},
        {x: 0, y: 0, width: 2560, height: 1600},
    ];
    ok(anyMonitorIntersects({x: -400, y: 200, width: 300, height: 80}, monitors),
        'intersects secondary monitor at negative x');
    ok(!anyMonitorIntersects({x: 2600, y: 200, width: 300, height: 80}, monitors),
        'culls rect completely outside all monitors');
    ok(!anyMonitorIntersects({x: 0, y: 0, width: 0, height: 0}, monitors),
        'zero-sized actor rect does not intersect');
    const secMon = selectMonitorForRect({x: -1000, y: 10, width: 120, height: 40}, monitors);
    eq(secMon, monitors[0], 'selectMonitorForRect picks secondary monitor');

    const scaledSeed = computePourSeed(
        {x: 100, y: 16, width: 200, height: 80},
        {x: 80, y: 112, width: 600, height: 700},
        {align: 'left', dropSize: 108, dropGap: 24, scale: 2},
    );
    ok(scaledSeed.x >= 80 + 24 && scaledSeed.y === 120, 'scaled pour seed respects 2x pad and gap');
    const zeroSeed = computePourSeed({x: 0, y: 0, width: 0, height: 0}, null);
    eq([zeroSeed.width, zeroSeed.height], [54, 54], 'zero-sized notchRect returns safe fallback seed');
    eq([clamp(-5, 0, 1), clamp(5, 0, 1)], [0, 1], 'clamp bounds out-of-range inputs');
}

// --- notch preferred-size flash clamping
{
    const clamped = normalizeNotchRect(
        {x: 878, y: 8, width: 165, height: 53},
        {panelY: 0, panelHeight: 56, marginTop: 8, marginBottom: 8, scale: 1},
    );
    eq([clamped.y, clamped.height], [8, 40], 'clamps 53px preferred-size flash inside 56px panel margins');

    const scaled = normalizeNotchRect(
        {x: 1756, y: 0, width: 330, height: 106},
        {panelY: 0, panelHeight: 112, marginTop: 16, marginBottom: 16, scale: 2},
    );
    eq([scaled.y, scaled.height], [16, 80], 'clamps 2x scale notch flash to inner panel height');

    const fallback = normalizeNotchRect(
        {x: 800, y: 0, width: 200, height: 56},
        {panelY: 0, panelHeight: 56, marginTop: 0, marginBottom: 0, scale: 1},
    );
    eq([fallback.y, fallback.height], [8, 40], 'preserves full-height fallback inset when margins are zero');

    const sec = normalizeNotchRect(
        {x: 2000, y: 200, width: 165, height: 53},
        {panelY: 200, panelHeight: 56, marginTop: 8, marginBottom: 8, scale: 1},
    );
    eq([sec.y, sec.height], [208, 40], 'honours non-zero monitor panelY');
    const bottomClipped = normalizeNotchRect(
        {x: 800, y: 22, width: 160, height: 40},
        {panelY: 0, panelHeight: 56, marginTop: 8, marginBottom: 8, scale: 1},
    );
    eq([bottomClipped.y, bottomClipped.height], [8, 40], 'clamps bottom overflow without changing valid height');
    ok(normalizeNotchRect(null) === null &&
        normalizeNotchRect({x: 0, y: 0, width: 1, height: 40}) === null,
    'ignores null or degenerate notch rects');
}

// --- normalized 0->1 spring settling (submenus/OSDs)
{
    const unitSpring = new SpringValue(0, {posEps: 0.002, velEps: 0.02});
    unitSpring.aim(1);
    let overshoot = false;
    let settledStep = -1;
    for (let i = 1; i <= 180; i++) {
        unitSpring.step(1 / 60, 310, 0.72);
        if (unitSpring.pos > 1.005)
            overshoot = true;
        if (unitSpring.settled) {
            settledStep = i;
            break;
        }
    }
    ok(overshoot && settledStep > 15 && settledStep < 180,
        'normalized 0->1 spring reaches overshoot and settles cleanly');
}

// --- per-axis damping, clampSize velocity zeroing, drop skip & pacing rate refresh
{
    const a = new SpringRect();
    const b = new SpringRect();
    const dampArr = [0.73, 0.99, 0.73, 0.72];
    a.aim(100, 60, 420, 560);
    b.aim(100, 60, 420, 560);
    a.step(0.016, [440, 520, 460, 380], dampArr);
    a.step(0.016, [440, 520, 460, 380], dampArr);
    b.step(0.032, [440, 520, 460, 380], dampArr);
    for (let i = 0; i < 4; i++)
        approx(a.pos[i], b.pos[i], 1e-9, `SpringRect per-axis damping[${i}] step invariant`);

    const yCheck = new SpringRect();
    yCheck.aim(0, 8, 20, 20);
    yCheck.snap();
    yCheck.aim(0, 60, 400, 480);
    let maxY = 8;
    for (let i = 0; i < 120; i++) {
        yCheck.step(1 / 60, [440, 520, 460, 380], dampArr);
        if (yCheck.pos[1] > maxY)
            maxY = yCheck.pos[1];
    }
    ok(maxY <= 60.05, `0.99 y damping avoids overshoot into bottom direction (maxY=${maxY})`);

    const c = new SpringRect();
    c.aim(0, 0, 5, 4);
    c.snap();
    c.vel[2] = -180;
    c.vel[3] = 45;
    c.clampSize(8);
    eq([c.pos[2], c.pos[3], c.vel[2], c.vel[3]], [8, 8, 0, 45],
        'clampSize floors dimensions to 8px and zeros negative velocity only');

    ok(!shouldSkipDrop(20, 20, 54), 'resting 20x20 notch runs initial droplet phase');
    ok(shouldSkipDrop(120, 140, 54), 'reopening mid-close skips droplet phase');
    ok(shouldSkipDrop(60, 40, 54), 'wide partial body skips droplet phase');
    ok(!shouldSkipDrop(80, 90, 108), '2x HiDPI checks scaled drop size threshold');
    ok(!shouldSkipDrop(NaN, 100, 54) && !shouldSkipDrop(100, 100, 0),
        'shouldSkipDrop handles non-finite or zero dropSize safely');

    ok(!needsFastPacing({}), 'needsFastPacing false when calm');
    ok(needsFastPacing({isOpen: true}), 'needsFastPacing true when card open');
    ok(needsFastPacing({pouring: true}), 'needsFastPacing true while pouring');
    ok(needsFastPacing({bodySettled: false}), 'needsFastPacing true until body settles');
    ok(needsFastPacing({wavesActive: true}), 'needsFastPacing true while waves ripple');
    ok(needsFastPacing({highlightActive: true}), 'needsFastPacing true while highlight animates');

    const pacer = new FramePacer(30);
    pacer.tick(1000000);
    pacer.setRate(60);
    ok(pacer.tick(1017000) > 0,
        'FramePacer.setRate pulls due deadline forward when switching 30->60 fps');
}

// --- tuned pour profiles (overshoot bounds, close firmness, mid-close reopen continuity)
{
    const notch = {x: 1760, y: 8, width: 144, height: 40};
    const card = {x: 1470, y: 60, width: 434, height: 480};
    const restSize = 20;
    const restX = notch.x + (notch.width - restSize) * 0.5;
    const restY = notch.y + (notch.height - restSize) * 0.5;

    for (const profile of ['crisp', 'liquid', 'silk', 'velvet', 'spring']) {
        const tm = pourTimingsForProfile(profile);
        ok(tm.damping[1] >= 0.99, `${profile} top-edge y damping >= 0.99`);
        ok(tm.closeDamping >= 0.88, `${profile} close damping >= 0.88`);
        ok(tm.settleDamping[0] >= 0.92 && tm.settleDamping[1] >= 0.99,
            `${profile} settle damping firmer (${tm.settleDamping})`);
        const openPhase = springPhaseParams(tm, {isOpen: true, pouring: true});
        const closePhase = springPhaseParams(tm, {isOpen: false, pouring: true});
        const tuckedPhase = springPhaseParams(tm, {isOpen: false, pouring: true, tucked: true});
        const settlePhase = springPhaseParams(tm, {isOpen: false, pouring: false});
        eq(openPhase.stiffness, tm.stiffness, `${profile} open phase uses open stiffness`);
        eq(closePhase.damping, tm.closeDamping, `${profile} close phase uses close damping`);
        eq(tuckedPhase.damping, tm.settleDamping, `${profile} tucked close phase uses settle damping`);
        eq(settlePhase.damping, tm.settleDamping, `${profile} settle phase uses settle damping`);

        const body = new SpringRect();
        body.aim(restX, restY, restSize, restSize);
        body.snap();
        const seed = computePourSeed(notch, card, {align: 'right', dropSize: 54, dropGap: 12});
        let since = 0;
        let maxW = 0;
        let maxH = 0;
        let maxY = restY;
        let prevY = restY;
        let minDy = Infinity;
        for (let step = 1; step <= 120; step++) {
            const dt = 1 / 60;
            since += dt;
            if (since < tm.dropSeconds)
                body.aim(seed.x, seed.y, seed.width, seed.height);
            else
                body.aim(card.x, card.y, card.width, card.height);
            const {stiffness, damping} = springPhaseParams(tm, {
                isOpen: true,
                pouring: since < tm.pourSeconds,
            });
            const beforeY = body.pos[1];
            body.step(dt, stiffness, damping);
            if (since >= tm.dropSeconds && beforeY >= card.y - 0.05 && body.pos[1] < card.y) {
                body.pos[1] = card.y;
                if (body.vel[1] < 0)
                    body.vel[1] = 0;
            }
            body.clampSize(8);
            maxW = Math.max(maxW, body.pos[2]);
            maxH = Math.max(maxH, body.pos[3]);
            maxY = Math.max(maxY, body.pos[1]);
            minDy = Math.min(minDy, body.pos[1] - prevY);
            prevY = body.pos[1];
        }
        const wPct = 100 * (maxW - card.width) / (card.width - restSize);
        const hPct = 100 * (maxH - card.height) / (card.height - restSize);
        ok(wPct >= 2.0 && wPct <= 6.5, `${profile} width overshoot ${wPct.toFixed(2)}% in [2.0, 6.5]`);
        ok(hPct >= 2.0 && hPct <= 6.5, `${profile} height overshoot ${hPct.toFixed(2)}% in [2.0, 6.5]`);
        ok(maxY <= card.y + 0.5 && minDy >= -0.05,
            `${profile} top edge y settles monotonically without overshoot (maxY=${maxY.toFixed(2)}, minDy=${minDy.toFixed(3)})`);

        let closeSince = 0;
        let tucked = false;
        const closeTargetW = clamp(body.pos[2], restSize, Math.max(restSize, notch.width - 4));
        const closeHeights = [];
        for (let step = 1; step <= 120; step++) {
            const dt = 1 / 60;
            closeSince += dt;
            if (!tucked && body.pos[1] + body.pos[3] <= notch.y + notch.height + 2)
                tucked = true;
            if (tucked) {
                body.aim(restX, restY, restSize, restSize);
            } else {
                const st = computeCloseStageRect(notch, closeTargetW, {scale: 1});
                body.aim(st.x, st.y, st.width, st.height);
            }
            const {stiffness, damping} = springPhaseParams(tm, {
                isOpen: false,
                pouring: closeSince < tm.pourSeconds,
                tucked,
            });
            body.step(dt, stiffness, damping);
            body.clampSize(8);
            closeHeights.push(body.pos[3]);
        }
        const minCloseH = Math.min(...closeHeights);
        const minIdx = closeHeights.indexOf(minCloseH);
        const reboundH = Math.max(...closeHeights.slice(minIdx)) - minCloseH;
        ok(minCloseH >= 16.0, `${profile} close minH ${minCloseH.toFixed(2)} >= 16.0`);
        ok(reboundH <= 3.0, `${profile} close reboundH ${reboundH.toFixed(2)} <= 3.0`);

        body.aim(card.x, card.y, card.width, 680);
        body.snap();
        let tallSince = 0;
        let tallTucked = false;
        const tallCloseW = clamp(body.pos[2], restSize, Math.max(restSize, notch.width - 4));
        const tallHeights = [];
        for (let step = 1; step <= 120; step++) {
            const dt = 1 / 60;
            tallSince += dt;
            if (!tallTucked && body.pos[1] + body.pos[3] <= notch.y + notch.height + 2)
                tallTucked = true;
            if (tallTucked) {
                body.aim(restX, restY, restSize, restSize);
            } else {
                const st = computeCloseStageRect(notch, tallCloseW, {scale: 1});
                body.aim(st.x, st.y, st.width, st.height);
            }
            const {stiffness, damping} = springPhaseParams(tm, {
                isOpen: false,
                pouring: tallSince < tm.pourSeconds,
                tucked: tallTucked,
            });
            body.step(dt, stiffness, damping);
            body.clampSize(8);
            tallHeights.push(body.pos[3]);
        }
        const minTallH = Math.min(...tallHeights);
        const tallIdx = tallHeights.indexOf(minTallH);
        const tallRebound = Math.max(...tallHeights.slice(tallIdx)) - minTallH;
        ok(minTallH >= 16.0 && tallRebound <= 3.0,
            `${profile} tall-680px close bounds (minH=${minTallH.toFixed(2)}, reboundH=${tallRebound.toFixed(2)})`);
    }

    // Reopen mid-close at 110ms skips to snapSeconds and avoids droplet backward yank
    const tm = pourTimingsForProfile('liquid');
    const body = new SpringRect();
    body.aim(card.x, card.y, card.width, card.height);
    body.snap();
    const reopenCloseW = clamp(body.pos[2], restSize, Math.max(restSize, notch.width - 4));
    let reopenTucked = false;
    for (let step = 1; step <= 7; step++) {
        if (!reopenTucked && body.pos[1] + body.pos[3] <= notch.y + notch.height + 2)
            reopenTucked = true;
        if (reopenTucked) {
            body.aim(restX, restY, restSize, restSize);
        } else {
            const st = computeCloseStageRect(notch, reopenCloseW, {scale: 1});
            body.aim(st.x, st.y, st.width, st.height);
        }
        const {stiffness, damping} = springPhaseParams(tm, {isOpen: false, pouring: true, tucked: reopenTucked});
        body.step(1 / 60, stiffness, damping);
        body.clampSize(8);
    }
    const hAtReopen = body.pos[3];
    ok(shouldSkipDrop(body.pos[2], body.pos[3], 54), 'body at 110ms close skips droplet seed');
    let since = tm.snapSeconds;
    ok(pourStream(since, {dropSeconds: tm.dropSeconds, snapSeconds: tm.snapSeconds, opening: true}).snapped,
        'mid-close reopen jumping to snapSeconds starts with stream already snapped');
    let minReopenH = hAtReopen;
    for (let step = 1; step <= 30; step++) {
        const dt = 1 / 60;
        since += dt;
        body.aim(card.x, card.y, card.width, card.height);
        const {stiffness, damping} = springPhaseParams(tm, {
            isOpen: true,
            pouring: since < tm.pourSeconds,
        });
        body.step(dt, stiffness, damping);
        body.clampSize(8);
        minReopenH = Math.min(minReopenH, body.pos[3]);
    }
    const yankDelta = minReopenH - hAtReopen;
    ok(yankDelta >= -20.0 && minReopenH >= 55.0,
        `reopen mid-close avoids droplet yank (yank=${yankDelta.toFixed(1)}px minH=${minReopenH.toFixed(1)}px)`);
}

// --- easeOutExpo, pourStream, closeMergeFactor, computePourOriginX, computeCloseStageRect, liquidReveal*
{
    ok(easeOutExpo(0) === 0 && easeOutExpo(-1) === 0 && easeOutExpo(NaN) === 0,
        'easeOutExpo returns 0 at <= 0 and NaN');
    ok(easeOutExpo(1) === 1 && easeOutExpo(2) === 1, 'easeOutExpo returns 1 at >= 1');
    ok(easeOutExpo(0.5) > 0.9 && easeOutExpo(0.5) < 1, 'easeOutExpo rises briskly and stays bounded');
    let mono = true;
    for (let i = 0; i < 20; i++)
        mono &&= easeOutExpo(i / 20) <= easeOutExpo((i + 1) / 20);
    ok(mono, 'easeOutExpo is monotonically increasing');

    const d0 = pourStream(0.03, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true});
    const d1 = pourStream(0.08, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true});
    const d2 = pourStream(0.18, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true});
    const d3 = pourStream(0.28, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true});
    const d4 = pourStream(0.50, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true});
    ok(d0.stream > 0.45 && d0.stream < 1 && !d0.snapped, 'pourStream active during initial drop');
    approx(d1.stream, 1.0, 1e-6, 'pourStream continuous peak at dropSeconds');
    ok(d1.stream > d2.stream && d2.stream > 0 && !d2.snapped, 'pourStream thins monotonically after drop');
    ok(d3.stream === 0 && d3.snapped, 'pourStream snaps cleanly at snapSeconds');
    ok(d4.stream === 0 && d4.snapped, 'pourStream stays zero after snap');
    const cCalm = pourStream(0.16, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true, calm: true});
    const cFull = pourStream(0.16, {dropSeconds: 0.08, snapSeconds: 0.28, opening: true, calm: false});
    ok(cCalm.stream > 0 && cCalm.stream < cFull.stream, 'pourStream calm softens stream weight');
    ok(pourStream(0.1, {opening: false}).stream === 0 && !pourStream(0.1, {opening: false}).snapped,
        'pourStream inactive when closing');
    ok(pourStream(-0.1, {opening: true}).stream === 0 && pourStream(NaN, {opening: true}).stream === 0,
        'pourStream ignores negative and NaN elapsed time');

    ok(closeMergeFactor(48, 50, 200, 20, false) === 0, 'closeMergeFactor zero when not closing');
    ok(closeMergeFactor(48, 100, 200, 20, true) === 0, 'closeMergeFactor zero when far below notch');
    ok(closeMergeFactor(48, 50, 20, 20, true) === 0, 'closeMergeFactor zero at seed size');
    const cmMid = closeMergeFactor(48, 58, 120, 20, true, 1);
    const cmClose = closeMergeFactor(48, 49, 120, 20, true, 1);
    ok(cmMid > 0 && cmMid < 1 && cmClose > cmMid, 'closeMergeFactor ramps smoothly as body nears notch');
    const cm2x = closeMergeFactor(96, 116, 240, 40, true, 2);
    approx(cm2x, cmMid, 1e-6, 'closeMergeFactor scales identically at 2x HiDPI');
    ok(closeMergeFactor(NaN, 50, 120, 20, true) === 0, 'closeMergeFactor handles NaN safely');

    const leftNotch = {x: 16, y: 8, width: 96, height: 40};
    const leftBody = {x: 16, y: 60, width: 320, height: 340};
    approx(computePourOriginX(leftNotch, leftBody, {align: 'left'}), 66, 1e-6,
        'computePourOriginX centers on left notch inset overlap');

    const centerNotch = {x: 840, y: 8, width: 240, height: 40};
    const calBody = {x: 610, y: 60, width: 700, height: 520};
    approx(computePourOriginX(centerNotch, calBody, {align: 'center'}), 960, 1e-6,
        'computePourOriginX centers on center notch overlap');

    const rightNotch = {x: 1760, y: 8, width: 144, height: 40};
    const qsBody = {x: 1470, y: 60, width: 434, height: 480};
    approx(computePourOriginX(rightNotch, qsBody, {align: 'right'}), 1830, 1e-6,
        'computePourOriginX centers on right notch inset overlap');

    const wideRight = {x: 1400, y: 8, width: 500, height: 40};
    const indicator = {x: 1700, y: 12, width: 32, height: 32};
    const indMenu = {x: 1580, y: 60, width: 260, height: 320};
    approx(computePourOriginX(wideRight, indMenu, {align: 'right', source: indicator}), 1716, 1e-6,
        'computePourOriginX follows clicked indicator source');

    const joinedCenter = {x: 760, y: 8, width: 400, height: 40};
    const clockBtn = {x: 775, y: 8, width: 150, height: 40};
    approx(computePourOriginX(joinedCenter, calBody, {align: 'center', source: clockBtn}), 850, 1e-6,
        'computePourOriginX follows clock source inside Hippocrene-joined center notch');

    const disjointL = computePourOriginX({x: 16, y: 8, width: 80, height: 40}, {x: 180, y: 60, width: 240, height: 300}, {align: 'left'});
    ok(disjointL >= 30 && disjointL <= 82, 'computePourOriginX clamps disjoint left notch inside notch bounds');
    const disjointR = computePourOriginX({x: 1760, y: 8, width: 144, height: 40}, {x: 1200, y: 60, width: 240, height: 300}, {align: 'right'});
    ok(disjointR >= 1774 && disjointR <= 1890, 'computePourOriginX clamps disjoint right notch inside notch bounds');
    approx(computePourOriginX({x: 100, y: 16, width: 400, height: 80}, {x: 200, y: 120, width: 600, height: 500}, {scale: 2}), 354, 1e-6,
        'computePourOriginX respects 2x HiDPI insets');
    ok(computePourOriginX(null, null) === 0 && computePourOriginX({x: 10, y: 0, width: 0, height: 40}, null) === 0,
        'computePourOriginX handles null and zero-width notch safely');

    const stageCentered = computeCloseStageRect(joinedCenter, 434, {scale: 1});
    eq([stageCentered.x, stageCentered.y, stageCentered.width, stageCentered.height], [762, 10, 396, 36],
        'computeCloseStageRect clamps width to notch inner span');
    const stageSmall = computeCloseStageRect(joinedCenter, 120, {source: clockBtn, scale: 1});
    approx(stageSmall.x + stageSmall.width * 0.5, clockBtn.x + clockBtn.width * 0.5, 1e-6,
        'computeCloseStageRect anchors stage-1 close under clicked source');
    const stage2x = computeCloseStageRect({x: 1520, y: 16, width: 800, height: 80}, 1000, {scale: 2});
    eq([stage2x.width, stage2x.height, stage2x.y], [792, 72, 20],
        'computeCloseStageRect scales insets at 2x HiDPI');
    eq(computeCloseStageRect(null, 100), {x: 0, y: 0, width: 8, height: 8},
        'computeCloseStageRect handles null notch safely');

    const liqTm = pourTimingsForProfile('liquid');
    const revSpec = liquidRevealTimings(liqTm, {scale: 1});
    ok(revSpec.delayMs >= Math.round(liqTm.dropSeconds * 1000) &&
       revSpec.delayMs < Math.round(liqTm.snapSeconds * 1000) &&
       revSpec.durationMs >= 165 && revSpec.durationMs <= 235 && revSpec.slidePx === 3,
    `liquidRevealTimings syncs delay with stream snap (${JSON.stringify(revSpec)})`);
    const revNoPour = liquidRevealTimings(liqTm, {pourEnabled: false, scale: 1});
    ok(revNoPour.delayMs === 0 && revNoPour.durationMs === 145 && revNoPour.slidePx === 2,
        'liquidRevealTimings skips delay when pour disabled');
    const revSwitch = liquidRevealTimings(liqTm, {isSwitch: true, scale: 2});
    ok(revSwitch.durationMs === 145 && revSwitch.slidePx === 4 && revSwitch.delayMs < revSpec.delayMs,
        'liquidRevealTimings quickens menu switch reveals and scales slidePx');

    const rv0 = liquidRevealState(0, revSpec);
    const rvMid = liquidRevealState(revSpec.delayMs + revSpec.durationMs * 0.35, revSpec);
    const rvEnd = liquidRevealState(revSpec.delayMs + revSpec.durationMs, revSpec);
    ok(rv0.opacity === 0 && rv0.translationY === -revSpec.slidePx && !rv0.done,
        'liquidRevealState holds content hidden during initial delay');
    ok(rvMid.opacity > 100 && rvMid.opacity < 255 && rvMid.translationY < 0 && rvMid.translationY > -revSpec.slidePx && !rvMid.done,
        'liquidRevealState eases smoothly with ease-out-cubic');
    ok(rvEnd.opacity === 255 && rvEnd.translationY === 0 && rvEnd.done,
        'liquidRevealState settles cleanly at full opacity and zero offset');
    ok(liquidRevealState(NaN, revSpec).done && liquidRevealState(NaN, revSpec).opacity === 255,
        'liquidRevealState handles NaN elapsed time safely');
    const revInv = liquidRevealTimings({dropSeconds: 0.2, snapSeconds: 0.05, pourSeconds: 0.1}, {scale: 1});
    ok(revInv.delayMs === 200 && revInv.durationMs >= 165,
        `liquidRevealTimings clamps inverted custom timings (${JSON.stringify(revInv)})`);
    const revNeg = liquidRevealTimings({dropSeconds: -0.1, snapSeconds: 0.15, pourSeconds: 0.3}, {scale: 1});
    ok(revNeg.delayMs >= 0, 'liquidRevealTimings clamps negative dropSeconds');
    const revZeroPre = liquidRevealState(20, {delayMs: 50, durationMs: 0, slidePx: 3});
    const revZeroAt = liquidRevealState(50, {delayMs: 50, durationMs: 0, slidePx: 3});
    ok(revZeroPre.opacity === 0 && revZeroPre.translationY === -3 && !revZeroPre.done,
        'liquidRevealState stays hidden before delay when durationMs <= 0');
    ok(revZeroAt.opacity === 255 && revZeroAt.translationY === 0 && revZeroAt.done,
        'liquidRevealState completes immediately at delay when durationMs <= 0');
}

import Gio from 'gi://Gio';
import {LIQUID_DECLARATIONS, LIQUID_FRAGMENT} from '../extensions/bordeaux-aura@hamza-gouda/liquidShaders.js';

// --- computeRetractRect (source-centered retract inside joined notch)
{
    const joined = {x: 760, y: 8, width: 400, height: 40};
    const centered = computeRetractRect(joined, {scale: 1});
    eq([centered.x, centered.y, centered.width, centered.height], [950, 18, 20, 20],
        'computeRetractRect centers resting rect when source is omitted');

    const clockLeft = {x: 770, y: 8, width: 150, height: 40};
    const underClock = computeRetractRect(joined, {source: clockLeft, scale: 1});
    approx(underClock.x + underClock.width * 0.5, clockLeft.x + clockLeft.width * 0.5, 1e-6,
        'computeRetractRect anchors retract rect under left-half clock button');
    eq([underClock.y, underClock.width, underClock.height], [18, 20, 20],
        'computeRetractRect keeps vertical center and resting size');

    const farLeft = {x: 700, y: 8, width: 20, height: 40};
    const clampedLeft = computeRetractRect(joined, {source: farLeft, scale: 1});
    ok(clampedLeft.x >= joined.x + 4 && clampedLeft.x + clampedLeft.width <= joined.x + joined.width - 4,
        'computeRetractRect clamps far-left source inside notch padding');

    const farRight = {x: 1200, y: 8, width: 20, height: 40};
    const clampedRight = computeRetractRect(joined, {source: farRight, scale: 1});
    ok(clampedRight.x >= joined.x + 4 && clampedRight.x + clampedRight.width <= joined.x + joined.width - 4,
        'computeRetractRect clamps far-right source inside notch padding');

    const hidpi = computeRetractRect({x: 1520, y: 16, width: 800, height: 80}, {source: {x: 1540, y: 16, width: 300, height: 80}, scale: 2});
    eq([hidpi.width, hidpi.height, hidpi.y], [40, 40, 36],
        'computeRetractRect scales resting size and vertical center at 2x HiDPI');

    ok(LIQUID_DECLARATIONS.includes('u_body_only'), 'LIQUID_DECLARATIONS declares u_body_only');
    ok(LIQUID_FRAGMENT.includes('u_body_only'), 'LIQUID_FRAGMENT uses u_body_only');
    const [, bytes] = Gio.File.new_for_path('extensions/bordeaux-aura@hamza-gouda/liquidNotch.js').load_contents(null);
    const notchSrc = new TextDecoder().decode(bytes);
    ok(notchSrc.includes("'u_body_only'") && notchSrc.includes('setBodyOnly'),
        'liquidNotch.js registers u_body_only uniform and setBodyOnly helper');
    ok(!notchSrc.includes('anyMonitorIntersects'),
        'liquidNotch.js does not manually cull off-monitor slabs inside offscreen FBO builds');
}

// --- resolveCenterMenuAnchor (recenter Calendar popover when Hippocrene is joined)
{
    const clockBtn = {id: 'dateMenu'};
    const centerBox = {id: 'centerBox'};

    const joined = resolveCenterMenuAnchor({
        isDateMenu: true,
        hippocreneJoined: true,
        sourceActor: clockBtn,
        centerBox,
        origArrowAlignment: 0.25,
        origSourceAlignment: 0.75,
    });
    ok(joined.anchor === centerBox && joined.joined === true,
        'resolveCenterMenuAnchor switches anchor to centerBox when Hippocrene is joined');
    eq([joined.arrowAlignment, joined.sourceAlignment], [0.5, 0.5],
        'resolveCenterMenuAnchor centers both arrow and source alignments on centerBox');

    const unjoined = resolveCenterMenuAnchor({
        isDateMenu: true,
        hippocreneJoined: false,
        sourceActor: clockBtn,
        centerBox,
        origArrowAlignment: 0.25,
        origSourceAlignment: 0.75,
    });
    ok(unjoined.anchor === clockBtn && unjoined.joined === false,
        'resolveCenterMenuAnchor restores clock button when unjoined');
    eq([unjoined.arrowAlignment, unjoined.sourceAlignment], [0.25, 0.75],
        'resolveCenterMenuAnchor preserves original alignments when unjoined');

    const otherMenu = resolveCenterMenuAnchor({
        isDateMenu: false,
        hippocreneJoined: true,
        sourceActor: clockBtn,
        centerBox,
        origArrowAlignment: 0.8,
        origSourceAlignment: 0.2,
    });
    ok(otherMenu.anchor === clockBtn && otherMenu.joined === false,
        'resolveCenterMenuAnchor ignores non-dateMenu popovers');

    const missingCenter = resolveCenterMenuAnchor({
        isDateMenu: true,
        hippocreneJoined: true,
        sourceActor: clockBtn,
        centerBox: null,
    });
    ok(missingCenter.anchor === clockBtn && missingCenter.joined === false,
        'resolveCenterMenuAnchor falls back to sourceActor if centerBox is unavailable');

    const clamped = resolveCenterMenuAnchor({
        isDateMenu: true,
        hippocreneJoined: false,
        sourceActor: clockBtn,
        centerBox,
        origArrowAlignment: 2.0,
        origSourceAlignment: Number.NaN,
    });
    eq([clamped.arrowAlignment, clamped.sourceAlignment], [1, 0.5],
        'resolveCenterMenuAnchor clamps out-of-range and non-finite alignments');

    const [, bytes] = Gio.File.new_for_path('extensions/bordeaux-aura@hamza-gouda/liquidNotch.js').load_contents(null);
    const notchSrc = new TextDecoder().decode(bytes);
    for (const sym of ['resolveCenterMenuAnchor', '_syncDateMenuAnchor', '_restoreDateMenuAnchor', 'bordeaux-joined-center-menu', '_syncIndicatorSize', '_restoreIndicatorSize'])
        ok(notchSrc.includes(sym), `liquidNotch.js wires ${sym}`);
    ok(notchSrc.includes('_removeNotch(align, true)') && notchSrc.includes('if (!fromDestroy)'),
        'liquidNotch.js guards _removeNotch when called from anchor destroy');
    ok(!notchSrc.includes('        this._detachMenuHost(menu);\n            }'),
        'liquidNotch.js keeps _detachMenuHost inside the _enableSlabs if-block');
    ok(notchSrc.includes('for (const menu of [...this._menuHosts.keys()]) {\n            this._restoreDateMenuAnchor(menu);\n            this._detachMenuHost(menu);\n        }'),
        'liquidNotch.js keeps _detachMenuHost inside the _clearSlabs loop');
    const [, cssBytes] = Gio.File.new_for_path('extensions/bordeaux-aura@hamza-gouda/stylesheet.css').load_contents(null);
    const extCss = new TextDecoder().decode(cssBytes);
    ok(extCss.includes('.bordeaux-joined-center-menu') && extCss.includes('-boxpointer-gap: 4px'),
        'stylesheet.css sets -boxpointer-gap: 4px for joined center popover');
}

// --- computeIconAuraMetrics (centered, rim-safe aura sizing)
{
    const dock1x = computeIconAuraMetrics(48, 1, 'dock');
    ok(dock1x.diameter + 2 * dock1x.halo <= 60,
        `dock 1x aura total (${dock1x.diameter + 2 * dock1x.halo}px) stays <= 60px inside 78px slab`);
    eq([dock1x.diameter, dock1x.halo, dock1x.translationY, dock1x.fallbackDiameter, dock1x.fallbackSpread],
        [37, 11, 0, 25, 9],
        'dock 1x aura metrics are centered with zero downward drift');

    const dock2x = computeIconAuraMetrics(48, 2, 'dock');
    ok(dock2x.diameter + 2 * dock2x.halo <= 120,
        `dock 2x aura total (${dock2x.diameter + 2 * dock2x.halo}px) stays <= 120px at HiDPI`);
    eq(dock2x.translationY, 0, 'dock 2x aura keeps zero vertical drift');

    const swApp = computeIconAuraMetrics(64, 1, 'switcher-app');
    const swWin = computeIconAuraMetrics(64, 1, 'switcher-window');
    eq([swApp.diameter, swApp.halo, swApp.translationY], [51, 14, 0],
        'switcher-app aura metrics keep compact rim-safe halo');
    eq([swWin.diameter, swWin.halo, swWin.translationY], [51, 14, 0],
        'switcher-window aura metrics match switcher-app sizing');

    const grid = computeIconAuraMetrics(96, 1, 'grid');
    eq([grid.diameter, grid.halo, grid.translationY], [82, 33, 0],
        'grid aura metrics preserve app-grid halo sizing with zero drift');
}

// --- resolvePourPanelStacking (raise panelBox above dock during pours, restore cleanly)
{
    const winGrp = {id: 'window_group'};
    const overview = {id: 'overviewGroup'};
    const shield = {id: 'screenShieldGroup'};
    const panelBox = {id: 'panelBox'};
    const dock = {id: 'dashtodockContainer'};
    const dock2 = {id: 'dashtodockContainer2'};
    const topWin = {id: 'top_window_group'};
    const modal = {id: 'modalDialogGroup'};
    const kbd = {id: 'keyboardBox'};
    const shot = {id: 'screenshotUIGroup'};
    const menuA = {id: 'menuA'};
    const menuB = {id: 'menuB'};

    // Standard GNOME Shell 46 stack: raise panelBox below topWindowGroup and save neighbors.
    const stdChildren = [winGrp, overview, shield, panelBox, dock, topWin, modal, kbd, shot, menuA];
    const raisePlan = resolvePourPanelStacking({
        children: stdChildren,
        panelBox,
        topWindowGroup: topWin,
        modalDialogGroup: modal,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        openMenuActors: [menuA],
        wantRaised: true,
        isRaised: false,
    });
    ok(raisePlan.action === 'below' && raisePlan.sibling === topWin && raisePlan.ceiling === topWin,
        'raises panelBox immediately below top_window_group when open menu sits above it');
    ok(raisePlan.saveAboveSibling === dock && raisePlan.saveBelowSibling === shield,
        'saves immediate pre-pour above and below siblings on initial raise');

    // Already immediately below ceiling -> noop.
    const alreadyRaised = resolvePourPanelStacking({
        children: [winGrp, overview, shield, dock, panelBox, topWin, modal, kbd, shot, menuA],
        panelBox,
        topWindowGroup: topWin,
        modalDialogGroup: modal,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        openMenuActors: [menuA],
        wantRaised: true,
        isRaised: true,
    });
    ok(alreadyRaised.action === 'noop' && alreadyRaised.ceiling === topWin,
        'no-ops when panelBox is already directly below ceiling');

    // Mid-pour chrome recreation (new dock inserted above panelBox) re-raises without overwriting saved siblings.
    const reRaise = resolvePourPanelStacking({
        children: [winGrp, overview, shield, panelBox, dock2, topWin, modal, kbd, shot, menuA],
        panelBox,
        topWindowGroup: topWin,
        modalDialogGroup: modal,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        openMenuActors: [menuA],
        wantRaised: true,
        isRaised: true,
        savedAboveSibling: dock,
        savedBelowSibling: shield,
    });
    ok(reRaise.action === 'below' && reRaise.sibling === topWin &&
        reRaise.saveAboveSibling === null && reRaise.saveBelowSibling === null,
    're-raises above recreated dock chrome without clobbering saved siblings');

    // Open poured menu actor below topWindowGroup becomes the ceiling (lowest among multiple open menus).
    const menuBelowTop = resolvePourPanelStacking({
        children: [winGrp, overview, shield, panelBox, dock, menuB, menuA, topWin, modal, kbd, shot],
        panelBox,
        topWindowGroup: topWin,
        modalDialogGroup: modal,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        openMenuActors: [menuA, menuB],
        wantRaised: true,
        isRaised: false,
    });
    ok(menuBelowTop.action === 'below' && menuBelowTop.sibling === menuB && menuBelowTop.ceiling === menuB,
        'uses lowest open poured menu actor when any sits below top_window_group');

    // Respects modalDialogGroup / screenshotUIGroup / keyboardBox even if lower than topWindowGroup or topWindowGroup missing.
    const modalLower = resolvePourPanelStacking({
        children: [winGrp, overview, shield, panelBox, dock, modal, kbd, shot, topWin, menuA],
        panelBox,
        topWindowGroup: topWin,
        modalDialogGroup: modal,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        openMenuActors: [menuA],
        wantRaised: true,
        isRaised: false,
    });
    ok(modalLower.action === 'below' && modalLower.sibling === modal,
        'stays strictly below modalDialogGroup if lower than top_window_group');

    const noTopWin = resolvePourPanelStacking({
        children: [winGrp, overview, shield, panelBox, dock, shot, kbd],
        panelBox,
        topWindowGroup: null,
        modalDialogGroup: null,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        openMenuActors: [],
        wantRaised: true,
        isRaised: false,
    });
    ok(noTopWin.action === 'below' && noTopWin.sibling === shot,
        'stays strictly below screenshotUIGroup/keyboardBox when top_window_group is absent');

    // Restore back below savedAboveSibling.
    const restoreNormal = resolvePourPanelStacking({
        children: [winGrp, overview, shield, dock, panelBox, topWin, modal, kbd, shot],
        panelBox,
        topWindowGroup: topWin,
        modalDialogGroup: modal,
        screenshotUIGroup: shot,
        keyboardBox: kbd,
        screenShieldGroup: shield,
        wantRaised: false,
        isRaised: true,
        savedAboveSibling: dock,
        savedBelowSibling: shield,
    });
    ok(restoreNormal.action === 'below' && restoreNormal.sibling === dock,
        'restores panelBox immediately below savedAboveSibling');

    // Saved above sibling disposed -> falls back above savedBelowSibling (or screenShieldGroup).
    const restoreFallbackBelow = resolvePourPanelStacking({
        children: [winGrp, overview, shield, dock2, panelBox, topWin],
        panelBox,
        topWindowGroup: topWin,
        screenShieldGroup: shield,
        wantRaised: false,
        isRaised: true,
        savedAboveSibling: dock,
        savedBelowSibling: null,
    });
    ok(restoreFallbackBelow.action === 'above' && restoreFallbackBelow.sibling === shield,
        'falls back immediately above screenShieldGroup when savedAboveSibling is missing');

    // Both saved siblings missing -> still restores above screenShieldGroup.
    const restoreBothMissing = resolvePourPanelStacking({
        children: [winGrp, overview, shield, dock2, panelBox, topWin],
        panelBox,
        topWindowGroup: topWin,
        screenShieldGroup: shield,
        wantRaised: false,
        isRaised: true,
        savedAboveSibling: {id: 'gone1'},
        savedBelowSibling: {id: 'gone2'},
    });
    ok(restoreBothMissing.action === 'above' && restoreBothMissing.sibling === shield,
        'falls back above screenShieldGroup when both saved siblings are disposed');

    // Saved above sibling moved above top_window_group -> ignored, falls back safely below limit.
    const restoreMovedAbove = resolvePourPanelStacking({
        children: [winGrp, overview, shield, dock2, panelBox, topWin, dock],
        panelBox,
        topWindowGroup: topWin,
        screenShieldGroup: shield,
        wantRaised: false,
        isRaised: true,
        savedAboveSibling: dock,
        savedBelowSibling: null,
    });
    ok(restoreMovedAbove.action === 'above' && restoreMovedAbove.sibling === shield,
        'ignores savedAboveSibling that moved above top_window_group');

    // Already in restored position -> noop.
    const restoreNoop = resolvePourPanelStacking({
        children: [winGrp, overview, shield, panelBox, dock, topWin],
        panelBox,
        topWindowGroup: topWin,
        screenShieldGroup: shield,
        wantRaised: false,
        isRaised: true,
        savedAboveSibling: dock,
        savedBelowSibling: shield,
    });
    ok(restoreNoop.action === 'noop', 'restore no-ops when panelBox is already back below savedAboveSibling');

    // Degenerate inputs.
    ok(resolvePourPanelStacking({children: [], panelBox}).action === 'noop',
        'handles empty uiGroup children safely');
    ok(resolvePourPanelStacking({children: stdChildren, panelBox: null, wantRaised: true}).action === 'noop',
        'handles missing panelBox safely');
    ok(resolvePourPanelStacking({children: stdChildren, panelBox, wantRaised: false, isRaised: false}).action === 'noop',
        'no-ops when neither wanted nor raised');

    const [, bytes] = Gio.File.new_for_path('extensions/bordeaux-aura@hamza-gouda/liquidNotch.js').load_contents(null);
    const notchSrc = new TextDecoder().decode(bytes);
    for (const sym of [
        'resolvePourPanelStacking', '_syncPanelStacking', '_restorePanelStacking', '_hasActivePour', 'hasPourBody',
        'Int32Array', 'Float32Array', 'setStageFrame', 'pourStream', 'closeMergeFactor',
        'computeCloseStageRect', 'computePourOriginX', 'setRipplesEnabled', '_tucked',
    ])
        ok(notchSrc.includes(sym), `liquidNotch.js wires ${sym}`);
    ok(notchSrc.includes('rec.activeMenu?.isOpen || rec.surface.hasPourBody'),
        '_hasActivePour() excludes closed-notch ripples so unrelated ripples never raise panelBox');
    ok(notchSrc.includes('this._restorePanelRedirect();\n        this._restorePanelStacking();'),
        'liquidNotch.js restores panel stacking in _clearNotches()');
    ok(notchSrc.includes('if (!notified && ((wasActivePour && !this.isActivePour) || (wasPourBody && !this.hasPourBody)))'),
        'NotchLiquidSurface._advance notifies when pour body or wave settles under ambient mode');
    ok(notchSrc.includes('if ((wasActive && !this.isActivePour) || (wasPour && !this.hasPourBody))'),
        'NotchLiquidSurface._wake notifies when unmapped or animations disabled mid-pour');
}

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
