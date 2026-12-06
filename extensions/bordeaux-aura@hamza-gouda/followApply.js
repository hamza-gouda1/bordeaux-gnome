// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Light/dark following, the part that touches GSettings and files. Schemas of
// other extensions (User Themes, Blur my Shell) live inside those extensions,
// so they are looked up in every extension's schemas folder too. Each write is
// on its own: a missing schema or a bad value skips that key only.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {buildOps, gtkCssOps} from './follow.js';

const EXT_DIRS = () => [
    GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-shell', 'extensions']),
    ...GLib.get_system_data_dirs().map(d => GLib.build_filenamev([d, 'gnome-shell', 'extensions'])),
];

function readText(path, log = null) {
    if (!GLib.file_test(path, GLib.FileTest.EXISTS))
        return null;
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes) : null;
    } catch (e) {
        if (log)
            log(`${path}: ${e.message}`);
        else
            console.debug(`[bordeaux-aura] ${path}: ${e.message}`);
        return null;
    }
}

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

function validateDoc(doc) {
    const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    const text = value => typeof value === 'string' && value.trim().length > 0;
    const texts = value => Array.isArray(value) && value.every(text);
    if (!object(doc))
        throw new Error('expected a variant object');
    for (const key of ['variant', 'shellTheme', 'gtkTheme']) {
        if (!text(doc[key]))
            throw new Error(`${key}: expected a nonempty string`);
    }
    if (!SAFE_NAME.test(doc.variant))
        throw new Error('variant: unsafe characters');
    if (!['dark', 'light'].includes(doc.scheme))
        throw new Error('scheme: expected dark or light');
    if (!Array.isArray(doc.keys))
        throw new Error('keys: expected a list');
    for (const [index, key] of doc.keys.entries()) {
        if (!object(key) || !['schema', 'key', 'value'].every(name => text(key[name])))
            throw new Error(`keys[${index}]: expected schema, key and value strings`);
        if (key.ifOneOf !== undefined && !texts(key.ifOneOf))
            throw new Error(`keys[${index}].ifOneOf: expected a string list`);
        if (key.merge !== undefined && typeof key.merge !== 'boolean')
            throw new Error(`keys[${index}].merge: expected a boolean`);
    }
    for (const key of ['terminalProfile', 'wallpaper']) {
        if (doc[key] !== undefined && doc[key] !== null && !text(doc[key]))
            throw new Error(`${key}: expected a nonempty string`);
    }
    if (doc.wallpaper && !SAFE_NAME.test(doc.wallpaper))
        throw new Error('wallpaper: unsafe characters');
    if (doc.terminalProfiles !== undefined && !texts(doc.terminalProfiles))
        throw new Error('terminalProfiles: expected a string list');
    for (const key of ['accent', 'accentHi']) {
        if (doc[key] !== undefined && doc[key] !== null) {
            if (!text(doc[key]) || !/^#[0-9a-fA-F]{6}$/.test(doc[key].trim()))
                throw new Error(`${key}: expected #RRGGBB hex string`);
        }
    }
    if (doc.liquid !== undefined) {
        if (!object(doc.liquid))
            throw new Error('liquid: expected an object');
        for (const role of ['base', 'deep', 'vein', 'key', 'rim']) {
            if (!text(doc.liquid[role]) || !/^#[0-9a-fA-F]{6}$/.test(doc.liquid[role].trim()))
                throw new Error(`liquid.${role}: expected #RRGGBB hex string`);
        }
    }
}

/** Every valid variants/<Variant>.json in `dir`; a broken file drops only itself. */
export function loadDocs(dir, log = msg => console.warn(`[bordeaux-aura] ${msg}`)) {
    const docs = [];
    let en;
    try {
        en = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) {
        log(`${dir}: could not read variants: ${e.message}`);
        return docs;
    }
    try {
        for (let info; (info = en.next_file(null));) {
            const name = info.get_name();
            if (!name.endsWith('.json'))
                continue;
            try {
                const doc = JSON.parse(readText(`${dir}/${name}`));
                validateDoc(doc);
                docs.push(doc);
            } catch (e) {
                log(`skipping ${name}: ${e.message}`);
            }
        }
    } finally {
        en.close(null);
    }
    return docs.sort((a, b) => a.variant.localeCompare(b.variant));
}

/** A dict-typed value with our entries put in (same keys replaced, the user's kept). */
export function mergeDict(current, ours) {
    const mine = new Map();
    for (let i = 0; i < ours.n_children(); i++) {
        const e = ours.get_child_value(i);
        mine.set(e.get_child_value(0).unpack(), e);
    }
    const out = [];
    for (let i = 0; i < current.n_children(); i++) {
        const e = current.get_child_value(i);
        const k = e.get_child_value(0).unpack();
        out.push(mine.get(k) ?? e);
        mine.delete(k);
    }
    out.push(...mine.values());
    return GLib.Variant.new_array(current.get_type().element(), out);
}

export class SettingsWriter {
    constructor({extDirs = EXT_DIRS(), log = () => {}} = {}) {
        this._extDirs = extDirs;
        this._log = log;
        this._source = null;
        this._cache = new Map();
    }

    _lookup(schemaId) {
        if (!this._source) {
            let src = Gio.SettingsSchemaSource.get_default();
            for (const base of [...this._extDirs].reverse()) {
                if (!GLib.file_test(base, GLib.FileTest.IS_DIR))
                    continue;
                let en;
                try {
                    en = Gio.File.new_for_path(base).enumerate_children('standard::name',
                        Gio.FileQueryInfoFlags.NONE, null);
                } catch (e) {
                    this._log(`${base}: ${e.message}`);
                    continue;
                }
                try {
                    for (let info; (info = en.next_file(null));) {
                        const dir = `${base}/${info.get_name()}/schemas`;
                        if (!GLib.file_test(`${dir}/gschemas.compiled`, GLib.FileTest.EXISTS))
                            continue;
                        try {
                            src = Gio.SettingsSchemaSource.new_from_directory(dir, src, false);
                        } catch (e) {
                            this._log(`${dir}: ${e.message}`);
                        }
                    }
                } finally {
                    en.close(null);
                }
            }
            this._source = src;
        }
        return this._source?.lookup(schemaId, true) ?? null;
    }

    settings(schemaId) {
        if (!this._cache.has(schemaId)) {
            const schema = this._lookup(schemaId);
            this._cache.set(schemaId, schema ? new Gio.Settings({settings_schema: schema}) : null);
        }
        return this._cache.get(schemaId);
    }

    /** Applies one op; returns 'set', 'same', 'skip' or 'error'. */
    apply(op) {
        try {
            const s = this.settings(op.schema);
            if (!s || !s.settings_schema.has_key(op.key))
                return 'skip';
            const type = s.settings_schema.get_key(op.key).get_value_type();
            const parse = text => GLib.Variant.parse(type, text, null, null);
            const cur = s.get_value(op.key);
            if (op.ifOneOf && !op.ifOneOf.some(t => parse(t).equal(cur)))
                return 'skip'; // a value the user chose
            if (op.requireInList && !s.get_strv('list').includes(op.requireInList))
                return 'skip';
            if (op.requireFile && !GLib.file_test(op.requireFile, GLib.FileTest.EXISTS))
                return 'skip';
            let want = parse(op.value);
            if (op.merge)
                want = mergeDict(cur, want);
            if (cur.equal(want))
                return 'same';
            s.set_value(op.key, want);
            return 'set';
        } catch (e) {
            this._log(`${op.schema} ${op.key}: ${e.message}`);
            return 'error';
        }
    }

    invalidate() {
        this._cache.clear();
        this._source = null;
    }

    destroy() {
        this.invalidate();
    }
}

/**
 * Switches the desktop to `name`; returns {ops: [[schema key result]], files: [paths]}.
 */
const THEME_DIRS = () => [
    GLib.build_filenamev([GLib.get_user_data_dir(), 'themes']),
    GLib.build_filenamev([GLib.get_home_dir(), '.themes']),
    ...GLib.get_system_data_dirs().map(d => GLib.build_filenamev([d, 'themes'])),
];

export function detectGtkTheme(scheme, themeDirs = THEME_DIRS()) {
    const dirs = Array.isArray(themeDirs) ? themeDirs : THEME_DIRS();
    const candidates = scheme === 'dark'
        ? ['Yaru-dark', 'adw-gtk3-dark', 'Adwaita-dark']
        : ['Yaru', 'adw-gtk3', 'Adwaita'];
    for (const name of candidates) {
        if (dirs.some(d => GLib.file_test(`${d}/${name}`, GLib.FileTest.IS_DIR)))
            return name;
    }
    return scheme === 'dark' ? 'Adwaita-dark' : 'Adwaita';
}

export function applyVariant(name, {docs, writer, dataDir = GLib.get_user_data_dir(),
    configDir = GLib.get_user_config_dir(), themeDirs = THEME_DIRS(), log = () => {}}) {
    const doc = docs.find(d => d.variant === name);
    if (!doc)
        throw new Error(`no data for variant ${name}`);
    const bgDir = `${dataDir}/backgrounds/bordeaux-gnome`;
    const gtkChoices = ['Yaru-dark', 'Yaru', 'adw-gtk3-dark', 'adw-gtk3', 'Adwaita-dark', 'Adwaita'];
    const gtkTheme = detectGtkTheme(doc.scheme, themeDirs);
    const res = {ops: [], files: []};
    for (const op of buildOps(doc, docs, {bgDir, gtkTheme, gtkChoices}))
        res.ops.push([op.schema, op.key, writer.apply(op)]);
    for (const f of gtkCssOps(doc, docs, {configDir, themesDir: `${dataDir}/themes`}, p => readText(p, log))) {
        try {
            if (GLib.file_test(f.path, GLib.FileTest.IS_SYMLINK)) {
                log(`${f.path}: refusing to overwrite symlink`);
                continue;
            }
            GLib.file_set_contents(f.path, f.contents);
            res.files.push(f.path);
        } catch (e) {
            log(`${f.path}: ${e.message}`);
        }
    }
    return res;
}
