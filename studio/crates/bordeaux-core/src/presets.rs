// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::fs;

use serde::{Deserialize, Serialize};

use crate::actions::{
    apply_wallpaper, install_and_apply_cursor, install_and_apply_icons, install_and_apply_sound,
    read_status, set_motion, switch_variant_with_options, wallpaper_id_for_uri,
};
use crate::gsettings::{SchemaRegistry, AURA_SCHEMA, BG_SCHEMA};
use crate::paths::{atomic_write, Paths};

fn default_liquid_intensity() -> i32 {
    70
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StudioPreset {
    pub name: String,
    pub description: String,
    pub variant: String,
    pub follow_dark_style: bool,
    pub dark_variant: String,
    pub motion_enabled: bool,
    pub motion_profile: String,
    pub fix_tiled_gap: bool,
    pub icon_theme: String,
    pub cursor_theme: String,
    pub sound_enabled: bool,
    pub wallpaper_id: String,
    pub aura_enabled: bool,
    pub aura_intensity: i32,
    pub aura_blur: i32,
    pub specular_bevels: bool,
    pub live_readouts: bool,
    pub app_grid_aura: bool,
    pub alt_tab_aura: bool,
    pub lock_screen_theme: bool,
    pub ceremonial_display: bool,
    #[serde(default)]
    pub liquid_surfaces: bool,
    #[serde(default)]
    pub liquid_notches: bool,
    #[serde(default)]
    pub liquid_pour: bool,
    #[serde(default)]
    pub liquid_ripples: bool,
    #[serde(default)]
    pub liquid_ambient: bool,
    #[serde(default = "default_liquid_intensity")]
    pub liquid_intensity: i32,
    #[serde(default)]
    pub shader_aura: bool,
    #[serde(default)]
    pub builtin: bool,
}

impl StudioPreset {
    pub fn to_toml_pretty(&self) -> Result<String, String> {
        toml::to_string_pretty(self).map_err(|e| format!("serialize TOML: {e}"))
    }
}

pub fn builtin_presets() -> Vec<StudioPreset> {
    vec![
        StudioPreset {
            name: "Atelier v3 — Liquid".to_string(),
            description: "Bordeaux · Liquid springs & top notches · Metaball pours · SDF shader aura".to_string(),
            variant: "Bordeaux".to_string(),
            follow_dark_style: true,
            dark_variant: "Bordeaux".to_string(),
            motion_enabled: true,
            motion_profile: "liquid".to_string(),
            fix_tiled_gap: true,
            icon_theme: "Bordeaux-Folders".to_string(),
            cursor_theme: "Bordeaux-Cursor".to_string(),
            sound_enabled: true,
            wallpaper_id: "drape-4k".to_string(),
            aura_enabled: true,
            aura_intensity: 38,
            aura_blur: 22,
            specular_bevels: true,
            live_readouts: true,
            app_grid_aura: true,
            alt_tab_aura: true,
            lock_screen_theme: true,
            ceremonial_display: true,
            liquid_surfaces: true,
            liquid_notches: true,
            liquid_pour: true,
            liquid_ripples: true,
            liquid_ambient: false,
            liquid_intensity: 70,
            shader_aura: true,
            builtin: true,
        },
        StudioPreset {
            name: "Atelier v2 — Signature".to_string(),
            description: "Bordeaux · Silk motion · Obsidian-Alabaster cursors · Smoked Alcantara icons".to_string(),
            variant: "Bordeaux".to_string(),
            follow_dark_style: true,
            dark_variant: "Bordeaux".to_string(),
            motion_enabled: true,
            motion_profile: "silk".to_string(),
            fix_tiled_gap: true,
            icon_theme: "Bordeaux-Folders".to_string(),
            cursor_theme: "Bordeaux-Cursor".to_string(),
            sound_enabled: true,
            wallpaper_id: "drape-4k".to_string(),
            aura_enabled: true,
            aura_intensity: 38,
            aura_blur: 22,
            specular_bevels: true,
            live_readouts: true,
            app_grid_aura: true,
            alt_tab_aura: true,
            lock_screen_theme: true,
            ceremonial_display: true,
            liquid_surfaces: false,
            liquid_notches: false,
            liquid_pour: false,
            liquid_ripples: false,
            liquid_ambient: false,
            liquid_intensity: 70,
            shader_aura: false,
            builtin: true,
        },
        StudioPreset {
            name: "Atelier v1 — Classic Saved".to_string(),
            description: "Saved v1 setup · Velvet motion · Champagne Vintage cursors · Classic Burgundy folders".to_string(),
            variant: "Bordeaux".to_string(),
            follow_dark_style: true,
            dark_variant: "Bordeaux".to_string(),
            motion_enabled: true,
            motion_profile: "velvet".to_string(),
            fix_tiled_gap: true,
            icon_theme: "Bordeaux-Folders-Classic".to_string(),
            cursor_theme: "Bordeaux-Cursor-Vintage".to_string(),
            sound_enabled: true,
            wallpaper_id: "drape-4k".to_string(),
            aura_enabled: true,
            aura_intensity: 38,
            aura_blur: 22,
            specular_bevels: true,
            live_readouts: true,
            app_grid_aura: true,
            alt_tab_aura: true,
            lock_screen_theme: true,
            ceremonial_display: true,
            liquid_surfaces: false,
            liquid_notches: false,
            liquid_pour: false,
            liquid_ripples: false,
            liquid_ambient: false,
            liquid_intensity: 70,
            shader_aura: false,
            builtin: true,
        },
        StudioPreset {
            name: "Quadrifoglio Dynamic".to_string(),
            description: "Oxblood Noir · Spring motion · Liquid optics · Minimal Graphite icons · Cannocchiale".to_string(),
            variant: "Oxblood-Noir".to_string(),
            follow_dark_style: true,
            dark_variant: "Oxblood-Noir".to_string(),
            motion_enabled: true,
            motion_profile: "spring".to_string(),
            fix_tiled_gap: true,
            icon_theme: "Bordeaux-Minimal".to_string(),
            cursor_theme: "Bordeaux-Cursor-Alabaster".to_string(),
            sound_enabled: true,
            wallpaper_id: "cannocchiale-oxblood".to_string(),
            aura_enabled: true,
            aura_intensity: 44,
            aura_blur: 22,
            specular_bevels: true,
            live_readouts: true,
            app_grid_aura: true,
            alt_tab_aura: true,
            lock_screen_theme: true,
            ceremonial_display: false,
            liquid_surfaces: true,
            liquid_notches: true,
            liquid_pour: true,
            liquid_ripples: true,
            liquid_ambient: false,
            liquid_intensity: 75,
            shader_aura: true,
            builtin: true,
        },
        StudioPreset {
            name: "Ultra-Low RAM".to_string(),
            description: "Lightweight 1080p wallpaper · Thin Silk motion · Shaders & overview halos disabled".to_string(),
            variant: "Bordeaux".to_string(),
            follow_dark_style: true,
            dark_variant: "Bordeaux".to_string(),
            motion_enabled: true,
            motion_profile: "silk".to_string(),
            fix_tiled_gap: true,
            icon_theme: "Bordeaux-Folders".to_string(),
            cursor_theme: "Bordeaux-Cursor".to_string(),
            sound_enabled: true,
            wallpaper_id: "drape-1080p".to_string(),
            aura_enabled: true,
            aura_intensity: 32,
            aura_blur: 16,
            specular_bevels: false,
            live_readouts: true,
            app_grid_aura: false,
            alt_tab_aura: false,
            lock_screen_theme: true,
            ceremonial_display: false,
            liquid_surfaces: false,
            liquid_notches: false,
            liquid_pour: false,
            liquid_ripples: false,
            liquid_ambient: false,
            liquid_intensity: 70,
            shader_aura: false,
            builtin: true,
        },
    ]
}

fn fnv1a_32(s: &str) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for b in s.as_bytes() {
        h ^= u32::from(*b);
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}

pub fn slugify(name: &str) -> String {
    let trimmed_input = name.trim();
    if trimmed_input.is_empty() {
        return "custom-preset".to_string();
    }
    let mut out = String::new();
    for ch in trimmed_input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let ascii_slug = out.trim_matches('-').to_string();
    let has_non_ascii_alnum = trimmed_input
        .chars()
        .any(|c| !c.is_ascii() && c.is_alphanumeric());
    let raw = if !has_non_ascii_alnum {
        if ascii_slug.is_empty() {
            "custom-preset".to_string()
        } else {
            ascii_slug
        }
    } else {
        let hash = fnv1a_32(trimmed_input);
        if ascii_slug.is_empty() {
            format!("preset-{hash:08x}")
        } else {
            let max_stem = 111usize;
            let stem = if ascii_slug.len() > max_stem {
                ascii_slug[..max_stem].trim_end_matches('-')
            } else {
                &ascii_slug
            };
            format!("{stem}-{hash:08x}")
        }
    };
    if raw.len() > 120 {
        raw[..120].trim_end_matches('-').to_string()
    } else {
        raw
    }
}

pub fn list_presets(paths: &Paths) -> Vec<StudioPreset> {
    let mut list = builtin_presets();
    if let Ok(entries) = fs::read_dir(paths.presets_dir()) {
        let mut custom = Vec::new();
        for ent in entries.flatten() {
            let p = ent.path();
            if p.is_symlink() || p.extension().and_then(|s| s.to_str()) != Some("toml") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(mut preset) = toml::from_str::<StudioPreset>(&raw) {
                    preset.builtin = false;
                    custom.push(preset);
                }
            }
        }
        custom.sort_by(|a, b| a.name.cmp(&b.name));
        list.extend(custom);
    }
    list
}

