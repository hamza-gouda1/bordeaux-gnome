// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Pure-logic and lifecycle tests for the Focus Keys extension.
// Run: gjs -m tests/test_focus_keys.js

import GLib from 'gi://GLib';
import System from 'system';
import * as B from '../extensions/focus-keys@hamza-gouda/bindings.js';
import {FocusKeys} from '../extensions/focus-keys@hamza-gouda/focus.js';
import {DesktopBinding, desktopBindingSubtitle} from '../extensions/focus-keys@hamza-gouda/desktopBinding.js';

let failed = 0, passed = 0;
function ok(cond, msg) {
    if (cond) {
        passed++;
    } else {
        failed++;
        print(`FAIL ${msg}`);
    }
}
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);

// --- entries
eq(B.parseEntry('<Control>F9=spotify.desktop'), {accel: '<Control>F9', appId: 'spotify.desktop'}, 'parse');
eq(B.parseEntry(' XF86Launch1 = io.github.hamzagouda.TufControl.desktop '),
    {accel: 'XF86Launch1', appId: 'io.github.hamzagouda.TufControl.desktop'}, 'parse trims');
eq(B.parseEntry('<Shift><Super>XF86TouchpadOff=org.gnome.Calculator'),
    {accel: '<Shift><Super>XF86TouchpadOff', appId: 'org.gnome.Calculator.desktop'}, '.desktop added');
eq(['', '=x.desktop', 'F9=', 'F9', 'F9=a b.desktop', null, 7].map(B.parseEntry),
    [null, null, null, null, null, null, null], 'malformed rejected');
eq(B.formatEntry('<Control>F9', 'spotify.desktop'), '<Control>F9=spotify.desktop', 'format');

// --- accelerator comparison
ok(B.normAccel('XF86Launch1') === B.normAccel('Launch1'), 'XF86 prefix ignored');
ok(B.normAccel('<Super><Shift>F23') === B.normAccel('<shift><super>f23'), 'modifier order and case ignored');
ok(B.normAccel('<Ctrl>F9') === B.normAccel('<Control>F9') && B.normAccel('<Primary>F9') === B.normAccel('<Control>F9'),
    'modifier aliases');
ok(B.normAccel('<Control>F9') !== B.normAccel('F9'), 'modifiers matter');

const p = B.parseBindings(['<Control>F9=spotify.desktop', 'junk', '<Ctrl>F9=other.desktop', 'XF86Launch1=a.desktop']);
eq(p.entries.map(e => e.appId), ['spotify.desktop', 'a.desktop'], 'first entry for a key wins');
eq([p.invalid, p.duplicates], [['junk'], ['<Ctrl>F9=other.desktop']], 'invalid and duplicate reported');

eq(B.setEntry(['A=a.desktop', '<Control>F9=x.desktop'], '<Ctrl>F9', 'spotify.desktop'),
    ['A=a.desktop', '<Ctrl>F9=spotify.desktop'], 'setEntry replaces in place');
eq(B.setEntry(['A=a.desktop'], 'F10', 'b.desktop'), ['A=a.desktop', 'F10=b.desktop'], 'setEntry appends');
eq(B.setEntry(['F9=a.desktop', 'F10=b.desktop'], 'F11', 'a.desktop', 'F9'), ['F11=a.desktop', 'F10=b.desktop'],
    'setEntry re-keys an entry');
eq(B.removeEntry(['F9=a.desktop', 'junk', 'XF86Launch1=b.desktop'], 'Launch1'), ['F9=a.desktop', 'junk'],
    'removeEntry');

