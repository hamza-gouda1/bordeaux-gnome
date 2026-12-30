// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const ACCENTS = [
    ['Bordeaux', '#9E2A47'],
    ['Oxblood Noir', '#A82A3E'],
    ['Merlot Day', '#7A1C34'],
];
const MODES = ['auto', 'dark', 'light'];
const PROFILES = ['liquid', 'silk', 'spring', 'cinema', 'atelier', 'velvet', 'crisp'];

function rgbaToHex(rgba) {
    const h = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
    return `#${h(rgba.red)}${h(rgba.green)}${h(rgba.blue)}`.toUpperCase();
}

export default class BordeauxAuraPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;

        const page = new Adw.PreferencesPage({
            title: 'Bordeaux Aura',
            icon_name: 'preferences-color-symbolic',
        });
        window.add(page);

        const look = new Adw.PreferencesGroup({
            title: 'Dock aura',
            description: 'A faint glow in each app’s own colour behind the dock icons.',
        });
        page.add(look);

        const enabled = new Adw.SwitchRow({
            title: 'Enable Bordeaux Aura',
            subtitle: 'Master switch for the glow, motion, highlights and readouts',
            use_markup: false,
        });
        settings.bind('enabled', enabled, 'active', Gio.SettingsBindFlags.DEFAULT);
        look.add(enabled);

        const intensityRow = new Adw.ActionRow({
            title: 'Intensity',
            subtitle: '38 matches the theme design',
            use_markup: false,
        });
        const scale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: 0, upper: 100, step_increment: 1, page_increment: 10}),
            digits: 0,
            draw_value: true,
            value_pos: Gtk.PositionType.LEFT,
            hexpand: true,
            valign: Gtk.Align.CENTER,
            width_request: 150,
            tooltip_text: 'Adjust dock, grid, and switcher icon aura opacity (38 matches theme spec)',
        });
        scale.update_property([Gtk.AccessibleProperty.LABEL], ['Aura intensity']);
        scale.update_property([Gtk.AccessibleProperty.DESCRIPTION],
            ['Controls the overall opacity of per-app icon halos; 38 matches the theme design']);
        scale.add_mark(38, Gtk.PositionType.BOTTOM, null);
        settings.bind('intensity', scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        intensityRow.add_suffix(scale);
        look.add(intensityRow);

        const hoverOnly = new Adw.SwitchRow({
            title: 'Only on hover',
            subtitle: 'Hide the aura until the pointer is over an icon',
            use_markup: false,
        });
        settings.bind('only-on-hover', hoverOnly, 'active', Gio.SettingsBindFlags.DEFAULT);
        look.add(hoverOnly);

        const boost = new Adw.SpinRow({
            title: 'Hover boost',
            use_markup: false,
            digits: 1,
            adjustment: new Gtk.Adjustment({lower: 1, upper: 3, step_increment: 0.1, page_increment: 0.5}),
        });
        settings.bind('hover-boost', boost, 'value', Gio.SettingsBindFlags.DEFAULT);
        look.add(boost);

        const blur = new Adw.SpinRow({
            title: 'Halo blur',
            subtitle: 'Pixels, at 48 px icons',
            use_markup: false,
            adjustment: new Gtk.Adjustment({lower: 0, upper: 48, step_increment: 1, page_increment: 4}),
        });
        settings.bind('blur-radius', blur, 'value', Gio.SettingsBindFlags.DEFAULT);
        look.add(blur);

        const colourGroup = new Adw.PreferencesGroup({title: 'Colour'});
        page.add(colourGroup);

        const accentRow = new Adw.ActionRow({
            title: 'Accent',
            subtitle: 'Each glow is pulled 15% toward this hue',
            use_markup: false,
        });
        const presets = new Gtk.DropDown({
            model: Gtk.StringList.new([...ACCENTS.map(a => a[0]), 'Custom']),
            valign: Gtk.Align.CENTER,
            tooltip_text: 'Select a Bordeaux variant accent or choose Custom',
        });
        presets.update_property([Gtk.AccessibleProperty.LABEL], ['Accent preset']);
        const button = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({with_alpha: false}),
            valign: Gtk.Align.CENTER,
            tooltip_text: 'Pick a custom aura tint colour',
        });
        button.update_property([Gtk.AccessibleProperty.LABEL], ['Custom accent colour']);
        accentRow.add_suffix(presets);
        accentRow.add_suffix(button);
        colourGroup.add(accentRow);

        let syncing = false;
        const fromSettings = () => {
            syncing = true;
            const hex = settings.get_string('accent').toUpperCase();
            const rgba = new Gdk.RGBA();
            if (rgba.parse(hex))
                button.set_rgba(rgba);
            const i = ACCENTS.findIndex(a => a[1] === hex);
            presets.set_selected(i >= 0 ? i : ACCENTS.length);
            syncing = false;
        };
        fromSettings();
        const ids = [settings.connect('changed::accent', fromSettings)];
        button.connect('notify::rgba', () => {
            if (!syncing)
                settings.set_string('accent', rgbaToHex(button.get_rgba()));
        });
        presets.connect('notify::selected', () => {
            const i = presets.get_selected();
            if (!syncing && i < ACCENTS.length)
                settings.set_string('accent', ACCENTS[i][1]);
        });

        const mode = new Adw.ComboRow({
            title: 'Theme brightness',
            subtitle: 'Auto follows the system style',
            use_markup: false,
            model: Gtk.StringList.new(['Auto', 'Dark', 'Light']),
        });
        const syncMode = () => {
            mode.set_selected(Math.max(0, MODES.indexOf(settings.get_string('theme-mode'))));
        };
        syncMode();
        ids.push(settings.connect('changed::theme-mode', syncMode));
        mode.connect('notify::selected', () => {
            const v = MODES[mode.get_selected()];
            if (v && v !== settings.get_string('theme-mode'))
                settings.set_string('theme-mode', v);
        });
        colourGroup.add(mode);

        const followGroup = new Adw.PreferencesGroup({
            title: 'Light and dark',
            description: 'Follow the Dark Style switch: Merlot Day when it is off, the dark variant below when it is on.',
        });
        page.add(followGroup);
        const follow = new Adw.SwitchRow({
            title: 'Follow Dark Style',
            subtitle: 'Shell and GTK theme, blur, accent, dark wallpaper, Terminal profile',
            use_markup: false,
        });
        settings.bind('follow-color-scheme', follow, 'active', Gio.SettingsBindFlags.DEFAULT);
        followGroup.add(follow);
        const DARKS = ['Bordeaux', 'Oxblood-Noir'];
        const dark = new Adw.ComboRow({
            title: 'Dark variant',
            use_markup: false,
            model: Gtk.StringList.new(['Bordeaux', 'Oxblood Noir']),
        });
        const syncDark = () => dark.set_selected(Math.max(0, DARKS.indexOf(settings.get_string('dark-variant'))));
        syncDark();
        ids.push(settings.connect('changed::dark-variant', syncDark));
        dark.connect('notify::selected', () => {
            const v = DARKS[dark.get_selected()];
            if (v && v !== settings.get_string('dark-variant'))
                settings.set_string('dark-variant', v);
        });
        followGroup.add(dark);

        const motionGroup = new Adw.PreferencesGroup({
            title: 'Motion &amp; feel',
            description: 'Thick, weighted deceleration across windows, workspaces, Quick Settings, popups, and OSD.',
        });
        page.add(motionGroup);
        const thickAnimations = new Adw.SwitchRow({
            title: 'Thick Atelier motion',
            subtitle: 'Use weighted exponential curves across the Shell',
            use_markup: false,
        });
        settings.bind('thick-animations', thickAnimations, 'active', Gio.SettingsBindFlags.DEFAULT);
        motionGroup.add(thickAnimations);
        const motionProfile = new Adw.ComboRow({
            title: 'Motion profile',
            use_markup: false,
            model: Gtk.StringList.new([
                'Liquid v3 (Analytical Springs — Recommended)',
                'Silk (Fluid)',
                'Quadrifoglio Spring (Snappy)',
                'Grand Tourer Cinema (Measured)',
                'Atelier v1 (Balanced)',
                'Velvet v1 (Richer)',
                'Crisp v1 (Quicker)',
            ]),
        });
        const syncProfile = () => {
            motionProfile.set_selected(Math.max(0, PROFILES.indexOf(settings.get_string('animation-profile'))));
        };
        syncProfile();
        ids.push(settings.connect('changed::animation-profile', syncProfile));
        motionProfile.connect('notify::selected', () => {
            const v = PROFILES[motionProfile.get_selected()];
            if (v && v !== settings.get_string('animation-profile'))
                settings.set_string('animation-profile', v);
        });
        motionGroup.add(motionProfile);

        const fixGap = new Adw.SwitchRow({
            title: 'Snap tiled resize seams',
            subtitle: 'Eliminate tiny gaps between adjacent tiled windows after resizing',
            use_markup: false,
        });
        settings.bind('fix-tiled-resize-gap', fixGap, 'active', Gio.SettingsBindFlags.DEFAULT);
        motionGroup.add(fixGap);

        const surfacesGroup = new Adw.PreferencesGroup({
            title: 'Atelier surfaces',
            description: 'Material highlights, live tabular readouts, and extended per-app icon glow.',
        });
        page.add(surfacesGroup);
        const addBoolRow = (group, key, title, subtitle) => {
            const row = new Adw.SwitchRow({title, subtitle, use_markup: false});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
            return row;
        };
        const specularBevels = addBoolRow(surfacesGroup, 'specular-bevels',
            'Cairo specular bevels', 'Warm champagne top-edge catchlight on Quick Settings and the OSD');
        const liveReadouts = addBoolRow(surfacesGroup, 'live-readouts',
            'Live mono readouts', 'Geist Mono percentages on sliders and the OSD');
        const appGridAura = addBoolRow(surfacesGroup, 'app-grid-aura',
            'App Grid & folder aura', 'OKLCH glow behind Overview app grid icons and folders');
        const altTabAura = addBoolRow(surfacesGroup, 'alt-tab-aura',
            'Alt-Tab switcher aura', 'OKLCH glow around Alt-Tab and window switcher selections');

        const liquidGroup = new Adw.PreferencesGroup({
            title: 'Liquid Optics (v3)',
            description: 'Direct-stage GLSL liquid notches, metaball pours, and zero-FBO Shell slabs.',
        });
        page.add(liquidGroup);
        const liquidSurfaces = addBoolRow(liquidGroup, 'liquid-surfaces',
            'Liquid Shell surfaces', 'Render Quick Settings, Calendar, OSD, Dock, Notifications, and Alt-Tab in GLSL liquid');
        const liquidNotches = addBoolRow(liquidGroup, 'liquid-notches',
            'Liquid top-bar notches', 'Sculpt left, center, and right panel islands (yields center notch to Hippocrene)');
        const liquidPour = addBoolRow(liquidGroup, 'liquid-pour',
            'Metaball notch-to-popup pour', 'Pour Quick Settings and Calendar seamlessly from their top-bar notches');
        const liquidRipples = addBoolRow(liquidGroup, 'liquid-ripples',
            'Interactive shockwave ripples', 'Emit specular ripples on notch, Quick Settings, workspace, and OSD actions');
        liquidSurfaces.bind_property('active', specularBevels, 'sensitive',
            GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.INVERT_BOOLEAN);
        const liquidAmbient = addBoolRow(liquidGroup, 'liquid-ambient',
            'Ambient idle shimmer', 'Gentle idle shimmer; off keeps strict 0 fps at rest');
        const liquidIntensityRow = new Adw.ActionRow({
            title: 'Liquid optical depth',
            subtitle: 'Marbled wine / porcelain depth and rim light intensity',
            use_markup: false,
        });
        const liquidScale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: 0, upper: 100, step_increment: 5, page_increment: 10}),
            digits: 0,
            draw_value: true,
            value_pos: Gtk.PositionType.LEFT,
            hexpand: true,
            valign: Gtk.Align.CENTER,
            width_request: 150,
            tooltip_text: 'Controls marbled depth and rim glow intensity on liquid surfaces',
        });
        liquidScale.update_property([Gtk.AccessibleProperty.LABEL], ['Liquid optical depth']);
        liquidScale.update_property([Gtk.AccessibleProperty.DESCRIPTION],
            ['Controls marbled wine or frosted porcelain depth and rim light intensity']);
        liquidScale.add_mark(70, Gtk.PositionType.BOTTOM, null);
        settings.bind('liquid-intensity', liquidScale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        liquidIntensityRow.add_suffix(liquidScale);
        liquidGroup.add(liquidIntensityRow);
        const shaderAura = addBoolRow(liquidGroup, 'shader-aura',
            'Direct-stage SDF icon aura', 'Render dock, App Grid, and Alt-Tab halos via GLSL shaders');

        const lockGroup = new Adw.PreferencesGroup({
            title: 'Lock screen',
            description: 'Applies your active variant styling safely while the screen is locked.',
        });
        page.add(lockGroup);
        const lockTheme = addBoolRow(lockGroup, 'lock-screen-theme',
            'Theme lock screen dynamically', 'Load active variant stylesheet in unlock-dialog mode');
        const ceremonial = addBoolRow(lockGroup, 'ceremonial-display',
            'Ceremonial display clock serif', 'Use Bitstream Charter, Georgia, or your system serif, for the lock clock only');

        for (const target of [intensityRow, hoverOnly, boost, blur, accentRow, motionGroup, surfacesGroup, liquidGroup])
            enabled.bind_property('active', target, 'sensitive', GObject.BindingFlags.SYNC_CREATE);
        for (const target of [liquidNotches, liquidPour, liquidRipples, liquidAmbient, liquidIntensityRow])
            liquidSurfaces.bind_property('active', target, 'sensitive', GObject.BindingFlags.SYNC_CREATE);
        thickAnimations.bind_property('active', motionProfile, 'sensitive', GObject.BindingFlags.SYNC_CREATE);
        lockTheme.bind_property('active', ceremonial, 'sensitive', GObject.BindingFlags.SYNC_CREATE);
        follow.bind_property('active', dark, 'sensitive', GObject.BindingFlags.SYNC_CREATE);

        window.connect('destroy', () => {
            ids.forEach(id => settings.disconnect(id));
            window._settings = null;
        });
    }
}
