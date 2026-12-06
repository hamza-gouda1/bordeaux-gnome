// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::process;

use bordeaux_core::presets::slugify;
use bordeaux_core::{
    apply_preset, apply_wallpaper, cross_app_status, delete_user_preset, error_json,
    install_and_apply_cursor, install_and_apply_icons, install_cross_apps, list_presets, probe_ram,
    read_status, run_doctor, save_user_preset, set_motion, snapshot_current, switch_variant,
    to_json_pretty, Paths, SchemaRegistry, StudioPreset,
};
use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(name = "bordeaux-ctl", version, about = "Bordeaux Atelier native CLI")]
struct Cli {
    /// Emit machine-readable JSON output where supported
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Show active variant, themes, sound, and motion state
    Status,
    /// Switch active variant live (bordeaux, oxblood-noir, merlot-day)
    Switch { variant: String },
    /// Switch motion profile live (liquid, silk, spring, cinema, atelier, velvet, crisp, off)
    Motion { profile: String },
    /// Install & apply icon theme (e.g. Bordeaux-Folders, Bordeaux-Minimal)
    Icons { theme: String },
    /// Install & apply cursor theme (e.g. Bordeaux-Cursor, Bordeaux-Cursor-Alabaster)
    Cursor { theme: String },
    /// Apply wallpaper preset (drape-4k, drape-1080p, cannocchiale, scarpa, dynamic-24h)
    Wallpaper { preset: String },
    /// Manage saved Studio presets
    Preset {
        #[command(subcommand)]
        action: PresetCmd,
    },
    /// Install or inspect cross-app Atelier palettes
    Apps {
        #[arg(default_value = "status")]
        action: String,
    },
    /// Measure GNOME Shell and CLI memory usage directly via /proc
    Ram,
    /// Check GNOME Shell, extensions, fonts, and shadows
    Doctor,
}

#[derive(Subcommand)]
enum PresetCmd {
    List,
    Save { name: String },
    Apply { name: String },
    Show { name: String },
    Delete { name: String },
}

fn find_preset<'a>(presets: &'a [StudioPreset], query: &str) -> Option<&'a StudioPreset> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return None;
    }
    let q_slug = slugify(trimmed);
    let q_lower = trimmed.to_ascii_lowercase();
    presets
        .iter()
        .find(|p| p.name.eq_ignore_ascii_case(trimmed))
        .or_else(|| presets.iter().find(|p| slugify(&p.name) == q_slug))
        .or_else(|| {
            presets
                .iter()
                .find(|p| p.name.to_ascii_lowercase().starts_with(&q_lower))
        })
}

fn main() {
    let cli = Cli::parse();
    let json = cli.json;
    if let Err(err) = run(cli) {
        if json {
            eprintln!("{}", error_json(&err));
        } else {
            eprintln!("error: {err}");
        }
        process::exit(1);
    }
}