// --- window choice
const win = (id, t, seq) => ({id, t, seq});
const opts = {userTime: w => w.t, seq: w => w.seq};
const w1 = win('w1', 100, 1), w2 = win('w2', 300, 2), w3 = win('w3', 200, 3);
eq(B.chooseWindow([], null, opts), {action: 'launch'}, 'no window: launch');
eq(B.chooseWindow([w1, w2, w3], null, opts).window.id, 'w2', 'most recently used first');
eq(B.chooseWindow([w1, w2, w3], {id: 'other'}, opts).window.id, 'w2', 'another app focused: MRU');
eq(B.chooseWindow([w1], w1, opts), {action: 'focused'}, 'single focused window stays');
eq(B.chooseWindow([w3, w1, w2], w1, opts).window.id, 'w2', 'cycle: next by stable order');
eq(B.chooseWindow([w1, w2, w3], w3, opts).window.id, 'w1', 'cycle wraps');
eq(B.chooseWindow([w1, w2], w1, {...opts, cycle: false}), {action: 'focused'}, 'cycle off');
eq(B.chooseWindow([win('a', 5, 1), win('b', 5, 2)], null, opts).window.id, 'b', 'user time tie: newer window');

// --- lifecycle with fakes
class Signals {
    constructor() {
        this._h = new Map();
        this._n = 1;
    }

    connect(name, cb) {
        this._h.set(this._n, [name, cb]);
        return this._n++;
    }

    disconnect(id) {
        if (!this._h.delete(id))
            throw new Error(`bad disconnect ${id}`);
    }

    emit(name, ...args) {
        for (const [n, cb] of [...this._h.values()]) {
            if (n === name)
                cb(this, ...args);
        }
    }

    get size() {
        return this._h.size;
    }
}

class FakeSettings extends Signals {
    constructor(bindings) {
        super();
        this.v = {bindings, 'cycle-windows': true, 'show-desktop-shortcut': [],
            'show-desktop-grab-status': []};
    }

    get_strv(k) {
        return [...this.v[k]];
    }

    set_strv(k, v) {
        this.set(k, v);
    }

    get_boolean(k) {
        return this.v[k];
    }

    set(k, v) {
        this.v[k] = v;
        this.emit(`changed::${k}`);
    }
}

class FakeDisplay extends Signals {
    constructor() {
        super();
        this.grabs = new Map();
        this.next = 100;
        this.focus_window = null;
        this.taken = new Set(['<Super>x']); // owned by somebody else
    }

    grab_accelerator(accel) {
        if (this.taken.has(accel) || accel.includes('Bogus') || [...this.grabs.values()].includes(accel))
            return 0;
        const a = this.next++;
        this.grabs.set(a, accel);
        return a;
    }

    ungrab_accelerator(a) {
        return this.grabs.delete(a);
    }

    press(accel, time = 42) {
        const action = [...this.grabs].find(([, v]) => v === accel)?.[0];
        if (action !== undefined)
            this.emit('accelerator-activated', action, null, time);
    }
}

const mkWin = (id, t, seq, extra = {}) => ({
    id, t, seq, minimized: false, type: 'normal', ...extra,
    get_user_time() {
        return this.t;
    },
    get_stable_sequence() {
        return this.seq;
    },
    unminimize() {
        this.minimized = false;
    },
});

class FakeApp {
    constructor(id, windows = [], state = 'stopped') {
        this.id = id;
        this.windows = windows;
        this.state = windows.length ? 'running' : state;
    }

    get_windows() {
        return this.windows;
    }

    get_state() {
        return this.state;
    }
}

const settings = new FakeSettings(['<Control>F9=spotify.desktop', 'XF86Launch1=tuf.desktop',
    '<Super>x=taken.desktop', 'Bogus=x.desktop', 'nonsense', '<Shift><Super>XF86TouchpadOff=missing.desktop']);
