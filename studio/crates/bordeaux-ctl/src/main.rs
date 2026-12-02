// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::process;

use bordeaux_core::{
    apply_preset, apply_wallpaper, cross_app_status, install_and_apply_cursor,
    install_and_apply_icons, install_cross_apps, list_presets, probe_ram, read_status, run_doctor,
    save_user_preset, set_motion, snapshot_current, switch_variant, Paths, SchemaRegistry,
};
use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(name = "bordeaux-ctl", version, about = "Bordeaux Atelier native CLI")]
struct Cli {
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
}

fn main() {
    let cli = Cli::parse();
    let paths = Paths::discover();
    let mut gs = SchemaRegistry::new(&paths.extension_dirs());

    let res: Result<(), String> = match cli.cmd {
        Cmd::Status => {
            let s = read_status(&paths, &mut gs);
            println!("Bordeaux Atelier Status");
            println!("  installed variant : {}", s.installed_variant);
            println!("  color-scheme      : {}", s.color_scheme);
            println!("  shell theme       : {}", s.shell_theme);
            println!("  gtk theme         : {}", s.gtk_theme);
            println!("  icon theme        : {}", s.icon_theme);
            println!("  cursor theme      : {}", s.cursor_theme);
            println!("  sound theme       : {}", s.sound_theme);
            if let (Some(on), Some(prof)) = (s.thick_animations, s.animation_profile.as_deref()) {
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
            Ok(())
        }
        Cmd::Switch { variant } => switch_variant(&paths, &mut gs, &variant)
            .map(|v| println!("Switched active Bordeaux Atelier variant to {v}")),
        Cmd::Motion { profile } => {
            set_motion(&mut gs, &profile).map(|p| println!("Atelier motion set to {p}"))
        }
        Cmd::Icons { theme } => install_and_apply_icons(&paths, &mut gs, &theme)
            .map(|()| println!("Icon theme set to {theme}")),
        Cmd::Cursor { theme } => install_and_apply_cursor(&paths, &mut gs, &theme)
            .map(|()| println!("Cursor theme set to {theme}")),
        Cmd::Wallpaper { preset } => {
            apply_wallpaper(&paths, &mut gs, &preset).map(|lbl| println!("Wallpaper set to {lbl}"))
        }
        Cmd::Preset { action } => match action {
            PresetCmd::List => {
                for p in list_presets(&paths) {
                    let kind = if p.builtin { "builtin" } else { "saved  " };
                    println!("  [{kind}] {} — {}", p.name, p.description);
                }
                Ok(())
            }
            PresetCmd::Save { name } => {
                let snap = snapshot_current(&paths, &mut gs, &name);
                save_user_preset(&paths, snap)
                    .map(|path| println!("Saved preset '{name}' to {path}"))
            }
            PresetCmd::Apply { name } => {
                let all = list_presets(&paths);
                let found = all
                    .iter()
                    .find(|p| p.name.eq_ignore_ascii_case(&name))
                    .cloned()
                    .ok_or_else(|| format!("preset not found: {name}"));
                match found {
                    Ok(p) => apply_preset(&paths, &mut gs, &p)
                        .map(|()| println!("Applied preset '{}'", p.name)),
                    Err(e) => Err(e),
                }
            }
        },
        Cmd::Apps { action } => match action.as_str() {
            "install" => install_cross_apps(&paths)
                .map(|n| println!("Installed {n} Bordeaux cross-app theme targets.")),
            "status" => {
                for item in cross_app_status(&paths) {
                    let tag = if item.installed {
                        "[installed]"
                    } else {
                        "[missing]  "
                    };
                    println!("  {tag} {:<15} {}", item.name, item.target);
                }
                Ok(())
            }
            other => Err(format!(
                "unknown apps subcommand: {other} (use status or install)"
            )),
        },
        Cmd::Ram => {
            let r = probe_ram();
            match r.gnome_shell_pid {
                Some(pid) => println!(
                    "gnome-shell (pid {pid}): RSS {:.1} MiB | PSS {:.1} MiB | bordeaux-ctl RSS {:.2} MiB",
                    r.gnome_shell_rss_mb, r.gnome_shell_pss_mb, r.self_rss_mb
                ),
                None => println!("gnome-shell not running | bordeaux-ctl RSS {:.2} MiB", r.self_rss_mb),
            }
            Ok(())
        }
        Cmd::Doctor => {
            println!("Bordeaux Atelier Doctor");
            for check in run_doctor(&paths) {
                let tag = if check.ok { "[ok]" } else { "[--]" };
                println!("  {tag} {:<52} {}", check.label, check.detail);
            }
            Ok(())
        }
    };

    if let Err(err) = res {
        eprintln!("error: {err}");
        process::exit(1);
    }
}
