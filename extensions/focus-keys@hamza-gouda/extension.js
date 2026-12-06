// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Focus Keys: global shortcuts that raise an app's window when it is already
// open (on any workspace) and start it when it is not.
//
// A custom shortcut in Settings runs a command such as `gtk-launch`, which
// carries no activation token, so on Wayland GNOME refuses to focus the
// already-running app and shows a "<App> is ready" notification instead. The
// shell itself may raise windows, so this extension does the raising.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {FocusKeys} from './focus.js';
import {ShowDesktop} from './desktop.js';
import {DesktopBinding} from './desktopBinding.js';

const SWITCHABLE = new Set([Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG]);

export default class FocusKeysExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        const appSystem = Shell.AppSystem.get_default();
        this._core = new FocusKeys({
            settings: this._settings,
            display: global.display,
            grabFlags: Meta.KeyBindingFlags.NONE,
            modes: Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            noModes: Shell.ActionMode.NONE,
            startingState: Shell.AppState.STARTING,
            bindingName: action => Meta.external_binding_name_for_action(action),
            allowKeybinding: (name, modes) => Main.wm.allowKeybinding(name, modes),
            lookupApp: id => appSystem.lookup_app(id),
            switchable: w => SWITCHABLE.has(w.get_window_type()) && !w.skip_taskbar && !w.is_override_redirect?.(),
            activateWindow: (w, time) => Main.activateWindow(w, time || global.get_current_time()),
            launch: (app, time) => {
                Main.overview.hide();
                // Launched by the shell, the app gets an activation token and
                // therefore the focus.
                const canOpenNew = typeof app.can_open_new_window === 'function'
                    ? app.can_open_new_window() : true;
                if (app.get_state() === Shell.AppState.RUNNING && canOpenNew)
                    app.open_new_window(-1);
                else
                    app.activate_full(-1, time || global.get_current_time());
            },
            onFocused: () => Main.overview.hide(),
            missing: id => {
                console.warn(`[focus-keys] ${id} is not installed`);
                const icon = Gio.ThemedIcon.new('dialog-warning-symbolic');
                const label = `${id.replace(/\.desktop$/, '')} is not installed`;
                if (typeof Main.osdWindowManager.showAll === 'function')
                    Main.osdWindowManager.showAll(icon, label, null, null);
                else
                    Main.osdWindowManager.show(-1, icon, label, null);
            },
            log: msg => console.warn(`[focus-keys] ${msg}`),
        });
        this._core.enable();
        this._desktop = new ShowDesktop({
            focus: () => global.display.focus_window,
            workspace: () => global.workspace_manager.get_active_workspace(),
            windows: () => global.display.get_tab_list(Meta.TabList.NORMAL_ALL,
                global.workspace_manager.get_active_workspace()),
            eligible: w => SWITCHABLE.has(w.get_window_type()) && !w.skip_taskbar &&
                !w.is_override_redirect?.() && w.can_minimize(),
            alive: w => {
                const actor = w?.get_compositor_private?.();
                return Boolean(actor && !actor.is_destroyed?.());
            },
            fade: (w, delay, done) => {
                const actor = w.get_compositor_private();
                if (!actor || actor.is_destroyed?.() || !St.Settings.get().enable_animations) {
                    done();
                    return;
                }
                actor.ease({
                    opacity: 0,
                    delay,
                    duration: 160,
                    mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                    onStopped: finished => {
                        if (finished)
                            done();
                    },
                });
            },
            minimize: w => {
                const actor = w.get_compositor_private();
                if (actor && !actor.is_destroyed?.())
                    Main.wm.skipNextEffect(actor);
                w.minimize();
            },
            unminimize: w => {
                const actor = w.get_compositor_private();
                if (actor && !actor.is_destroyed?.())
                    Main.wm.skipNextEffect(actor);
                w.unminimize();
            },
            reset: w => {
                const actor = w.get_compositor_private();
                if (actor && !actor.is_destroyed?.())
                    actor.opacity = 255;
            },
            cancel: w => {
                const actor = w.get_compositor_private();
                if (actor && !actor.is_destroyed?.())
                    actor.remove_transition('opacity');
            },
            activate: w => Main.activateWindow(w, global.get_current_time()),
        });
        this._desktopBinding = new DesktopBinding({
            settings: this._settings,
            add: () => Main.wm.addKeybinding('show-desktop-shortcut', this._settings,
                Meta.KeyBindingFlags.NONE, Shell.ActionMode.NORMAL, () => this._desktop?.toggle()),
            remove: () => Main.wm.removeKeybinding('show-desktop-shortcut'),
            none: Meta.KeyBindingAction.NONE,
            log: msg => console.warn(`[focus-keys] ${msg}`),
        });
        this._desktopBinding.enable();
    }

    disable() {
        const unlocked = !Main.sessionMode?.isLocked;
        this._desktopBinding?.destroy({writeStatus: unlocked});
        this._desktopBinding = null;
        this._desktop?.destroy({restore: unlocked});
        this._desktop = null;
        this._core?.destroy();
        this._core = null;
        this._settings = null;
    }
}