fn run(cli: Cli) -> Result<(), String> {
    let paths = Paths::discover();
    let mut gs = SchemaRegistry::new(&paths.extension_dirs());

    match cli.cmd {
        Cmd::Status => {
            let s = read_status(&paths, &mut gs);
            if cli.json {
                println!("{}", to_json_pretty(&s)?);
            } else {
                println!("Bordeaux Atelier Status");
                println!("  installed variant : {}", s.installed_variant);
                println!("  color-scheme      : {}", s.color_scheme);
                println!("  shell theme       : {}", s.shell_theme);
                println!("  gtk theme         : {}", s.gtk_theme);
                println!("  icon theme        : {}", s.icon_theme);
                println!("  cursor theme      : {}", s.cursor_theme);
                println!("  sound theme       : {}", s.sound_theme);
                if let (Some(on), Some(prof)) = (s.thick_animations, s.animation_profile.as_deref())
                {
                    println!("  thick animations  : {on} ({prof})");
                }
                if let Some(gap) = s.fix_tiled_resize_gap {
                    println!("  resize seam snap  : {gap}");
                }
                if let (Some(lk), Some(ce)) = (s.lock_screen_theme, s.ceremonial_display) {
                    println!("  lock screen       : {lk} (ceremonial: {ce})");
                }
                if let (Some(ls), Some(ln)) = (s.liquid_surfaces, s.liquid_notches) {
                    println!("  liquid optics     : {ls} (notches: {ln})");
                }
            }
            Ok(())
        }
        Cmd::Switch { variant } => {
            let v = switch_variant(&paths, &mut gs, &variant)?;
            println!("Switched active Bordeaux Atelier variant to {v}");
            Ok(())
        }
        Cmd::Motion { profile } => {
            let p = set_motion(&mut gs, &profile)?;
            println!("Atelier motion set to {p}");
            Ok(())
        }
        Cmd::Icons { theme } => {
            install_and_apply_icons(&paths, &mut gs, &theme)?;
            println!("Icon theme set to {theme}");
            Ok(())
        }
        Cmd::Cursor { theme } => {
            install_and_apply_cursor(&paths, &mut gs, &theme)?;
            println!("Cursor theme set to {theme}");
            Ok(())
        }
        Cmd::Wallpaper { preset } => {
            let lbl = apply_wallpaper(&paths, &mut gs, &preset)?;
            println!("Wallpaper set to {lbl}");
            Ok(())
        }
        Cmd::Preset { action } => match action {
            PresetCmd::List => {
                let all = list_presets(&paths);
                if cli.json {
                    println!("{}", to_json_pretty(&all)?);
                } else {
                    for p in all {
                        let kind = if p.builtin { "builtin" } else { "saved  " };
                        println!("  [{kind}] {} — {}", p.name, p.description);
                    }
                }
                Ok(())
            }
            PresetCmd::Save { name } => {
                let snap = snapshot_current(&paths, &mut gs, &name);
                let path = save_user_preset(&paths, snap)?;
                println!("Saved preset '{name}' to {path}");
                Ok(())
            }
            PresetCmd::Apply { name } => {
                let all = list_presets(&paths);
                let p = find_preset(&all, &name)
                    .cloned()
                    .ok_or_else(|| format!("preset not found: {name}"))?;
                apply_preset(&paths, &mut gs, &p)?;
                println!("Applied preset '{}'", p.name);
                Ok(())
            }
            PresetCmd::Show { name } => {
                let all = list_presets(&paths);
                let p =
                    find_preset(&all, &name).ok_or_else(|| format!("preset not found: {name}"))?;
                if cli.json {
                    println!("{}", to_json_pretty(p)?);
                } else {
                    print!("{}", p.to_toml_pretty()?);
                }
                Ok(())
            }
            PresetCmd::Delete { name } => {
                let all = list_presets(&paths);
                if let Some(p) = find_preset(&all, &name) {
                    if p.builtin {
                        return Err(format!("cannot delete built-in preset '{}'", p.name));
                    }
                    delete_user_preset(&paths, &p.name)?;
                    println!("Deleted preset '{}'", p.name);
                    Ok(())
                } else {
                    delete_user_preset(&paths, &name)
                }
            }
        },
        Cmd::Apps { action } => match action.as_str() {
            "install" => {
                let n = install_cross_apps(&paths)?;
                println!("Installed {n} Bordeaux cross-app theme targets.");
                Ok(())
            }
            "status" => {
                let items = cross_app_status(&paths);
                if cli.json {
                    println!("{}", to_json_pretty(&items)?);
                } else {
                    for item in items {
                        let tag = if item.installed {
                            "[installed]"
                        } else {
                            "[missing]  "
                        };
                        println!("  {tag} {:<15} {}", item.name, item.target);
                    }
                }
                Ok(())
            }
            other => Err(format!(
                "unknown apps subcommand: {other} (use status or install)"
            )),
        },
        Cmd::Ram => {
            let r = probe_ram();
            if cli.json {
                println!("{}", to_json_pretty(&r)?);
            } else {
                match r.gnome_shell_pid {
                    Some(pid) => println!(
                        "gnome-shell (pid {pid}): RSS {:.1} MiB | PSS {:.1} MiB | bordeaux-ctl RSS {:.2} MiB",
                        r.gnome_shell_rss_mb, r.gnome_shell_pss_mb, r.self_rss_mb
                    ),
                    None => println!(
                        "gnome-shell not running | bordeaux-ctl RSS {:.2} MiB",
                        r.self_rss_mb
                    ),
                }
            }
            Ok(())
        }
        Cmd::Doctor => {
            let checks = run_doctor(&paths);
            let has_critical_fail = checks.iter().any(|c| c.critical && !c.ok);
            if cli.json {
                println!("{}", to_json_pretty(&checks)?);
            } else {
                println!("Bordeaux Atelier Doctor");
                for check in &checks {
                    let tag = if check.ok {
                        "[ok]"
                    } else if check.critical {
                        "[!!]"
                    } else {
                        "[--]"
                    };
                    println!("  {tag} {:<52} {}", check.label, check.detail);
                }
            }
            if has_critical_fail {
                Err("doctor detected critical configuration issues".to_string())
            } else {
                Ok(())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::find_preset;
    use bordeaux_core::presets::builtin_presets;

    #[test]
    fn test_find_preset_empty_and_prefix() {
        let all = builtin_presets();
        assert!(find_preset(&all, "").is_none());
        assert!(find_preset(&all, "   ").is_none());
        assert_eq!(
            find_preset(&all, "Atelier v3").map(|p| p.name.as_str()),
            Some("Atelier v3 — Liquid")
        );
        assert_eq!(
            find_preset(&all, "ultra-low-ram").map(|p| p.name.as_str()),
            Some("Ultra-Low RAM")
        );
    }
}
