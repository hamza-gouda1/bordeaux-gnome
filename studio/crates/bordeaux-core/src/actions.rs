// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::fs;
use std::path::Path;
use std::process::Command;

use gio::prelude::*;
use serde::Serialize;

use crate::gsettings::{
    SchemaRegistry, AURA_SCHEMA, BG_SCHEMA, IFACE_SCHEMA, SCREENSAVER_SCHEMA, SOUND_SCHEMA,
    USER_THEME_SCHEMA,
};
use crate::paths::{atomic_write, Paths};

#[derive(Debug, Clone, Serialize)]
pub struct StatusReport {
    pub installed_variant: String,
    pub color_scheme: String,
    pub shell_theme: String,
    pub gtk_theme: String,
    pub icon_theme: String,
    pub cursor_theme: String,
    pub sound_theme: String,
    pub thick_animations: Option<bool>,
    pub animation_profile: Option<String>,
    pub fix_tiled_resize_gap: Option<bool>,
    pub lock_screen_theme: Option<bool>,
    pub ceremonial_display: Option<bool>,
    pub liquid_surfaces: Option<bool>,
    pub liquid_notches: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RamSnapshot {
    pub gnome_shell_pid: Option<u32>,
    pub gnome_shell_rss_mb: f64,
    pub gnome_shell_pss_mb: f64,
    pub self_rss_mb: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct DoctorCheck {
    pub ok: bool,
    pub critical: bool,
    pub label: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CrossAppItem {
    pub name: &'static str,
    pub installed: bool,
    pub target: String,
}

pub fn normalize_variant(input: &str) -> Result<&'static str, String> {
    match input.trim().to_ascii_lowercase().as_str() {
        "bordeaux" => Ok("Bordeaux"),
        "oxblood-noir" | "oxblood_noir" | "noir" => Ok("Oxblood-Noir"),
        "merlot-day" | "merlot_day" | "merlot" => Ok("Merlot-Day"),
        other => Err(format!("unknown variant: {other}")),
    }
}

fn variant_accent(variant: &str) -> &'static str {
    match variant {
        "Oxblood-Noir" => "#A82A3E",
        "Merlot-Day" => "#7A1C34",
        _ => "#9E2A47",
    }
}

pub fn detect_gtk_theme(paths: &Paths, dark: bool) -> &'static str {
    let candidates: [&str; 3] = if dark {
        ["Yaru-dark", "adw-gtk3-dark", "Adwaita-dark"]
    } else {
        ["Yaru", "adw-gtk3", "Adwaita"]
    };
    let roots = [
        paths.data_dir.join("themes"),
        paths.home_dir.join(".themes"),
        Path::new("/usr/local/share/themes").to_path_buf(),
        Path::new("/usr/share/themes").to_path_buf(),
    ];
    for c in candidates {
        if roots.iter().any(|r| r.join(c).is_dir()) {
            return c;
        }
    }
    candidates[2]
}

fn is_ours_gtk(themes_roots: &[&Path], path: &Path, ver: u8) -> bool {
    let Ok(cur) = fs::read(path) else {
        return !path.exists();
    };
    for root in themes_roots {
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        for ent in entries.flatten() {
            let p = ent.path().join(format!("gtk-{ver}.0/gtk.css"));
            if let Ok(cand) = fs::read(&p) {
                if cand == cur {
                    return true;
                }
            }
        }
    }
    false
}

#[cfg(unix)]
fn strip_world_group_write(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = fs::metadata(path) {
        let mode = meta.permissions().mode();
        if mode & 0o022 != 0 {
            let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode & !0o022));
        }
    }
}

#[cfg(not(unix))]
fn strip_world_group_write(_path: &Path) {}

fn validate_theme_name(theme: &str) -> Result<(), String> {
    if theme.is_empty()
        || theme == "."
        || theme == ".."
        || !theme
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(format!("invalid theme name: {theme}"));
    }
    Ok(())
}

pub fn copy_dir_all(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("mkdir {}: {e}", dst.display()))?;
    strip_world_group_write(dst);
    for entry in fs::read_dir(src).map_err(|e| format!("readdir {}: {e}", src.display()))? {
        let entry = entry.map_err(|e| format!("entry {}: {e}", src.display()))?;
        let ft = entry
            .file_type()
            .map_err(|e| format!("ftype {}: {e}", entry.path().display()))?;
        let target = dst.join(entry.file_name());
        if ft.is_symlink() {
            if target.exists() || fs::symlink_metadata(&target).is_ok() {
                let _ = fs::remove_file(&target);
            }
            let link_target = fs::read_link(entry.path())
                .map_err(|e| format!("readlink {}: {e}", entry.path().display()))?;
            #[cfg(unix)]
            std::os::unix::fs::symlink(&link_target, &target)
                .map_err(|e| format!("symlink {}: {e}", target.display()))?;
        } else if ft.is_dir() {
            copy_dir_all(&entry.path(), &target)?;
        } else if ft.is_file() {
            fs::copy(entry.path(), &target)
                .map_err(|e| format!("copy {}: {e}", target.display()))?;
            strip_world_group_write(&target);
        }
    }
    Ok(())
}

