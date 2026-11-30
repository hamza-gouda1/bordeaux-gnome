// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::collections::HashMap;
use std::path::PathBuf;

use gio::prelude::*;

pub const AURA_SCHEMA: &str = "org.gnome.shell.extensions.bordeaux-aura";
pub const IFACE_SCHEMA: &str = "org.gnome.desktop.interface";
pub const SOUND_SCHEMA: &str = "org.gnome.desktop.sound";
pub const BG_SCHEMA: &str = "org.gnome.desktop.background";
pub const SCREENSAVER_SCHEMA: &str = "org.gnome.desktop.screensaver";
pub const USER_THEME_SCHEMA: &str = "org.gnome.shell.extensions.user-theme";

/// Direct in-process C GSettings registry layered across system and extension schemas.
pub struct SchemaRegistry {
    source: Option<gio::SettingsSchemaSource>,
    cache: HashMap<String, Option<gio::Settings>>,
}

impl SchemaRegistry {
    pub fn new(ext_dirs: &[PathBuf]) -> Self {
        let mut source = gio::SettingsSchemaSource::default();
        for base in ext_dirs {
            let Ok(entries) = std::fs::read_dir(base) else {
                continue;
            };
            for entry in entries.flatten() {
                let sdir = entry.path().join("schemas");
                if !sdir.join("gschemas.compiled").is_file() {
                    continue;
                }
                if let Ok(next) =
                    gio::SettingsSchemaSource::from_directory(&sdir, source.as_ref(), false)
                {
                    source = Some(next);
                }
            }
        }
        Self {
            source,
            cache: HashMap::new(),
        }
    }

    fn settings(&mut self, schema_id: &str) -> Option<gio::Settings> {
        if let Some(cached) = self.cache.get(schema_id) {
            return cached.clone();
        }
        let s = self
            .source
            .as_ref()
            .and_then(|src| src.lookup(schema_id, true))
            .map(|schema| {
                gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None::<&str>)
            });
        self.cache.insert(schema_id.to_string(), s.clone());
        s
    }

    pub fn has_key(&mut self, schema_id: &str, key: &str) -> bool {
        self.settings(schema_id)
            .and_then(|s| s.settings_schema())
            .is_some_and(|sch| sch.has_key(key))
    }

    pub fn get_string(&mut self, schema_id: &str, key: &str) -> Option<String> {
        if !self.has_key(schema_id, key) {
            return None;
        }
        self.settings(schema_id).map(|s| s.string(key).to_string())
    }

    pub fn set_string(&mut self, schema_id: &str, key: &str, val: &str) -> Result<(), String> {
        let s = self
            .settings(schema_id)
            .filter(|st| st.settings_schema().is_some_and(|sc| sc.has_key(key)))
            .ok_or_else(|| format!("schema {schema_id} / {key} unavailable"))?;
        s.set_string(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        gio::Settings::sync();
        Ok(())
    }

    pub fn reset(&mut self, schema_id: &str, key: &str) -> Result<(), String> {
        if !self.has_key(schema_id, key) {
            return Err(format!("schema {schema_id} / {key} unavailable"));
        }
        if let Some(s) = self.settings(schema_id) {
            s.reset(key);
            gio::Settings::sync();
        }
        Ok(())
    }

    pub fn get_bool(&mut self, schema_id: &str, key: &str) -> Option<bool> {
        if !self.has_key(schema_id, key) {
            return None;
        }
        self.settings(schema_id).map(|s| s.boolean(key))
    }

    pub fn set_bool(&mut self, schema_id: &str, key: &str, val: bool) -> Result<(), String> {
        let s = self
            .settings(schema_id)
            .filter(|st| st.settings_schema().is_some_and(|sc| sc.has_key(key)))
            .ok_or_else(|| format!("schema {schema_id} / {key} unavailable"))?;
        s.set_boolean(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        gio::Settings::sync();
        Ok(())
    }

    pub fn get_int(&mut self, schema_id: &str, key: &str) -> Option<i32> {
        if !self.has_key(schema_id, key) {
            return None;
        }
        self.settings(schema_id).map(|s| s.int(key))
    }

    pub fn set_int(&mut self, schema_id: &str, key: &str, val: i32) -> Result<(), String> {
        let s = self
            .settings(schema_id)
            .filter(|st| st.settings_schema().is_some_and(|sc| sc.has_key(key)))
            .ok_or_else(|| format!("schema {schema_id} / {key} unavailable"))?;
        s.set_int(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        gio::Settings::sync();
        Ok(())
    }

    pub fn get_double(&mut self, schema_id: &str, key: &str) -> Option<f64> {
        if !self.has_key(schema_id, key) {
            return None;
        }
        self.settings(schema_id).map(|s| s.double(key))
    }

    pub fn set_double(&mut self, schema_id: &str, key: &str, val: f64) -> Result<(), String> {
        let s = self
            .settings(schema_id)
            .filter(|st| st.settings_schema().is_some_and(|sc| sc.has_key(key)))
            .ok_or_else(|| format!("schema {schema_id} / {key} unavailable"))?;
        s.set_double(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        gio::Settings::sync();
        Ok(())
    }
}