const display = new FakeDisplay();
const allowed = new Map();
const calls = [];
const logs = [];
const spotWins = [mkWin('s1', 10, 1), mkWin('s2', 50, 2, {minimized: true}), mkWin('tip', 99, 3, {type: 'tooltip'})];
const apps = {
    'spotify.desktop': new FakeApp('spotify', spotWins),
    'tuf.desktop': new FakeApp('tuf'),
};
const core = new FocusKeys({
    settings, display, grabFlags: 0, modes: 3, noModes: 0, startingState: 'starting',
    bindingName: a => `external-grab-${a}`,
    allowKeybinding: (n, m) => allowed.set(n, m),
    lookupApp: id => apps[id] ?? null,
    switchable: w => w.type === 'normal',
    activateWindow: (w, t) => calls.push(['activate', w.id, t]),
    launch: (app, t) => calls.push(['launch', app.id, t]),
    missing: id => calls.push(['missing', id]),
    onFocused: () => calls.push(['focused']),
    log: m => logs.push(m),
});
core.enable();
core.enable(); // idempotent
eq(core.grabbed.map(e => e.accel), ['<Control>F9', 'XF86Launch1', '<Shift><Super>XF86TouchpadOff'],
    'valid, free keys grabbed');
eq([...allowed.values()], [3, 3, 3], 'grabbed keys allowed in normal + overview');
ok(logs.some(l => l.includes('<Super>x')) && logs.some(l => l.includes('nonsense')) &&
    logs.some(l => l.includes('Bogus')), 'taken, bogus and malformed entries logged');
eq([settings.size, display.size], [1, 1], 'one handler each');

display.press('<Control>F9', 777);
eq(calls.pop(), ['activate', 's2', 777], 'press raises MRU window with the key timestamp');
ok(!spotWins[1].minimized, 'minimized window unminimized first');
display.focus_window = spotWins[1];
display.press('<Control>F9');
eq(calls.pop(), ['activate', 's1', 42], 'second press cycles to the next window');
settings.v['cycle-windows'] = false;
display.press('<Control>F9');
eq(calls.pop(), ['focused'], 'cycle off: focused app notifies onFocused');
eq(calls.length, 0, 'cycle off: no activate call');
settings.v['cycle-windows'] = true;

display.press('XF86Launch1', 5);
eq(calls.pop(), ['launch', 'tuf', 5], 'no window: launch');
apps['tuf.desktop'].state = 'starting';
display.press('XF86Launch1');
eq(calls.length, 0, 'no second launch while starting');
display.press('<Shift><Super>XF86TouchpadOff');
eq(calls.pop(), ['missing', 'missing.desktop'], 'missing app reported');
eq(core.activate('spotify.desktop'), 'activate', 'activate() callable directly (QA hook)');
calls.length = 0;

const before = logs.length;
settings.set('bindings', ['F10=spotify.desktop', 'nonsense']);
eq(core.grabbed.map(e => e.accel), ['F10'], 'reload on change');
eq(display.grabs.size, 1, 'old grabs released on reload');
ok(logs.length === before, 'already-reported entries are not logged again');
eq([...allowed].filter(([, m]) => m === 3).length, 1, 'released keys no longer allowed');

core.disable();
eq([display.grabs.size, display.size, settings.size], [0, 0, 0], 'disable: zero grabs, zero handlers');
ok([...allowed.values()].every(m => m === 0), 'disable: every binding name set to no modes');
display.emit('accelerator-activated', 100, null, 1);
settings.set('bindings', ['F11=spotify.desktop']);
eq([calls.length, display.grabs.size], [0, 0], 'nothing reacts after disable');
core.enable();
eq(core.grabbed.map(e => e.accel), ['F11'], 're-enable grabs again');
core.destroy();
eq([display.grabs.size, display.size, settings.size], [0, 0, 0], 'destroy cleans up');

// --- Show desktop grab failure and cross-process preferences status
const desktopSettings = new FakeSettings([]);
const desktopLogs = [];
let desktopGrabs = 0, desktopRemoves = 0, desktopResult = 0;
const desktopBinding = new DesktopBinding({
    settings: desktopSettings,
    add: () => { desktopGrabs++; return desktopResult; },
    remove: () => desktopRemoves++, none: 0,
    log: message => desktopLogs.push(message),
});
const desktopSubtitle = () => desktopBindingSubtitle(
    desktopSettings.get_strv('show-desktop-shortcut'),
    desktopSettings.get_strv('show-desktop-grab-status'));