pub fn read_status(paths: &Paths, gs: &mut SchemaRegistry) -> StatusReport {
    let installed_variant = fs::read_to_string(paths.state_dir.join("variant"))
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|_| "unset".to_string());
    StatusReport {
        installed_variant,
        color_scheme: gs
            .get_string(IFACE_SCHEMA, "color-scheme")
            .unwrap_or_else(|| "unavailable".to_string()),
        shell_theme: gs
            .get_string(USER_THEME_SCHEMA, "name")
            .unwrap_or_else(|| "(user-theme unavailable)".to_string()),
        gtk_theme: gs
            .get_string(IFACE_SCHEMA, "gtk-theme")
            .unwrap_or_else(|| "unavailable".to_string()),
        icon_theme: gs
            .get_string(IFACE_SCHEMA, "icon-theme")
            .unwrap_or_else(|| "unavailable".to_string()),
        cursor_theme: gs
            .get_string(IFACE_SCHEMA, "cursor-theme")
            .unwrap_or_else(|| "unavailable".to_string()),
        sound_theme: gs
            .get_string(SOUND_SCHEMA, "theme-name")
            .unwrap_or_else(|| "unavailable".to_string()),
        thick_animations: gs.get_bool(AURA_SCHEMA, "thick-animations"),
        animation_profile: gs.get_string(AURA_SCHEMA, "animation-profile"),
        fix_tiled_resize_gap: gs.get_bool(AURA_SCHEMA, "fix-tiled-resize-gap"),
        lock_screen_theme: gs.get_bool(AURA_SCHEMA, "lock-screen-theme"),
        ceremonial_display: gs.get_bool(AURA_SCHEMA, "ceremonial-display"),
        liquid_surfaces: gs.get_bool(AURA_SCHEMA, "liquid-surfaces"),
        liquid_notches: gs.get_bool(AURA_SCHEMA, "liquid-notches"),
    }
}

pub fn switch_variant(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    input: &str,
) -> Result<&'static str, String> {
    switch_variant_with_options(paths, gs, input, true)
}

pub fn switch_variant_with_options(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    input: &str,
    update_wallpaper: bool,
) -> Result<&'static str, String> {
    let var = normalize_variant(input)?;
    let is_dark = var != "Merlot-Day";
    let scheme = if is_dark {
        "prefer-dark"
    } else {
        "prefer-light"
    };
    let gtk = detect_gtk_theme(paths, is_dark);

    gs.set_string_deferred(IFACE_SCHEMA, "gtk-theme", gtk)?;
    gs.set_string_deferred(IFACE_SCHEMA, "color-scheme", scheme)?;
    if gs.has_key(USER_THEME_SCHEMA, "name") {
        gs.set_string_deferred(USER_THEME_SCHEMA, "name", var)?;
    }
    if is_dark && gs.has_key(AURA_SCHEMA, "dark-variant") {
        gs.set_string_deferred(AURA_SCHEMA, "dark-variant", var)?;
    }
    if gs.has_key(AURA_SCHEMA, "accent") {
        gs.set_string_deferred(AURA_SCHEMA, "accent", variant_accent(var))?;
    }

    let data_themes = paths.data_dir.join("themes");
    let mut theme_roots = Vec::new();
    if let Some(repo) = paths.repo.as_deref() {
        theme_roots.push(repo.join("themes"));
    }
    if data_themes.is_dir() {
        theme_roots.push(data_themes);
    }
    let root_refs: Vec<&Path> = theme_roots.iter().map(Path::new).collect();
    if !root_refs.is_empty() {
        for v in [3u8, 4u8] {
            let Some(src) = root_refs
                .iter()
                .map(|r| r.join(format!("{var}/gtk-{v}.0/gtk.css")))
                .find(|p| p.is_file())
            else {
                continue;
            };
            let dst_dir = paths.config_dir.join(format!("gtk-{v}.0"));
            let dst = dst_dir.join("gtk.css");
            if !dst.is_symlink() && is_ours_gtk(&root_refs, &dst, v) {
                let css = fs::read(&src).map_err(|e| format!("read {}: {e}", src.display()))?;
                atomic_write(&dst, &css)?;
            }
        }
    }

    if update_wallpaper && is_dark {
        let bg = paths.data_dir.join("backgrounds/bordeaux-gnome");
        let bg_file = bg.join(format!("{var}.jpg"));
        if bg_file.is_file() {
            let cur_dark = gs
                .get_string(BG_SCHEMA, "picture-uri-dark")
                .unwrap_or_default();
            let should_update = cur_dark.trim().is_empty()
                || matches!(
                    wallpaper_id_for_uri(&cur_dark, &bg),
                    "drape-4k" | "drape-4k-oxblood"
                );
            if should_update {
                let uri = file_uri(&bg_file);
                gs.set_string_deferred(BG_SCHEMA, "picture-uri-dark", &uri)?;
                if gs.has_key(SCREENSAVER_SCHEMA, "picture-uri") {
                    gs.set_string_deferred(SCREENSAVER_SCHEMA, "picture-uri", &uri)?;
                }
            }
        }
    }

    gs.sync();
    atomic_write(
        &paths.state_dir.join("variant"),
        format!("{}\n", var.to_ascii_lowercase()).as_bytes(),
    )
    .map_err(|e| format!("write variant state: {e}"))?;
    Ok(var)
}

pub fn set_motion(gs: &mut SchemaRegistry, profile: &str) -> Result<String, String> {
    if !gs.has_key(AURA_SCHEMA, "thick-animations") {
        return Err("bordeaux-aura schema is not installed".to_string());
    }
    let norm = profile.trim().to_ascii_lowercase();
    match norm.as_str() {
        "off" => {
            gs.set_bool(AURA_SCHEMA, "thick-animations", false)?;
            Ok("off".to_string())
        }
        "liquid" | "silk" | "spring" | "cinema" | "atelier" | "velvet" | "crisp" => {
            gs.set_bool_deferred(AURA_SCHEMA, "thick-animations", true)?;
            gs.set_string_deferred(AURA_SCHEMA, "animation-profile", &norm)?;
            gs.sync();
            Ok(norm)
        }
        _ => Err(format!(
            "unknown motion profile: {profile} (use liquid, silk, spring, cinema, atelier, velvet, crisp, or off)"
        )),
    }
}