pub fn snapshot_current(paths: &Paths, gs: &mut SchemaRegistry, name: &str) -> StudioPreset {
    let st = read_status(paths, gs);
    let active_variant = if st.shell_theme == "Oxblood-Noir" || st.shell_theme == "Merlot-Day" {
        st.shell_theme.clone()
    } else {
        "Bordeaux".to_string()
    };
    let dark_variant = gs
        .get_string(AURA_SCHEMA, "dark-variant")
        .unwrap_or_else(|| "Bordeaux".to_string());
    let wallpaper_id = wallpaper_id_for_uri(
        &gs.get_string(BG_SCHEMA, "picture-uri-dark")
            .unwrap_or_default(),
        &paths.data_dir.join("backgrounds/bordeaux-gnome"),
    );
    StudioPreset {
        name: name.to_string(),
        description: format!(
            "{active_variant} · {} · {} · {}",
            st.animation_profile.as_deref().unwrap_or("silk"),
            st.cursor_theme,
            st.icon_theme
        ),
        variant: active_variant,
        follow_dark_style: gs
            .get_bool(AURA_SCHEMA, "follow-color-scheme")
            .unwrap_or(true),
        dark_variant,
        motion_enabled: st.thick_animations.unwrap_or(true),
        motion_profile: st.animation_profile.unwrap_or_else(|| "silk".to_string()),
        fix_tiled_gap: st.fix_tiled_resize_gap.unwrap_or(true),
        icon_theme: st.icon_theme,
        cursor_theme: st.cursor_theme,
        sound_enabled: st.sound_theme == "bordeaux",
        wallpaper_id: wallpaper_id.to_string(),
        aura_enabled: gs.get_bool(AURA_SCHEMA, "enabled").unwrap_or(true),
        aura_intensity: gs.get_int(AURA_SCHEMA, "intensity").unwrap_or(38),
        aura_blur: gs.get_int(AURA_SCHEMA, "blur-radius").unwrap_or(22),
        specular_bevels: gs.get_bool(AURA_SCHEMA, "specular-bevels").unwrap_or(true),
        live_readouts: gs.get_bool(AURA_SCHEMA, "live-readouts").unwrap_or(true),
        app_grid_aura: gs.get_bool(AURA_SCHEMA, "app-grid-aura").unwrap_or(true),
        alt_tab_aura: gs.get_bool(AURA_SCHEMA, "alt-tab-aura").unwrap_or(true),
        lock_screen_theme: st.lock_screen_theme.unwrap_or(true),
        ceremonial_display: st.ceremonial_display.unwrap_or(false),
        liquid_surfaces: gs.get_bool(AURA_SCHEMA, "liquid-surfaces").unwrap_or(true),
        liquid_notches: gs.get_bool(AURA_SCHEMA, "liquid-notches").unwrap_or(true),
        liquid_pour: gs.get_bool(AURA_SCHEMA, "liquid-pour").unwrap_or(true),
        liquid_ripples: gs.get_bool(AURA_SCHEMA, "liquid-ripples").unwrap_or(true),
        liquid_ambient: gs.get_bool(AURA_SCHEMA, "liquid-ambient").unwrap_or(false),
        liquid_intensity: gs.get_int(AURA_SCHEMA, "liquid-intensity").unwrap_or(70),
        shader_aura: gs.get_bool(AURA_SCHEMA, "shader-aura").unwrap_or(true),
        builtin: false,
    }
}

