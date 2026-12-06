// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {normAccel, parseEntry, removeEntry, setEntry} from './bindings.js';
import {desktopBindingSubtitle} from './desktopBinding.js';

const USE_SHORTCUT_LABEL = typeof Gtk.ShortcutLabel === 'function' &&
    (Gtk.get_major_version() < 4 || (Gtk.get_major_version() === 4 && Gtk.get_minor_version() < 18));

/** Parses typed text such as "<Control>F9" or "XF86Launch1"; null when GTK cannot. */
function validAccel(text) {
    const t = (text ?? '').trim();
    if (!t)
        return null;
    const [ok, key, mods] = Gtk.accelerator_parse(t);
    return ok && key && Gtk.accelerator_valid(key, mods) ? t : null;
}

function formatAccelLabel(accel) {
    if (!accel)
        return '';
    const [ok, key, mods] = Gtk.accelerator_parse(accel);
    return ok && key ? Gtk.accelerator_get_label(key, mods) : accel;
}

function makeShortcutBadge(accel = '', disabledText = 'Not set') {
    if (USE_SHORTCUT_LABEL) {
        const widget = new Gtk.ShortcutLabel({accelerator: accel, disabled_text: disabledText});
        return {
            widget,
            setAccelerator: a => {
                widget.accelerator = a;
            },
        };
    }
    const widget = new Gtk.Label({
        label: accel ? formatAccelLabel(accel) : disabledText,
        css_classes: accel ? ['caption'] : ['dim-label', 'caption'],
    });
    return {
        widget,
        setAccelerator: a => {
            widget.label = a ? formatAccelLabel(a) : disabledText;
            if (a)
                widget.remove_css_class('dim-label');
            else
                widget.add_css_class('dim-label');
        },
    };
}

function makePlainRow(title, subtitle = '') {
    const row = new Adw.ActionRow({use_markup: false});
    row.title = title;
    if (subtitle)
        row.subtitle = subtitle;
    return row;
}

function appInfo(id) {
    try {
        return Gio.DesktopAppInfo.new(id);
    } catch {
        return null;
    }
}

/** Modal list of installed apps; calls done(desktopId). */
function chooseApp(parent, done) {
    const win = new Adw.Window({
        title: 'Choose an app', modal: true, transient_for: parent,
        default_width: 420, default_height: 560,
    });
    const view = new Adw.ToolbarView();
    view.add_top_bar(new Adw.HeaderBar());
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8,
        margin_top: 8, margin_bottom: 8, margin_start: 12, margin_end: 12});
    const search = new Gtk.SearchEntry({placeholder_text: 'Search apps'});
    const list = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    list.set_placeholder(new Adw.StatusPage({
        icon_name: 'edit-find-symbolic',
        title: 'No matching apps',
        description: 'Try a different search term.',
    }));
    const apps = Gio.AppInfo.get_all().filter(a => a.should_show() && a.get_id())
        .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()));
    for (const a of apps) {
        const row = makePlainRow(a.get_display_name(), a.get_id());
        row.activatable = true;
        const icon = a.get_icon();
        if (icon)
            row.add_prefix(new Gtk.Image({gicon: icon, pixel_size: 32}));
        row.connect('activated', () => {
            win.close();
            done(a.get_id());
        });
        row._needle = `${a.get_display_name()} ${a.get_id()}`.toLowerCase();
        list.append(row);
    }
    list.set_filter_func(row => !search.text || (row._needle ?? '').includes(search.text.toLowerCase()));
    search.connect('search-changed', () => list.invalidate_filter());

    const esc = new Gtk.EventControllerKey();
    esc.connect('key-pressed', (_c, keyval) => {
        if (keyval === Gdk.KEY_Escape) {
            win.close();
            return Gdk.EVENT_STOP;
        }
        return Gdk.EVENT_PROPAGATE;
    });
    win.add_controller(esc);

    box.append(search);
    box.append(new Gtk.ScrolledWindow({child: list, vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER}));
    view.set_content(box);
    win.set_content(view);
    win.present();
    return win;
}