pub fn install_and_apply_icons(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    theme: &str,
) -> Result<(), String> {
    validate_theme_name(theme)?;
    if let Some(repo) = paths.repo.as_deref() {
        let src = repo.join("icons").join(theme);
        if src.is_dir() {
            let dst = paths.data_dir.join("icons").join(theme);
            copy_dir_all(&src, &dst)?;
            let _ = Command::new("gtk-update-icon-cache")
                .args(["-f", "-t"])
                .arg(&dst)
                .status();
        }
    }
    gs.set_string(IFACE_SCHEMA, "icon-theme", theme)
}

pub fn install_and_apply_cursor(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    theme: &str,
) -> Result<(), String> {
    validate_theme_name(theme)?;
    if let Some(repo) = paths.repo.as_deref() {
        let src = repo.join("icons").join(theme);
        if src.is_dir() {
            let dst = paths.data_dir.join("icons").join(theme);
            copy_dir_all(&src, &dst)?;
        }
    }
    gs.set_string(IFACE_SCHEMA, "cursor-theme", theme)
}

pub fn install_and_apply_sound(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    enable: bool,
) -> Result<(), String> {
    let prior_path = paths.state_dir.join("prior-sound");
    if !enable {
        if gs.get_string(SOUND_SCHEMA, "theme-name").as_deref() != Some("bordeaux") {
            return Ok(());
        }
        if let Ok(raw) = fs::read_to_string(&prior_path) {
            let mut prev_theme: Option<String> = None;
            let mut prev_events: Option<bool> = None;
            for line in raw.lines() {
                if let Some(val) = line.strip_prefix("theme=") {
                    prev_theme = Some(val.to_string());
                } else if let Some(val) = line.strip_prefix("event-sounds=") {
                    prev_events = val.parse::<bool>().ok();
                }
            }
            if let Some(theme) = prev_theme.filter(|t| !t.is_empty() && t != "bordeaux") {
                gs.set_string_deferred(SOUND_SCHEMA, "theme-name", &theme)?;
            } else {
                gs.reset_deferred(SOUND_SCHEMA, "theme-name")?;
            }
            if let Some(ev) = prev_events {
                gs.set_bool_deferred(SOUND_SCHEMA, "event-sounds", ev)?;
            } else {
                gs.reset_deferred(SOUND_SCHEMA, "event-sounds")?;
            }
            gs.sync();
            let _ = fs::remove_file(&prior_path);
            return Ok(());
        }
        gs.reset_deferred(SOUND_SCHEMA, "theme-name")?;
        gs.reset_deferred(SOUND_SCHEMA, "event-sounds")?;
        gs.sync();
        return Ok(());
    }
    let cur_theme = gs
        .get_string(SOUND_SCHEMA, "theme-name")
        .unwrap_or_default();
    if !cur_theme.is_empty() && cur_theme != "bordeaux" && !prior_path.exists() {
        let cur_events = gs.get_bool(SOUND_SCHEMA, "event-sounds").unwrap_or(true);
        let _ = atomic_write(
            &prior_path,
            format!("theme={cur_theme}\nevent-sounds={cur_events}\n").as_bytes(),
        );
    }
    if let Some(repo) = paths.repo.as_deref() {
        let src = repo.join("sounds/bordeaux");
        if src.is_dir() {
            let dst = paths.data_dir.join("sounds/bordeaux");
            copy_dir_all(&src, &dst)?;
        }
    }
    gs.set_string_deferred(SOUND_SCHEMA, "theme-name", "bordeaux")?;
    gs.set_bool_deferred(SOUND_SCHEMA, "event-sounds", true)?;
    gs.sync();
    Ok(())
}

struct WallpaperSet {
    /// First id is canonical, the rest are aliases.
    ids: &'static [&'static str],
    light: &'static str,
    dark: &'static str,
    label: &'static str,
}

const DYNAMIC_XML: &str = "bordeaux-24h.xml";
const WALLPAPER_SETS: &[WallpaperSet] = &[
    WallpaperSet {
        ids: &["drape-4k", "drape"],
        light: "Merlot-Day.jpg",
        dark: "Bordeaux.jpg",
        label: "Signature Drape 4K",
    },
    WallpaperSet {
        ids: &["drape-1080p"],
        light: "Merlot-Day-1080p.jpg",
        dark: "Bordeaux-1080p.jpg",
        label: "Signature Drape 1080p (Low RAM)",
    },
    WallpaperSet {
        ids: &["drape-4k-oxblood"],
        light: "Merlot-Day.jpg",
        dark: "Oxblood-Noir.jpg",
        label: "Signature Drape 4K (Oxblood Noir)",
    },
    WallpaperSet {
        ids: &["drape-1080p-oxblood"],
        light: "Merlot-Day-1080p.jpg",
        dark: "Oxblood-Noir-1080p.jpg",
        label: "Signature Drape 1080p (Oxblood Noir)",
    },
    WallpaperSet {
        ids: &["cannocchiale", "cannocchiale-bordeaux"],
        light: "collections/Cannocchiale-Merlot-Day.jpg",
        dark: "collections/Cannocchiale-Bordeaux.jpg",
        label: "Cannocchiale (Bordeaux / Merlot-Day)",
    },
    WallpaperSet {
        ids: &["cannocchiale-oxblood", "cannocchiale-oxblood-noir"],
        light: "collections/Cannocchiale-Merlot-Day.jpg",
        dark: "collections/Cannocchiale-Oxblood-Noir.jpg",
        label: "Cannocchiale (Oxblood Noir)",
    },
    WallpaperSet {
        ids: &["scarpa", "scarpa-bordeaux"],
        light: "collections/Scarpa-Merlot-Day.jpg",
        dark: "collections/Scarpa-Bordeaux.jpg",
        label: "Scarpa (Bordeaux / Merlot-Day)",
    },
    WallpaperSet {
        ids: &["scarpa-oxblood", "scarpa-oxblood-noir"],
        light: "collections/Scarpa-Merlot-Day.jpg",
        dark: "collections/Scarpa-Oxblood-Noir.jpg",
        label: "Scarpa (Oxblood Noir)",
    },
];