desktopBinding.enable();
eq(desktopGrabs, 0, 'unset desktop shortcut makes no grab');
ok(desktopSubtitle().includes('Off until'), 'unset desktop shortcut is described as off');
desktopSettings.set('show-desktop-shortcut', ['<Super>x']);
eq(desktopSettings.get_strv('show-desktop-grab-status'), ['failed', '<Super>x'],
    'NONE grab is reported with the exact tested accelerator');
ok(desktopLogs[0].includes('already taken'), 'NONE grab emits an actionable warning');
ok(desktopSubtitle().includes('Shortcut unavailable'), 'preferences displays a failed grab');
desktopSettings.set('show-desktop-shortcut', ['<Super>x']);
eq(desktopLogs.length, 1, 'same desktop grab failure warns once');
desktopResult = 123;
desktopSettings.set('show-desktop-shortcut', ['<Super>y']);
ok(desktopSubtitle().includes('Shortcut is active'), 'successful rebind clears failure warning');
eq(desktopRemoves, 2, 'failed named bindings are cleaned up before retry');
desktopSettings.set('show-desktop-shortcut', ['<Super>z']);
eq(desktopRemoves, 3, 'successful grab is released before rebind');
ok(!desktopBindingSubtitle(['<Super>new'], ['failed', '<Super>old']).includes('unavailable'),
    'preferences ignores stale status for a different shortcut');
desktopBinding.destroy();
eq([desktopSettings.size, desktopRemoves], [0, 4], 'desktop disable releases grab and listener');
ok(desktopSubtitle().includes('disabled'), 'preferences shows the disabled extension state');
const previousGrabs = desktopGrabs;
desktopSettings.set('show-desktop-shortcut', ['<Super>new']);
eq(desktopGrabs, previousGrabs, 'desktop binding no longer reacts after disable');

const warningCache = new DesktopBinding({settings: desktopSettings,
    add: () => 0, remove: () => {}, none: 0, log: () => {}});
warningCache.enable();
for (let i = 0; i < 1000; i++)
    desktopSettings.set('show-desktop-shortcut', [`<Super>F${i}`]);
ok(warningCache._warned.size <= 64, 'desktop grab diagnostics stay bounded after repeated edits');
warningCache.destroy({writeStatus: false});
ok(desktopSettings.get_strv('show-desktop-grab-status')[0] !== 'disabled',
    'writeStatus: false preserves previous status across lock disable');

// --- switchable filtering (skip_taskbar, override-redirect, minimized)
const skipApp = new FakeApp('skip', [
    mkWin('hidden', 100, 1, {skip_taskbar: true}),
    mkWin('popup', 200, 2, {override_redirect: true}),
]);
const skipCore = new FocusKeys({
    settings: new FakeSettings(['F12=skip.desktop']),
    display, grabFlags: 0, modes: 3, noModes: 0, startingState: 'stopped',
    bindingName: a => `external-grab-${a}`,
    allowKeybinding: () => {},
    lookupApp: id => (id === 'skip.desktop' ? skipApp : null),
    switchable: w => w.type === 'normal' && !w.skip_taskbar && !w.override_redirect,
    activateWindow: () => {},
    launch: (app, t) => calls.push(['launch', app.id, t]),
    missing: () => {},
    log: () => {},
});
skipCore.enable();
calls.length = 0;
display.press('F12', 99);
eq(calls.pop(), ['launch', 'skip', 99], 'skip_taskbar and override_redirect windows do not block launch');
skipCore.destroy();

const rootDir = GLib.path_get_dirname(GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]));
const focusPrefsSrc = new TextDecoder().decode(
    GLib.file_get_contents(`${rootDir}/extensions/focus-keys@hamza-gouda/prefs.js`)[1]);
const toastMatches = [...focusPrefsSrc.matchAll(/new Adw\.Toast\(\{[\s\S]*?\}\)/g)];
ok(toastMatches.length >= 3 && toastMatches.every(m => m[0].includes('use_markup: false')),
    'focus-keys prefs disable Pango markup on accelerator toast messages');

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