fn find_user_preset_file(dir: &std::path::Path, name: &str) -> Option<std::path::PathBuf> {
    if let Ok(entries) = fs::read_dir(dir) {
        for ent in entries.flatten() {
            let p = ent.path();
            if p.is_symlink() || p.extension().and_then(|s| s.to_str()) != Some("toml") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(preset) = toml::from_str::<StudioPreset>(&raw) {
                    if preset.name == name {
                        return Some(p);
                    }
                }
            }
        }
    }
    // Distinct names can share a slug. Only the stored name identifies a replacement.
    None
}

pub fn user_preset_exists(paths: &Paths, name: &str) -> bool {
    find_user_preset_file(&paths.presets_dir(), name.trim()).is_some()
}

pub fn save_user_preset(paths: &Paths, mut preset: StudioPreset) -> Result<String, String> {
    let trimmed = preset.name.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return Err("invalid preset name".to_string());
    }
    preset.name = trimmed.to_string();
    preset.builtin = false;
    let dir = paths.presets_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("mkdir {}: {e}", dir.display()))?;
    let path = if let Some(existing) = find_user_preset_file(&dir, &preset.name) {
        existing
    } else {
        let base = slugify(&preset.name);
        let mut candidate = dir.join(format!("{base}.toml"));
        let mut suffix = 2u32;
        while candidate.exists() || candidate.is_symlink() {
            candidate = dir.join(format!("{base}-{suffix}.toml"));
            suffix += 1;
        }
        candidate
    };
    let body = toml::to_string_pretty(&preset).map_err(|e| format!("serialize TOML: {e}"))?;
    atomic_write(&path, body.as_bytes())?;
    Ok(path.display().to_string())
}