/// Use the same source files for Studio previews and the applied pair.
pub fn wallpaper_pair(id: &str) -> Option<(&'static str, &'static str)> {
    WALLPAPER_SETS
        .iter()
        .find(|set| set.ids.contains(&id))
        .map(|set| (set.light, set.dark))
}

fn file_uri(path: &Path) -> String {
    gio::File::for_path(path).uri().to_string()
}

/// The wallpaper id for a `picture-uri-dark` value, or "" when it is not one of our
/// sets. An empty id makes a preset leave the wallpaper alone.
pub fn wallpaper_id_for_uri(uri: &str, bg_dir: &Path) -> &'static str {
    let Some(name) = gio::File::for_uri(uri)
        .path()
        .filter(|p| p.parent() == Some(bg_dir))
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
    else {
        return "";
    };
    if name == DYNAMIC_XML {
        return "dynamic-24h";
    }
    if name == "Merlot-Day.jpg" {
        return "drape-4k";
    }
    if name == "Merlot-Day-1080p.jpg" {
        return "drape-1080p";
    }
    WALLPAPER_SETS
        .iter()
        .find(|w| w.dark.rsplit('/').next() == Some(name.as_str()))
        .map_or("", |w| w.ids[0])
}

fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

pub fn apply_wallpaper(
    paths: &Paths,
    gs: &mut SchemaRegistry,
    spec: &str,
) -> Result<String, String> {
    let repo = paths
        .repo
        .as_deref()
        .ok_or_else(|| "repository path not found".to_string())?;
    let bg_dir = paths.data_dir.join("backgrounds/bordeaux-gnome");
    fs::create_dir_all(&bg_dir).map_err(|e| format!("mkdir {}: {e}", bg_dir.display()))?;
    strip_world_group_write(&bg_dir);

    let norm = spec.trim().to_ascii_lowercase();
    if norm == "dynamic-24h" || norm == "24h" {
        let wdir = repo.join("wallpapers");
        for dir in [&wdir, &wdir.join("dynamic")] {
            for ent in fs::read_dir(dir)
                .map_err(|e| format!("readdir {}: {e}", dir.display()))?
                .flatten()
            {
                let p = ent.path();
                if p.extension().and_then(|e| e.to_str()) == Some("jpg") {
                    if let Some(name) = p.file_name() {
                        let dst = bg_dir.join(name);
                        fs::copy(&p, &dst).map_err(|e| format!("copy {}: {e}", p.display()))?;
                        strip_world_group_write(&dst);
                    }
                }
            }
        }
        let escaped_bg = xml_escape(&bg_dir.to_string_lossy());
        let tmpl = fs::read_to_string(wdir.join("dynamic/bordeaux-24h.xml.tmpl"))
            .map_err(|e| format!("read dynamic template: {e}"))?;
        let rendered = tmpl.replace("${BG_DIR}", &escaped_bg);
        let xml_path = bg_dir.join("bordeaux-24h.xml");
        atomic_write(&xml_path, rendered.as_bytes())?;

        let props_dir = paths.data_dir.join("gnome-background-properties");
        fs::create_dir_all(&props_dir)
            .map_err(|e| format!("mkdir {}: {e}", props_dir.display()))?;
        let prop_tmpl_path = wdir.join("dynamic/bordeaux-24h-properties.xml.tmpl");
        if prop_tmpl_path.is_file() {
            let ptmpl = fs::read_to_string(&prop_tmpl_path)
                .map_err(|e| format!("read properties template: {e}"))?;
            let p_rendered = ptmpl.replace("${BG_DIR}", &escaped_bg);
            atomic_write(&props_dir.join("bordeaux-24h.xml"), p_rendered.as_bytes())?;
        }
        let uri = file_uri(&xml_path);
        gs.set_string_deferred(BG_SCHEMA, "picture-uri", &uri)?;
        gs.set_string_deferred(BG_SCHEMA, "picture-uri-dark", &uri)?;
        if gs.has_key(SCREENSAVER_SCHEMA, "picture-uri") {
            gs.set_string_deferred(SCREENSAVER_SCHEMA, "picture-uri", &uri)?;
        }
        gs.sync();
        return Ok("24-hour dynamic slideshow".to_string());
    }

    let set = WALLPAPER_SETS
        .iter()
        .find(|w| w.ids.contains(&norm.as_str()))
        .ok_or_else(|| format!("unknown wallpaper preset: {spec}"))?;

    let src_l = repo.join("wallpapers").join(set.light);
    let src_d = repo.join("wallpapers").join(set.dark);
    let dst_l = bg_dir.join(src_l.file_name().ok_or("invalid light file")?);
    let dst_d = bg_dir.join(src_d.file_name().ok_or("invalid dark file")?);
    fs::copy(&src_l, &dst_l).map_err(|e| format!("copy {}: {e}", src_l.display()))?;
    strip_world_group_write(&dst_l);
    fs::copy(&src_d, &dst_d).map_err(|e| format!("copy {}: {e}", src_d.display()))?;
    strip_world_group_write(&dst_d);
    let uri_l = file_uri(&dst_l);
    let uri_d = file_uri(&dst_d);
    gs.set_string_deferred(BG_SCHEMA, "picture-uri", &uri_l)?;
    gs.set_string_deferred(BG_SCHEMA, "picture-uri-dark", &uri_d)?;
    if gs.has_key(SCREENSAVER_SCHEMA, "picture-uri") {
        gs.set_string_deferred(SCREENSAVER_SCHEMA, "picture-uri", &uri_d)?;
    }
    gs.sync();
    Ok(set.label.to_string())
}

