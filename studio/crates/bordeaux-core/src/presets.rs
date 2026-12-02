// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::fs;

use serde::{Deserialize, Serialize};

use crate::actions::{
    apply_wallpaper, install_and_apply_cursor, install_and_apply_icons, install_and_apply_sound,
    read_status, set_motion, switch_variant, wallpaper_id_for_uri,
};
use crate::gsettings::{SchemaRegistry, AURA_SCHEMA, BG_SCHEMA};
use crate::paths::Paths;

fn default_true() -> bool {
    true
}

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
    #[serde(default = "default_true")]
    pub liquid_surfaces: bool,
    #[serde(default = "default_true")]
    pub liquid_notches: bool,
    #[serde(default = "default_true")]
    pub liquid_pour: bool,
    #[serde(default = "default_true")]
    pub liquid_ripples: bool,
    #[serde(default)]
    pub liquid_ambient: bool,
    #[serde(default = "default_liquid_intensity")]
    pub liquid_intensity: i32,
    #[serde(default = "default_true")]
    pub shader_aura: bool,
    #[serde(default)]
    pub builtin: bool,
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

pub fn slugify(name: &str) -> String {
    let mut out = String::new();
    for ch in name.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "custom-preset".to_string()
    } else {
        trimmed
    }
}

pub fn list_presets(paths: &Paths) -> Vec<StudioPreset> {
    let mut list = builtin_presets();
    if let Ok(entries) = fs::read_dir(paths.presets_dir()) {
        let mut custom = Vec::new();
        for ent in entries.flatten() {
            let p = ent.path();
            if p.extension().and_then(|s| s.to_str()) != Some("toml") {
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

pub fn save_user_preset(paths: &Paths, mut preset: StudioPreset) -> Result<String, String> {
    preset.builtin = false;
    let dir = paths.presets_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("mkdir {}: {e}", dir.display()))?;
    let slug = slugify(&preset.name);
    let path = dir.join(format!("{slug}.toml"));
    let body = toml::to_string_pretty(&preset).map_err(|e| format!("serialize TOML: {e}"))?;
    fs::write(&path, body).map_err(|e| format!("write {}: {e}", path.display()))?;
    Ok(path.display().to_string())
}

pub fn delete_user_preset(paths: &Paths, name: &str) -> Result<(), String> {
    let slug = slugify(name);
    let path = paths.presets_dir().join(format!("{slug}.toml"));
    if path.is_file() {
        fs::remove_file(&path).map_err(|e| format!("remove {}: {e}", path.display()))?;
    }
    Ok(())
}

pub fn apply_preset(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    preset: &StudioPreset,
) -> Result<(), String> {
    switch_variant(paths, gs, &preset.variant)?;
    if gs.has_key(AURA_SCHEMA, "enabled") {
        let _ = gs.set_bool(AURA_SCHEMA, "enabled", preset.aura_enabled);
        let _ = gs.set_bool(AURA_SCHEMA, "follow-color-scheme", preset.follow_dark_style);
        let _ = gs.set_string(AURA_SCHEMA, "dark-variant", &preset.dark_variant);
        let _ = gs.set_int(AURA_SCHEMA, "intensity", preset.aura_intensity);
        let _ = gs.set_int(AURA_SCHEMA, "blur-radius", preset.aura_blur);
        let _ = gs.set_bool(AURA_SCHEMA, "specular-bevels", preset.specular_bevels);
        let _ = gs.set_bool(AURA_SCHEMA, "live-readouts", preset.live_readouts);
        let _ = gs.set_bool(AURA_SCHEMA, "app-grid-aura", preset.app_grid_aura);
        let _ = gs.set_bool(AURA_SCHEMA, "alt-tab-aura", preset.alt_tab_aura);
        let _ = gs.set_bool(AURA_SCHEMA, "fix-tiled-resize-gap", preset.fix_tiled_gap);
        let _ = gs.set_bool(AURA_SCHEMA, "lock-screen-theme", preset.lock_screen_theme);
        let _ = gs.set_bool(AURA_SCHEMA, "ceremonial-display", preset.ceremonial_display);
        if gs.has_key(AURA_SCHEMA, "liquid-surfaces") {
            let _ = gs.set_bool(AURA_SCHEMA, "liquid-surfaces", preset.liquid_surfaces);
            let _ = gs.set_bool(AURA_SCHEMA, "liquid-notches", preset.liquid_notches);
            let _ = gs.set_bool(AURA_SCHEMA, "liquid-pour", preset.liquid_pour);
            let _ = gs.set_bool(AURA_SCHEMA, "liquid-ripples", preset.liquid_ripples);
            let _ = gs.set_bool(AURA_SCHEMA, "liquid-ambient", preset.liquid_ambient);
            let _ = gs.set_int(AURA_SCHEMA, "liquid-intensity", preset.liquid_intensity);
            let _ = gs.set_bool(AURA_SCHEMA, "shader-aura", preset.shader_aura);
        }
    }
    if preset.motion_enabled {
        let _ = set_motion(gs, &preset.motion_profile);
    } else {
        let _ = set_motion(gs, "off");
    }
    let _ = install_and_apply_icons(paths, gs, &preset.icon_theme);
    let _ = install_and_apply_cursor(paths, gs, &preset.cursor_theme);
    let _ = install_and_apply_sound(paths, gs, preset.sound_enabled);
    if !preset.wallpaper_id.is_empty() {
        let _ = apply_wallpaper(paths, gs, &preset.wallpaper_id);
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
        assert!(parsed.liquid_surfaces);
        assert!(parsed.liquid_notches);
        assert!(!parsed.liquid_ambient);
        assert_eq!(parsed.liquid_intensity, 70);
        assert!(parsed.shader_aura);
    }
}