/** Modal "press the shortcut" window; calls done(accelerator). */
function captureAccel(parent, appName, done) {
    const win = new Adw.Window({
        title: 'Set shortcut', modal: true, transient_for: parent,
        default_width: 440, default_height: 360,
    });
    const view = new Adw.ToolbarView();
    view.add_top_bar(new Adw.HeaderBar());
    const status = new Adw.StatusPage({
        icon_name: 'preferences-desktop-keyboard-shortcuts-symbolic',
        title: `Press the shortcut for ${appName}`,
        description: GLib.markup_escape_text(
            'Esc cancels. A key that already opens something cannot be pressed ' +
            'here; type its name instead, e.g. XF86Launch1 or <Control>F9.',
            -1),
    });
    const entry = new Gtk.Entry({placeholder_text: 'or type it, then Enter', width_chars: 28,
        halign: Gtk.Align.CENTER});
    entry.connect('changed', () => entry.remove_css_class('error'));
    entry.connect('activate', () => {
        const accel = validAccel(entry.text);
        if (accel) {
            win.close();
            done(accel);
        } else {
            entry.add_css_class('error');
        }
    });
    status.set_child(entry);
    view.set_content(status);
    win.set_content(view);

    const keys = new Gtk.EventControllerKey();
    keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
    keys.connect('key-pressed', (_c, keyval, _keycode, state) => {
        const f = win.get_focus();
        if (entry.text && f && (f === entry || f.is_ancestor(entry)))
            return Gdk.EVENT_PROPAGATE; // typing a name

        const mask = state & Gtk.accelerator_get_default_mod_mask();
        if (!mask && keyval === Gdk.KEY_Escape) {
            win.close();
            return Gdk.EVENT_STOP;
        }
        const key = Gdk.keyval_to_lower(keyval);
        if (!Gtk.accelerator_valid(key, mask))
            return Gdk.EVENT_STOP; // a lone modifier: keep waiting
        // Plain characters, navigation, and editing keys without a modifier go to the entry.
        const editing = [
            Gdk.KEY_Tab, Gdk.KEY_ISO_Left_Tab, Gdk.KEY_BackSpace,
            Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_Delete, Gdk.KEY_Insert,
            Gdk.KEY_Left, Gdk.KEY_Right, Gdk.KEY_Up, Gdk.KEY_Down,
            Gdk.KEY_Home, Gdk.KEY_End, Gdk.KEY_Page_Up, Gdk.KEY_Page_Down,
        ];
        if (!mask && (key < 0x80 || Gdk.keyval_to_unicode(key) !== 0 || editing.includes(key)))
            return Gdk.EVENT_PROPAGATE;
        win.close();
        done(Gtk.accelerator_name(key, mask));
        return Gdk.EVENT_STOP;
    });
    win.add_controller(keys);
    win.present();
    return win;
}