pub fn cross_app_status(paths: &Paths) -> Vec<CrossAppItem> {
    let items = [
        (
            "Ptyxis",
            paths
                .data_dir
                .join("org.gnome.Ptyxis/palettes/Bordeaux-Adaptive.palette"),
        ),
        ("Ghostty", paths.config_dir.join("ghostty/themes/Bordeaux")),
        ("Kitty", paths.config_dir.join("kitty/themes/Bordeaux.conf")),
        (
            "Alacritty",
            paths.config_dir.join("alacritty/themes/Bordeaux.toml"),
        ),
        (
            "GtkSourceView 5",
            paths.data_dir.join("gtksourceview-5/styles/bordeaux.xml"),
        ),
        ("qt6ct", paths.config_dir.join("qt6ct/colors/Bordeaux.conf")),
        (
            "Kvantum",
            paths
                .config_dir
                .join("Kvantum/Bordeaux-Bordeaux/Bordeaux-Bordeaux.kvconfig"),
        ),
        (
            "VS Code",
            paths
                .home_dir
                .join(".vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0/package.json"),
        ),
        ("Neovim", paths.config_dir.join("nvim/colors/bordeaux.lua")),
        ("Tmux", paths.config_dir.join("tmux/themes/Bordeaux.conf")),
        (
            "Starship",
            paths.config_dir.join("starship/themes/Bordeaux.toml"),
        ),
        (
            "Bat",
            paths
                .config_dir
                .join("bat/themes/Bordeaux-Bordeaux.tmTheme"),
        ),
        ("Fzf", paths.config_dir.join("fzf/themes/Bordeaux.sh")),
        (
            "Chromium",
            paths
                .data_dir
                .join("bordeaux-gnome/chromium/Bordeaux-Atelier/manifest.json"),
        ),
        (
            "Firefox",
            paths.data_dir.join("bordeaux-gnome/firefox/userChrome.css"),
        ),
    ];
    items
        .into_iter()
        .map(|(name, path)| CrossAppItem {
            name,
            installed: path.exists(),
            target: path.display().to_string(),
        })
        .collect()
}

pub fn install_cross_apps(paths: &Paths) -> Result<usize, String> {
    let repo = paths
        .repo
        .as_deref()
        .ok_or_else(|| "repository path not found".to_string())?;
    let apps = repo.join("apps");
    if !apps.is_dir() {
        return Err("apps/ directory missing in repository".to_string());
    }
    let active_var = fs::read_to_string(paths.state_dir.join("variant"))
        .ok()
        .and_then(|raw| normalize_variant(raw.trim()).ok())
        .unwrap_or("Bordeaux");
    let dirs = [
        (
            apps.join("ptyxis"),
            paths.data_dir.join("org.gnome.Ptyxis/palettes"),
            Some("palette"),
        ),
        (
            apps.join("ghostty"),
            paths.config_dir.join("ghostty/themes"),
            None,
        ),
        (
            apps.join("kitty"),
            paths.config_dir.join("kitty/themes"),
            Some("conf"),
        ),
        (
            apps.join("alacritty"),
            paths.config_dir.join("alacritty/themes"),
            Some("toml"),
        ),
        (
            apps.join("gtksourceview-5"),
            paths.data_dir.join("gtksourceview-5/styles"),
            Some("xml"),
        ),
        (
            apps.join("qt6ct"),
            paths.config_dir.join("qt6ct/colors"),
            Some("conf"),
        ),
        (
            apps.join("neovim"),
            paths.config_dir.join("nvim/colors"),
            Some("lua"),
        ),
        (
            apps.join("tmux"),
            paths.config_dir.join("tmux/themes"),
            Some("conf"),
        ),
        (
            apps.join("starship"),
            paths.config_dir.join("starship/themes"),
            Some("toml"),
        ),
        (
            apps.join("bat"),
            paths.config_dir.join("bat/themes"),
            Some("tmTheme"),
        ),
        (
            apps.join("fzf"),
            paths.config_dir.join("fzf/themes"),
            Some("sh"),
        ),
    ];
    let mut copied = 0usize;
    for (src, dst, ext) in dirs {
        if !src.is_dir() {
            continue;
        }
        fs::create_dir_all(&dst).map_err(|e| format!("mkdir {}: {e}", dst.display()))?;
        for ent in fs::read_dir(&src)
            .map_err(|e| format!("readdir {}: {e}", src.display()))?
            .flatten()
        {
            let p = ent.path();
            if !p.is_file() {
                continue;
            }
            if let Some(want) = ext {
                if p.extension().and_then(|s| s.to_str()) != Some(want) {
                    continue;
                }
            }
            if let Some(name) = p.file_name() {
                fs::copy(&p, dst.join(name)).map_err(|e| format!("copy {}: {e}", p.display()))?;
                copied += 1;
            }
        }
    }
    if apps.join("kvantum").is_dir() {
        copy_dir_all(&apps.join("kvantum"), &paths.config_dir.join("Kvantum"))?;
        copied += 1;
    }
    if paths.home_dir.join(".vscode/extensions").is_dir() || paths.config_dir.join("Code").is_dir()
    {
        copy_dir_all(
            &apps.join("vscode"),
            &paths
                .home_dir
                .join(".vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0"),
        )?;
        copied += 1;
    }
    let chromium_src = apps.join("chromium").join(active_var);
    if chromium_src.is_dir() {
        let chromium_dst = paths
            .data_dir
            .join("bordeaux-gnome/chromium/Bordeaux-Atelier");
        if chromium_dst.exists() {
            fs::remove_dir_all(&chromium_dst)
                .map_err(|e| format!("clean {}: {e}", chromium_dst.display()))?;
        }
        copy_dir_all(&chromium_src, &chromium_dst)?;
        copied += 1;
    }
    let firefox_var = apps.join("firefox").join(active_var);
    if firefox_var.is_dir() {
        let ff_dst = paths.data_dir.join("bordeaux-gnome/firefox");
        fs::create_dir_all(&ff_dst).map_err(|e| format!("mkdir {}: {e}", ff_dst.display()))?;
        let user_js = apps.join("firefox/user.js");
        if user_js.is_file() {
            fs::copy(&user_js, ff_dst.join("user.js"))
                .map_err(|e| format!("copy {}: {e}", user_js.display()))?;
            copied += 1;
        }
        let chrome_css = firefox_var.join("userChrome.css");
        if chrome_css.is_file() {
            fs::copy(&chrome_css, ff_dst.join("userChrome.css"))
                .map_err(|e| format!("copy {}: {e}", chrome_css.display()))?;
            copied += 1;
        }
    }
    Ok(copied)
}

