// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
import System from 'system';
import {ShowDesktop} from '../extensions/focus-keys@hamza-gouda/desktop.js';
let passed = 0;
function ok(value, message) {
    if (!value)
        throw new Error(message);
    passed++;
}
const a = {minimized: false, alive: true}, b = {minimized: false, alive: true};
const c = {minimized: false, alive: true};
const old = {minimized: true, alive: true}, dialog = {minimized: false, alive: true, skip: true};
const pending = new Map();
let focus = null;
let curWs = 0;
let wsWindows = () => [a, b, old, dialog];
const makeToggle = () => new ShowDesktop({
    focus: () => a, workspace: () => curWs, windows: () => wsWindows(),
    eligible: w => !w.skip, alive: w => w.alive,
    fade: (w, delay, done) => pending.set(w, {delay, done}),
    minimize: w => { w.minimized = true; },
    unminimize: w => { w.minimized = false; },
    reset: w => { w.opacity = 255; },
    cancel: w => pending.delete(w),
    activate: w => { focus = w; },
});
const toggle = makeToggle();
ok(toggle.toggle() === 'hidden' && pending.size === 2, 'only visible eligible windows fade');
ok(pending.get(a).delay === 0 && pending.get(b).delay === 12, 'small stagger');
const stale = pending.get(a).done;
ok(toggle.toggle() === 'restored' && pending.size === 0, 'repeat cancels an unfinished fade');
stale();
ok(!a.minimized && !b.minimized && old.minimized, 'cancelled completion cannot minimize later');
toggle.toggle();
for (const job of pending.values())
    job.done();
ok(a.minimized && b.minimized && old.minimized && !dialog.minimized, 'fade completion minimizes');
b.alive = false;
toggle.toggle();
ok(!a.minimized && old.minimized && focus === a, 'restore survives closed window and preserves old minimization');
pending.clear();
toggle.toggle();
toggle.destroy();
ok(pending.size === 0 && !a.minimized, 'disable cancels live windows and restores them');

// Workspace change clears stale hidden list and hides the new workspace cleanly.
b.alive = true;
a.minimized = false; b.minimized = false; c.minimized = false;
curWs = 0; wsWindows = () => [a, b]; pending.clear();
const wsToggle = makeToggle();
ok(wsToggle.toggle() === 'hidden', 'hide on workspace 0');
for (const job of pending.values()) job.done();
curWs = 1; wsWindows = () => [c]; pending.clear();
ok(wsToggle.toggle() === 'hidden' && a.minimized && pending.has(c), 'workspace switch hides new workspace without restoring old');
pending.clear();

// Manually unminimizing hidden windows clears stale state before next toggle.
wsToggle.destroy({restore: false});
a.minimized = false; b.minimized = false; c.minimized = false;
curWs = 0; wsWindows = () => [a]; pending.clear();
const manualToggle = makeToggle();
ok(manualToggle.toggle() === 'hidden', 'hide a');
for (const job of pending.values()) job.done();
a.minimized = false;
pending.clear();
ok(manualToggle.toggle() === 'hidden' && pending.has(a), 'manually unminimized window re-hides cleanly');

// Screen lock disable keeps windows minimized while cancelling fade & resetting opacity.
for (const job of pending.values()) job.done();
a.opacity = 128;
manualToggle.destroy({restore: false});
ok(a.minimized && a.opacity === 255, 'lock destroy keeps window minimized and resets opacity');

// Multi-monitor & skip_taskbar: eligible windows across monitors fade, while skip_taskbar stays visible.
const mon2 = {minimized: false, alive: true, monitor: 1};
const traySkip = {minimized: false, alive: true, skip: true, monitor: 1};
a.minimized = false; b.minimized = false;
curWs = 0; wsWindows = () => [a, mon2, traySkip]; pending.clear();
const multiMonToggle = makeToggle();
ok(multiMonToggle.toggle() === 'hidden' && pending.has(a) && pending.has(mon2) && !pending.has(traySkip),
    'multi-monitor windows hide together while skip_taskbar stays visible');
for (const job of pending.values()) job.done();
ok(a.minimized && mon2.minimized && !traySkip.minimized, 'all monitor windows minimized');
ok(multiMonToggle.toggle() === 'restored' && !a.minimized && !mon2.minimized, 'multi-monitor restore');
multiMonToggle.destroy({restore: false});

print(`${passed} passed, 0 failed`);
System.exit(0);