pub fn delete_user_preset(paths: &Paths, name: &str) -> Result<(), String> {
    let dir = paths.presets_dir();
    let Some(path) = find_user_preset_file(&dir, name) else {
        return Err(format!("preset not found: {name}"));
    };
    fs::remove_file(&path).map_err(|e| format!("remove {}: {e}", path.display()))
}

pub fn apply_preset(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    preset: &StudioPreset,
) -> Result<(), String> {
    switch_variant_with_options(paths, gs, &preset.variant, false)?;
    if gs.has_key(AURA_SCHEMA, "enabled") {
        gs.set_bool_deferred(AURA_SCHEMA, "enabled", preset.aura_enabled)?;
        gs.set_bool_deferred(AURA_SCHEMA, "follow-color-scheme", preset.follow_dark_style)?;
        gs.set_string_deferred(AURA_SCHEMA, "dark-variant", &preset.dark_variant)?;
        gs.set_int_deferred(AURA_SCHEMA, "intensity", preset.aura_intensity)?;
        gs.set_int_deferred(AURA_SCHEMA, "blur-radius", preset.aura_blur)?;
        gs.set_bool_deferred(AURA_SCHEMA, "specular-bevels", preset.specular_bevels)?;
        gs.set_bool_deferred(AURA_SCHEMA, "live-readouts", preset.live_readouts)?;
        gs.set_bool_deferred(AURA_SCHEMA, "app-grid-aura", preset.app_grid_aura)?;
        gs.set_bool_deferred(AURA_SCHEMA, "alt-tab-aura", preset.alt_tab_aura)?;
        gs.set_bool_deferred(AURA_SCHEMA, "fix-tiled-resize-gap", preset.fix_tiled_gap)?;
        gs.set_bool_deferred(AURA_SCHEMA, "lock-screen-theme", preset.lock_screen_theme)?;
        gs.set_bool_deferred(AURA_SCHEMA, "ceremonial-display", preset.ceremonial_display)?;
        if gs.has_key(AURA_SCHEMA, "liquid-surfaces") {
            gs.set_bool_deferred(AURA_SCHEMA, "liquid-surfaces", preset.liquid_surfaces)?;
            gs.set_bool_deferred(AURA_SCHEMA, "liquid-notches", preset.liquid_notches)?;
            gs.set_bool_deferred(AURA_SCHEMA, "liquid-pour", preset.liquid_pour)?;
            gs.set_bool_deferred(AURA_SCHEMA, "liquid-ripples", preset.liquid_ripples)?;
            gs.set_bool_deferred(AURA_SCHEMA, "liquid-ambient", preset.liquid_ambient)?;
            gs.set_int_deferred(AURA_SCHEMA, "liquid-intensity", preset.liquid_intensity)?;
            gs.set_bool_deferred(AURA_SCHEMA, "shader-aura", preset.shader_aura)?;
        }
        gs.sync();
    }
    if gs.has_key(AURA_SCHEMA, "thick-animations") {
        if preset.motion_enabled {
            set_motion(gs, &preset.motion_profile)?;
        } else {
            set_motion(gs, "off")?;
        }
    }
    install_and_apply_icons(paths, gs, &preset.icon_theme)?;
    install_and_apply_cursor(paths, gs, &preset.cursor_theme)?;
    install_and_apply_sound(paths, gs, preset.sound_enabled)?;
    if !preset.wallpaper_id.is_empty() {
        apply_wallpaper(paths, gs, &preset.wallpaper_id)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_preset_toml_roundtrip() {
        let orig = builtin_presets().remove(0);
        let raw = toml::to_string_pretty(&orig).expect("serialize");
        let parsed: StudioPreset = toml::from_str(&raw).expect("parse");
        assert_eq!(orig, parsed);
    }

    #[test]
    fn test_slugify() {
        assert_eq!(slugify("My Custom Setup 2026!"), "my-custom-setup-2026");
        assert_eq!(slugify("   "), "custom-preset");
        assert_ne!(slugify("إعداد بوردو"), slugify("تخصيص آخر"));
        assert!(slugify("إعداد بوردو").starts_with("preset-"));
    }

    #[test]
    fn test_legacy_v2_preset_deserializes() {
        let legacy = r#"
name = "Saved v2"
description = "Legacy snapshot"
variant = "Bordeaux"
follow_dark_style = true
dark_variant = "Bordeaux"
motion_enabled = true
motion_profile = "silk"
fix_tiled_gap = true
icon_theme = "Bordeaux-Folders"
cursor_theme = "Bordeaux-Cursor"
sound_enabled = true
wallpaper_id = "drape-4k"
aura_enabled = true
aura_intensity = 38
aura_blur = 22
specular_bevels = true
live_readouts = true
app_grid_aura = true
alt_tab_aura = true
lock_screen_theme = true
ceremonial_display = false
"#;
        let parsed: StudioPreset = toml::from_str(legacy).expect("parse legacy v2");
        assert!(!parsed.liquid_surfaces);
        assert!(!parsed.liquid_notches);
        assert!(!parsed.liquid_pour);
        assert!(!parsed.liquid_ripples);
        assert!(!parsed.shader_aura);
        assert!(!parsed.liquid_ambient);
        assert_eq!(parsed.liquid_intensity, 70);
    }

    #[test]
    fn test_preset_crud_validation_and_symlinks() {
        let root = std::env::temp_dir().join(format!("bx-preset-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let paths = Paths {
            repo: None,
            data_dir: root.join("share"),
            config_dir: root.join("config"),
            state_dir: root.join("state"),
            home_dir: root.clone(),
        };
        let mut bad = builtin_presets().remove(0);
        bad.name = "   ".to_string();
        assert!(save_user_preset(&paths, bad.clone()).is_err());
        bad.name = "Bad\nName".to_string();
        assert!(save_user_preset(&paths, bad).is_err());

        let long_name = "a".repeat(220);
        assert!(slugify(&long_name).len() <= 120);

        let mut custom = builtin_presets().remove(0);
        custom.name = "My Saved Setup".to_string();
        let saved = save_user_preset(&paths, custom).expect("save custom");
        assert!(std::path::Path::new(&saved).is_file());
        #[cfg(unix)]
        {
            let link = paths.presets_dir().join("ignored-link.toml");
            let _ = std::os::unix::fs::symlink(&saved, &link);
        }
        assert!(user_preset_exists(&paths, " My Saved Setup "));
        assert!(!user_preset_exists(&paths, "my-saved-setup"));
        let mut other = builtin_presets().remove(0);
        other.name = "my-saved-setup".into();
        let second = save_user_preset(&paths, other).expect("save distinct name");
        assert_ne!(second, saved);
        let listed = list_presets(&paths);
        assert_eq!(
            listed.iter().filter(|p| p.name == "My Saved Setup").count(),
            1
        );
        delete_user_preset(&paths, "My Saved Setup").expect("delete custom");
        assert!(!std::path::Path::new(&saved).exists());
        let _ = fs::remove_dir_all(&root);
    }
}