pub fn flatpak_available() -> bool {
    Command::new("flatpak")
        .arg("--version")
        .output()
        .is_ok_and(|o| o.status.success())
}

pub fn parse_flatpak_filesystems(text: &str) -> bool {
    let mut has_gtk3 = false;
    let mut has_gtk4 = false;
    for line in text.lines() {
        let Some(rest) = line.strip_prefix("filesystems=") else {
            continue;
        };
        for item in rest.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            if item.starts_with('!') {
                continue;
            }
            let path = item.split(':').next().unwrap_or("");
            if path == "xdg-config/gtk-3.0" {
                has_gtk3 = true;
            } else if path == "xdg-config/gtk-4.0" {
                has_gtk4 = true;
            }
        }
    }
    has_gtk3 && has_gtk4
}

pub fn flatpak_css_enabled() -> bool {
    let Ok(out) = Command::new("flatpak")
        .args(["override", "--user", "--show"])
        .output()
    else {
        return false;
    };
    if !out.status.success() {
        return false;
    }
    parse_flatpak_filesystems(&String::from_utf8_lossy(&out.stdout))
}

pub fn set_flatpak_css(enable: bool) -> Result<(), String> {
    let flag = if enable {
        "--filesystem"
    } else {
        "--nofilesystem"
    };
    for dir in ["xdg-config/gtk-3.0", "xdg-config/gtk-4.0"] {
        let arg = if enable {
            format!("{flag}={dir}:ro")
        } else {
            format!("{flag}={dir}")
        };
        let status = Command::new("flatpak")
            .args(["override", "--user", &arg])
            .status()
            .map_err(|e| format!("flatpak failed: {e}"))?;
        if !status.success() {
            return Err("flatpak override command returned non-zero status".to_string());
        }
    }
    Ok(())
}

pub fn parse_smaps_rollup(text: &str) -> (f64, f64) {
    let mut rss_kb = 0.0f64;
    let mut pss_kb = 0.0f64;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("Rss:") {
            if let Some(kb) = rest
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<f64>().ok())
            {
                rss_kb = kb;
            }
        } else if let Some(rest) = line.strip_prefix("Pss:") {
            if let Some(kb) = rest
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<f64>().ok())
            {
                pss_kb = kb;
            }
        }
    }
    (rss_kb / 1024.0, pss_kb / 1024.0)
}

pub fn probe_ram() -> RamSnapshot {
    let self_rss_mb = fs::read_to_string("/proc/self/smaps_rollup")
        .map(|t| parse_smaps_rollup(&t).0)
        .unwrap_or(0.0);
    let mut gnome_shell_pid = None;
    let mut gnome_shell_rss_mb = 0.0;
    let mut gnome_shell_pss_mb = 0.0;

    if let Ok(entries) = fs::read_dir("/proc") {
        for ent in entries.flatten() {
            let name = ent.file_name();
            let Ok(pid) = name.to_string_lossy().parse::<u32>() else {
                continue;
            };
            let comm_path = ent.path().join("comm");
            if let Ok(comm) = fs::read_to_string(comm_path) {
                if comm.trim() == "gnome-shell" {
                    if let Ok(rollup) = fs::read_to_string(ent.path().join("smaps_rollup")) {
                        let (rss, pss) = parse_smaps_rollup(&rollup);
                        gnome_shell_pid = Some(pid);
                        gnome_shell_rss_mb = rss;
                        gnome_shell_pss_mb = pss;
                        break;
                    }
                }
            }
        }
    }

    RamSnapshot {
        gnome_shell_pid,
        gnome_shell_rss_mb,
        gnome_shell_pss_mb,
        self_rss_mb,
    }
}