export default class FocusKeysPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(620, 640);

        const page = new Adw.PreferencesPage({
            title: 'Focus Keys',
            icon_name: 'preferences-desktop-keyboard-shortcuts-symbolic',
        });
        window.add(page);

        const group = new Adw.PreferencesGroup({
            title: 'App shortcuts',
            description: 'The app comes to the front if it is open, on any workspace, and starts if it is not.',
        });
        const add = new Gtk.Button({icon_name: 'list-add-symbolic', valign: Gtk.Align.CENTER,
            tooltip_text: 'Add a shortcut', css_classes: ['flat']});
        group.set_header_suffix(add);
        page.add(group);

        const behaviour = new Adw.PreferencesGroup({title: 'Behaviour'});
        const cycle = new Adw.SwitchRow({use_markup: false});
        cycle.title = 'Cycle through windows';
        cycle.subtitle = 'Pressing the shortcut again moves to the app’s next window';
        settings.bind('cycle-windows', cycle, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviour.add(cycle);
        const desktop = makePlainRow('Show desktop',
            'Fade visible windows; press again to restore. Off until a shortcut is set.');
        const desktopBadge = makeShortcutBadge('', 'Not set');
        const desktopButton = new Gtk.Button({valign: Gtk.Align.CENTER, child: desktopBadge.widget,
            tooltip_text: 'Set the show desktop shortcut'});
        const list = () => settings.get_strv('bindings');
        const write = l => settings.set_strv('bindings', l);

        desktopButton.connect('clicked', () => captureAccel(window, 'Show desktop', accel => {
            const conflict = list().map(parseEntry).find(e => e && normAccel(e.accel) === normAccel(accel));
            settings.set_strv('show-desktop-shortcut', [accel]);
            if (conflict) {
                window.add_toast(new Adw.Toast({
                    title: `${accel} is also assigned to ${conflict.appId}`,
                    use_markup: false,
                }));
            }
        }));
        const desktopClear = new Gtk.Button({valign: Gtk.Align.CENTER, icon_name: 'edit-clear-symbolic',
            tooltip_text: 'Disable the show desktop shortcut'});
        desktopClear.connect('clicked', () => settings.reset('show-desktop-shortcut'));
        const desktopUpdate = () => {
            const cur = settings.get_strv('show-desktop-shortcut')[0] ?? '';
            desktopBadge.setAccelerator(cur);
            desktopClear.sensitive = !!cur;
            desktop.subtitle = desktopBindingSubtitle(
                settings.get_strv('show-desktop-shortcut'),
                settings.get_strv('show-desktop-grab-status'));
        };
        desktopUpdate();
        desktop.add_suffix(desktopButton);
        desktop.add_suffix(desktopClear);
        behaviour.add(desktop);
        page.add(behaviour);

        let rows = [];

        const edit = (oldAccel, appId) => {
            const name = appInfo(appId)?.get_display_name() ?? appId;
            captureAccel(window, name, accel => {
                let l = list();
                const target = normAccel(accel);
                const desktopShortcut = settings.get_strv('show-desktop-shortcut')[0] ?? '';
                if (desktopShortcut && normAccel(desktopShortcut) === target) {
                    window.add_toast(new Adw.Toast({
                        title: `${accel} conflicts with the Show desktop shortcut`,
                        use_markup: false,
                    }));
                }
                if (oldAccel === null || target !== normAccel(oldAccel)) {
                    const stolen = l.map(parseEntry).find(e => e && normAccel(e.accel) === target);
                    if (stolen) {
                        window.add_toast(new Adw.Toast({
                            title: `Moved ${accel} from ${stolen.appId}`,
                            use_markup: false,
                        }));
                    }
                    l = removeEntry(l, accel); // the new key moves here from any other app
                }
                write(setEntry(l, accel, appId, oldAccel ?? accel));
            });
        };

        const rebuild = () => {
            rows.forEach(r => group.remove(r));
            rows = [];
            for (const [idx, text] of list().entries()) {
                const e = parseEntry(text);
                const info = e ? appInfo(e.appId) : null;
                const row = makePlainRow(
                    info?.get_display_name() ?? e?.appId ?? text,
                    !e ? 'Not understood: ACCELERATOR=app.desktop'
                        : !validAccel(e.accel) ? `${e.appId}: the shortcut ${e.accel} is not a valid key`
                            : info ? e.appId : `${e.appId}: not installed`);
                const icon = info?.get_icon();
                row.add_prefix(icon ? new Gtk.Image({gicon: icon, pixel_size: 32})
                    : new Gtk.Image({icon_name: 'dialog-warning-symbolic', pixel_size: 32}));
                if (e) {
                    const keyBtn = new Gtk.Button({valign: Gtk.Align.CENTER, css_classes: ['flat'],
                        tooltip_text: 'Change the shortcut',
                        child: makeShortcutBadge(e.accel, e.accel).widget});
                    keyBtn.connect('clicked', () => edit(e.accel, e.appId));
                    row.add_suffix(keyBtn);
                }
                const del = new Gtk.Button({icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER,
                    tooltip_text: 'Remove', css_classes: ['flat']});
                del.connect('clicked', () => write(list().filter((_t, i) => i !== idx)));
                row.add_suffix(del);
                group.add(row);
                rows.push(row);
            }
            if (!rows.length) {
                const empty = makePlainRow('No shortcuts yet', 'Add one with +');
                group.add(empty);
                rows.push(empty);
            }
        };
        rebuild();
        const ids = [settings.connect('changed::bindings', rebuild),
            settings.connect('changed::show-desktop-shortcut', desktopUpdate),
            settings.connect('changed::show-desktop-grab-status', desktopUpdate)];
        add.connect('clicked', () => chooseApp(window, appId => edit(null, appId)));

        window.connect('destroy', () => {
            ids.forEach(id => settings.disconnect(id));
            window._settings = null;
        });
    }
}
