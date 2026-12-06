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
    dirty: bool,
}

impl SchemaRegistry {
    pub fn new(ext_dirs: &[PathBuf]) -> Self {
        let mut source = gio::SettingsSchemaSource::default();
        // SettingsSchemaSource::from_directory layers each source on top of its parent,
        // so iterate in reverse order to give user extension schemas highest precedence.
        for base in ext_dirs.iter().rev() {
            let Ok(entries) = std::fs::read_dir(base) else {
                continue;
            };
            let mut dirs: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path().join("schemas"))
                .filter(|sdir| sdir.join("gschemas.compiled").is_file())
                .collect();
            dirs.sort();
            for sdir in dirs {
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
            dirty: false,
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

    pub fn sync(&mut self) {
        if self.dirty {
            gio::Settings::sync();
            self.dirty = false;
        }
    }

    pub fn has_key(&mut self, schema_id: &str, key: &str) -> bool {
        self.settings(schema_id)
            .and_then(|s| s.settings_schema())
            .is_some_and(|sch| sch.has_key(key))
    }

    fn settings_with_type(
        &mut self,
        schema_id: &str,
        key: &str,
        expected: &glib::VariantTy,
    ) -> Result<gio::Settings, String> {
        let s = self
            .settings(schema_id)
            .ok_or_else(|| format!("schema {schema_id} unavailable"))?;
        let sch = s
            .settings_schema()
            .ok_or_else(|| format!("schema {schema_id} unavailable"))?;
        if !sch.has_key(key) {
            return Err(format!("schema {schema_id} / {key} unavailable"));
        }
        let actual = sch.key(key).value_type();
        if actual != expected {
            return Err(format!(
                "schema {schema_id} / {key} type mismatch: expected {expected}, got {actual}"
            ));
        }
        Ok(s)
    }

    pub fn get_string(&mut self, schema_id: &str, key: &str) -> Option<String> {
        self.settings_with_type(schema_id, key, glib::VariantTy::STRING)
            .ok()
            .map(|s| s.string(key).to_string())
    }

    pub fn set_string_deferred(
        &mut self,
        schema_id: &str,
        key: &str,
        val: &str,
    ) -> Result<(), String> {
        let s = self.settings_with_type(schema_id, key, glib::VariantTy::STRING)?;
        s.set_string(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        self.dirty = true;
        Ok(())
    }

    pub fn set_string(&mut self, schema_id: &str, key: &str, val: &str) -> Result<(), String> {
        self.set_string_deferred(schema_id, key, val)?;
        self.sync();
        Ok(())
    }

    pub fn reset_deferred(&mut self, schema_id: &str, key: &str) -> Result<(), String> {
        let s = self
            .settings(schema_id)
            .filter(|st| st.settings_schema().is_some_and(|sc| sc.has_key(key)))
            .ok_or_else(|| format!("schema {schema_id} / {key} unavailable"))?;
        s.reset(key);
        self.dirty = true;
        Ok(())
    }

    pub fn reset(&mut self, schema_id: &str, key: &str) -> Result<(), String> {
        self.reset_deferred(schema_id, key)?;
        self.sync();
        Ok(())
    }

    pub fn get_bool(&mut self, schema_id: &str, key: &str) -> Option<bool> {
        self.settings_with_type(schema_id, key, glib::VariantTy::BOOLEAN)
            .ok()
            .map(|s| s.boolean(key))
    }

    pub fn set_bool_deferred(
        &mut self,
        schema_id: &str,
        key: &str,
        val: bool,
    ) -> Result<(), String> {
        let s = self.settings_with_type(schema_id, key, glib::VariantTy::BOOLEAN)?;
        s.set_boolean(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        self.dirty = true;
        Ok(())
    }

    pub fn set_bool(&mut self, schema_id: &str, key: &str, val: bool) -> Result<(), String> {
        self.set_bool_deferred(schema_id, key, val)?;
        self.sync();
        Ok(())
    }

    pub fn get_int(&mut self, schema_id: &str, key: &str) -> Option<i32> {
        self.settings_with_type(schema_id, key, glib::VariantTy::INT32)
            .ok()
            .map(|s| s.int(key))
    }

    pub fn set_int_deferred(&mut self, schema_id: &str, key: &str, val: i32) -> Result<(), String> {
        let s = self.settings_with_type(schema_id, key, glib::VariantTy::INT32)?;
        s.set_int(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        self.dirty = true;
        Ok(())
    }

    pub fn set_int(&mut self, schema_id: &str, key: &str, val: i32) -> Result<(), String> {
        self.set_int_deferred(schema_id, key, val)?;
        self.sync();
        Ok(())
    }

    pub fn get_double(&mut self, schema_id: &str, key: &str) -> Option<f64> {
        self.settings_with_type(schema_id, key, glib::VariantTy::DOUBLE)
            .ok()
            .map(|s| s.double(key))
    }

    pub fn set_double_deferred(
        &mut self,
        schema_id: &str,
        key: &str,
        val: f64,
    ) -> Result<(), String> {
        let s = self.settings_with_type(schema_id, key, glib::VariantTy::DOUBLE)?;
        s.set_double(key, val)
            .map_err(|e| format!("failed setting {schema_id} {key}: {e}"))?;
        self.dirty = true;
        Ok(())
    }

    pub fn set_double(&mut self, schema_id: &str, key: &str, val: f64) -> Result<(), String> {
        self.set_double_deferred(schema_id, key, val)?;
        self.sync();
        Ok(())
    }

    pub fn watched_settings(&mut self, schema_id: &str) -> Option<gio::Settings> {
        self.settings(schema_id)
    }
}

impl Drop for SchemaRegistry {
    fn drop(&mut self) {
        self.sync();
    }
}