fn gtk4_settings_prefers_dark(contents: &str) -> bool {
    let mut in_settings = false;
    let mut prefers_dark = false;
    for raw in contents.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            in_settings = line.eq_ignore_ascii_case("[Settings]");
            continue;
        }
        if !in_settings {
            continue;
        }
        if let Some((key, value)) = line.split_once('=') {
            if key
                .trim()
                .eq_ignore_ascii_case("gtk-application-prefer-dark-theme")
            {
                let val = value.trim();
                prefers_dark = val == "1" || val.eq_ignore_ascii_case("true");
            }
        }
    }
    prefers_dark
}

pub fn run_doctor(paths: &Paths) -> Vec<DoctorCheck> {
    let mut checks = Vec::new();
    let shell_ver = Command::new("gnome-shell")
        .arg("--version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    checks.push(DoctorCheck {
        ok: shell_ver.is_some(),
        critical: false,
        label: "GNOME Shell".to_string(),
        detail: shell_ver.unwrap_or_else(|| "not installed / headless".to_string()),
    });

    for ext in [
        "user-theme@gnome-shell-extensions.gcampax.github.com",
        "blur-my-shell@aunetx",
        "just-perfection-desktop@just-perfection",
        "rounded-window-corners@fxgn",
        "bordeaux-aura@hamza-gouda",
        "focus-keys@hamza-gouda",
    ] {
        let user_dir = paths.data_dir.join("gnome-shell/extensions").join(ext);
        let sys_dir = Path::new("/usr/share/gnome-shell/extensions").join(ext);
        let ext_dir = if user_dir.is_dir() {
            Some(user_dir)
        } else if sys_dir.is_dir() {
            Some(sys_dir)
        } else {
            None
        };
        let present = ext_dir.is_some();
        checks.push(DoctorCheck {
            ok: present,
            critical: false,
            label: ext.to_string(),
            detail: if present {
                "installed".to_string()
            } else {
                "optional / absent".to_string()
            },
        });
        if matches!(ext, "bordeaux-aura@hamza-gouda" | "focus-keys@hamza-gouda") {
            if let Some(dir) = ext_dir {
                let compiled = dir.join("schemas/gschemas.compiled").is_file();
                checks.push(DoctorCheck {
                    ok: compiled,
                    critical: true,
                    label: format!("Schema {ext}"),
                    detail: if compiled {
                        "compiled".to_string()
                    } else {
                        "missing schemas/gschemas.compiled".to_string()
                    },
                });
            }
        }
    }

    if let Ok(out) = Command::new("fc-list").args([":", "family"]).output() {
        let fam = String::from_utf8_lossy(&out.stdout);
        for f in ["Geist", "Geist Mono"] {
            let found = fam.lines().any(|line| {
                line.split(',')
                    .any(|part| part.trim().eq_ignore_ascii_case(f))
            });
            checks.push(DoctorCheck {
                ok: found,
                critical: false,
                label: format!("Font {f}"),
                detail: if found {
                    "installed".to_string()
                } else {
                    "missing (system fallback)".to_string()
                },
            });
        }
    }

    if let Ok(raw) = fs::read_to_string(paths.config_dir.join("gtk-4.0/settings.ini")) {
        if gtk4_settings_prefers_dark(&raw) {
            checks.push(DoctorCheck {
                ok: false,
                critical: false,
                label: "GTK 4 settings.ini".to_string(),
                detail: "gtk-application-prefer-dark-theme emits Adwaita-WARNING; use gsettings color-scheme / AdwStyleManager".to_string(),
            });
        }
    }

    for v in ["Bordeaux", "Oxblood-Noir", "Merlot-Day"] {
        let shadowed = paths
            .home_dir
            .join(".themes")
            .join(v)
            .join("gnome-shell")
            .exists();
        if shadowed {
            checks.push(DoctorCheck {
                ok: false,
                critical: true,
                label: format!("Shadowed ~/.themes/{v}"),
                detail: "older copy overrides ~/.local/share/themes".to_string(),
            });
        }
    }

    checks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_variant() {
        assert_eq!(normalize_variant("bordeaux").unwrap(), "Bordeaux");
        assert_eq!(normalize_variant("noir").unwrap(), "Oxblood-Noir");
        assert_eq!(normalize_variant("Oxblood-Noir").unwrap(), "Oxblood-Noir");
        assert_eq!(normalize_variant("merlot").unwrap(), "Merlot-Day");
        assert!(normalize_variant("unknown").is_err());
    }

    #[test]
    fn test_wallpaper_id_for_uri() {
        let bg = Path::new("/home/a b/.local/share/backgrounds/bordeaux-gnome");
        let id = |name: &str| wallpaper_id_for_uri(&file_uri(&bg.join(name)), bg);
        assert_eq!(id("Bordeaux.jpg"), "drape-4k");
        assert_eq!(id("Oxblood-Noir.jpg"), "drape-4k-oxblood");
        assert_eq!(id("Merlot-Day.jpg"), "drape-4k");
        assert_eq!(id("Bordeaux-1080p.jpg"), "drape-1080p");
        assert_eq!(id("Oxblood-Noir-1080p.jpg"), "drape-1080p-oxblood");
        assert_eq!(id("Scarpa-Oxblood-Noir.jpg"), "scarpa-oxblood");
        assert_eq!(id("bordeaux-24h.xml"), "dynamic-24h");
        assert_eq!(id("holiday.jpg"), "");
        assert_eq!(wallpaper_id_for_uri("file:///tmp/Bordeaux.jpg", bg), "");
        assert_eq!(wallpaper_id_for_uri("", bg), "");
        assert!(file_uri(bg).contains("a%20b"), "URIs must be escaped");
    }

    #[test]
    fn test_parse_smaps_rollup() {
        let sample = "Rss:              245760 kB\nPss:              204800 kB\n";
        let (rss, pss) = parse_smaps_rollup(sample);
        assert!((rss - 240.0).abs() < 0.01);
        assert!((pss - 200.0).abs() < 0.01);
    }

    #[test]
    fn test_parse_flatpak_filesystems() {
        assert!(parse_flatpak_filesystems(
            "[Context]\nfilesystems=xdg-config/gtk-3.0:ro;xdg-config/gtk-4.0:ro;\n"
        ));
        assert!(!parse_flatpak_filesystems(
            "[Context]\nfilesystems=!xdg-config/gtk-3.0;!xdg-config/gtk-4.0;\n"
        ));
        assert!(!parse_flatpak_filesystems(
            "[Context]\nfilesystems=xdg-config/gtk-3.0:ro;!xdg-config/gtk-4.0;\n"
        ));
    }

    #[test]
    fn test_validate_theme_name() {
        assert!(validate_theme_name("Bordeaux-Folders").is_ok());
        assert!(validate_theme_name("../etc").is_err());
        assert!(validate_theme_name("a/b").is_err());
        assert!(validate_theme_name("bad theme").is_err());
        assert!(validate_theme_name("").is_err());
    }

    #[test]
    fn test_cross_app_install_and_status_15_targets() {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
            .expect("repo root");
        let root = std::env::temp_dir().join(format!("bx-apps-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let paths = Paths {
            repo: Some(repo.to_path_buf()),
            data_dir: root.join("share"),
            config_dir: root.join("config"),
            state_dir: root.join("state"),
            home_dir: root.clone(),
        };
        let n = install_cross_apps(&paths).expect("install cross apps");
        assert!(n >= 15);
        let status = cross_app_status(&paths);
        assert_eq!(status.len(), 15);
        for item in status {
            if item.name == "VS Code" {
                continue;
            }
            assert!(item.installed, "missing cross-app target: {}", item.name);
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_paths_extension_dirs_include_xdg_data_dirs() {
        let p = Paths::discover();
        assert!(!p.extension_dirs().is_empty());
    }

    #[test]
    fn test_gtk4_settings_prefers_dark() {
        assert!(gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme=1\n"
        ));
        assert!(gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme = true\n"
        ));
        assert!(gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme = True\n"
        ));
        assert!(!gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme=0\n"
        ));
        assert!(!gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme=false\n"
        ));
        assert!(!gtk4_settings_prefers_dark(
            "[Settings]\n# gtk-application-prefer-dark-theme=1\n"
        ));
        assert!(!gtk4_settings_prefers_dark(
            "[Other]\ngtk-application-prefer-dark-theme=1\n"
        ));
        assert!(!gtk4_settings_prefers_dark(
            "[Settings]\ngtk-theme-name=Yaru-dark\n"
        ));
        assert!(!gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme=1\ngtk-application-prefer-dark-theme=0\n"
        ));
        assert!(gtk4_settings_prefers_dark(
            "[Settings]\ngtk-application-prefer-dark-theme=0\ngtk-application-prefer-dark-theme=true\n"
        ));
        assert!(gtk4_settings_prefers_dark(
            "[Settings]\r\ngtk-application-prefer-dark-theme = True\r\n"
        ));
    }

    #[test]
    fn test_run_doctor_clean_without_legacy_gtk4_prefer_dark() {
        let root = std::env::temp_dir().join(format!("bx-doc-clean-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let paths = Paths {
            repo: None,
            data_dir: root.join("share"),
            config_dir: root.join("config"),
            state_dir: root.join("state"),
            home_dir: root.clone(),
        };
        let absent = run_doctor(&paths);
        assert!(
            !absent.iter().any(|c| c.label == "GTK 4 settings.ini"),
            "missing settings.ini should not emit GTK 4 warning"
        );
        let gtk4 = root.join("config/gtk-4.0");
        fs::create_dir_all(&gtk4).expect("mkdir gtk-4.0");
        fs::write(
            gtk4.join("settings.ini"),
            "[Settings]\ngtk-application-prefer-dark-theme=0\n",
        )
        .expect("write settings.ini");
        let disabled = run_doctor(&paths);
        let _ = fs::remove_dir_all(&root);
        assert!(
            !disabled.iter().any(|c| c.label == "GTK 4 settings.ini"),
            "prefer-dark=0 should not emit GTK 4 warning"
        );
    }

    #[test]
    fn test_run_doctor_flags_legacy_gtk4_prefer_dark() {
        let root = std::env::temp_dir().join(format!("bx-doc-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let gtk4 = root.join("config/gtk-4.0");
        fs::create_dir_all(&gtk4).expect("mkdir gtk-4.0");
        fs::write(
            gtk4.join("settings.ini"),
            "[Settings]\ngtk-application-prefer-dark-theme=1\n",
        )
        .expect("write settings.ini");
        let paths = Paths {
            repo: None,
            data_dir: root.join("share"),
            config_dir: root.join("config"),
            state_dir: root.join("state"),
            home_dir: root.clone(),
        };
        let checks = run_doctor(&paths);
        let _ = fs::remove_dir_all(&root);
        let hit = checks
            .iter()
            .find(|c| c.label == "GTK 4 settings.ini")
            .expect("expected GTK 4 settings.ini warning");
        assert!(!hit.ok);
        assert!(!hit.critical);
        assert!(hit.detail.contains("gtk-application-prefer-dark-theme"));
    }
}
