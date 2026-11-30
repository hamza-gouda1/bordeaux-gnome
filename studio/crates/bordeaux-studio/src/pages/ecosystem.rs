// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::process::Command;
use std::rc::Rc;

use bordeaux_core::gsettings::SOUND_SCHEMA;
use bordeaux_core::{
    cross_app_status, flatpak_css_enabled, install_and_apply_sound, install_cross_apps,
    set_flatpak_css,
};
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::window::AppCtx;

const SOUND_PREVIEWS: &[(&str, &str)] = &[
    ("audio-volume-change", "Volume Detent (Rosewood Tap)"),
    ("message", "Notification Bloom"),
    ("desktop-login", "Session Login Chord"),
    ("complete", "Task Complete"),
    ("screen-capture", "Camera Shutter"),
    ("dialog-warning", "Warning Tone"),
];

fn play_clip_nonblocking(ctx: &AppCtx, clip: &str) {
    let mut path = ctx
        .paths
        .data_dir
        .join(format!("sounds/bordeaux/stereo/{clip}.oga"));
    if !path.is_file() {
        if let Some(repo) = ctx.paths.repo.as_deref() {
            path = repo.join(format!("sounds/bordeaux/stereo/{clip}.oga"));
        }
    }
    if !path.is_file() {
        return;
    }
    let path_str = path.to_string_lossy().into_owned();
    let clip_id = clip.to_string();
    std::thread::spawn(move || {
        for bin in ["pw-play", "paplay"] {
            if let Ok(mut child) = Command::new(bin).arg(&path_str).spawn() {
                let _ = child.wait();
                return;
            }
        }
        if let Ok(mut child) = Command::new("canberra-gtk-play")
            .args(["-i", &clip_id])
            .spawn()
        {
            let _ = child.wait();
        }
    });
}

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- Bordeaux Acoustic Soundscape -----------------------------------
    let sound_group = adw::PreferencesGroup::builder()
        .title("Bordeaux Acoustic Soundscape")
        .description("Damped rosewood, felt, and crystal Freedesktop event sounds.")
        .build();
    page.add(&sound_group);

    let sound_switch = adw::SwitchRow::builder()
        .title("Use Bordeaux sound theme")
        .subtitle("Keeps the tactile volume tick, notification chime, and login chord")
        .build();
    {
        let mut gs = ctx.gs.borrow_mut();
        let active = gs.get_string(SOUND_SCHEMA, "theme-name").as_deref() == Some("bordeaux");
        sound_switch.set_active(active);
    }
    ctx.on_refresh({
        let ctx_r = ctx.clone();
        let switch = sound_switch.clone();
        Rc::new(move || {
            let theme = ctx_r.gs.borrow_mut().get_string(SOUND_SCHEMA, "theme-name");
            switch.set_active(theme.as_deref() == Some("bordeaux"));
        })
    });
    let ctx_s = ctx.clone();
    sound_switch.connect_active_notify(move |r| {
        if ctx_s.is_refreshing() {
            return;
        }
        let mut gs = ctx_s.gs.borrow_mut();
        match install_and_apply_sound(&ctx_s.paths, &mut gs, r.is_active()) {
            Ok(()) => ctx_s.notify(if r.is_active() {
                "Bordeaux soundscape enabled"
            } else {
                "Restored the system sound theme"
            }),
            Err(e) => ctx_s.notify(&format!("Sound error: {e}")),
        }
    });
    sound_group.add(&sound_switch);

    for (clip, label) in SOUND_PREVIEWS {
        let row = adw::ActionRow::builder().title(*label).build();
        let btn = gtk4::Button::builder()
            .icon_name("media-playback-start-symbolic")
            .valign(gtk4::Align::Center)
            .tooltip_text("Preview sound")
            .build();
        let name = format!("Preview {label}");
        btn.update_property(&[gtk4::accessible::Property::Label(&name)]);
        let ctx_p = ctx.clone();
        let clip_name = *clip;
        btn.connect_clicked(move |_| play_clip_nonblocking(&ctx_p, clip_name));
        row.add_suffix(&btn);
        sound_group.add(&row);
    }

    // ---- Cross-App Palettes ---------------------------------------------
    let apps_group = adw::PreferencesGroup::builder()
        .title("Cross-App Atelier Palettes")
        .description("Sync Bordeaux colors across terminals, editors, and Qt/KDE apps.")
        .build();
    page.add(&apps_group);

    let install_apps_btn = gtk4::Button::builder()
        .label("Install All App Themes")
        .css_classes(["suggested-action"])
        .valign(gtk4::Align::Center)
        .build();
    let action_row = adw::ActionRow::builder()
        .title("Terminal, Editor & Qt Themes")
        .subtitle("Ptyxis, Ghostty, Kitty, Alacritty, GtkSourceView 5, qt6ct, Kvantum, VS Code")
        .build();
    action_row.add_suffix(&install_apps_btn);
    apps_group.add(&action_row);

    let app_rows_box = gtk4::Box::builder()
        .orientation(gtk4::Orientation::Vertical)
        .margin_top(6)
        .build();
    apps_group.add(&app_rows_box);

    let refresh_apps: Rc<dyn Fn()> = {
        let ctx_a = ctx.clone();
        let box_c = app_rows_box.clone();
        Rc::new(move || {
            while let Some(ch) = box_c.first_child() {
                box_c.remove(&ch);
            }
            let boxed = gtk4::ListBox::builder()
                .selection_mode(gtk4::SelectionMode::None)
                .css_classes(["boxed-list"])
                .build();
            for item in cross_app_status(&ctx_a.paths) {
                let row = adw::ActionRow::builder()
                    .title(item.name)
                    .subtitle(&item.target)
                    .build();
                let badge = gtk4::Label::builder()
                    .label(if item.installed {
                        "INSTALLED"
                    } else {
                        "MISSING"
                    })
                    .css_classes(["atelier-pill"])
                    .valign(gtk4::Align::Center)
                    .build();
                row.add_suffix(&badge);
                boxed.append(&row);
            }
            box_c.append(&boxed);
        })
    };
    refresh_apps();
    ctx.on_refresh(refresh_apps.clone());

    let ctx_ia = ctx.clone();
    install_apps_btn.connect_clicked(move |_| match install_cross_apps(&ctx_ia.paths) {
        Ok(n) => {
            ctx_ia.trigger_refresh();
            ctx_ia.notify(&format!("Installed {n} app theme files"));
        }
        Err(e) => ctx_ia.notify(&format!("App theme install failed: {e}")),
    });

    // ---- Flatpak & Boot / GDM -------------------------------------------
    let sys_group = adw::PreferencesGroup::builder()
        .title("System Integration")
        .build();
    page.add(&sys_group);

    let flatpak_row = adw::SwitchRow::builder()
        .title("Share GTK 3/4 colors with Flatpak apps")
        .subtitle("Grants read-only Flatpak access to ~/.config/gtk-3.0 and gtk-4.0")
        .active(flatpak_css_enabled())
        .build();
    let ctx_fp = ctx.clone();
    flatpak_row.connect_active_notify(move |r| match set_flatpak_css(r.is_active()) {
        Ok(()) => ctx_fp.notify(if r.is_active() {
            "Flatpak CSS override enabled"
        } else {
            "Flatpak CSS override removed"
        }),
        Err(e) => ctx_fp.notify(&format!("Flatpak error: {e}")),
    });
    sys_group.add(&flatpak_row);

    let boot_row = adw::ActionRow::builder()
        .title("GRUB, Plymouth & GDM Login Theme")
        .subtitle("Installs boot splash and reversible login backdrop, or removes Plymouth logo")
        .build();
    let remove_ply_btn = gtk4::Button::builder()
        .label("Remove Boot Splash")
        .css_classes(["destructive-action"])
        .valign(gtk4::Align::Center)
        .build();
    let boot_btn = gtk4::Button::builder()
        .label("Install Boot & GDM")
        .valign(gtk4::Align::Center)
        .build();
    boot_row.add_suffix(&remove_ply_btn);
    boot_row.add_suffix(&boot_btn);
    let ctx_rp = ctx.clone();
    remove_ply_btn.connect_clicked(move |_| {
        let Some(repo) = ctx_rp.paths.repo.as_deref() else {
            ctx_rp.notify("Repository path not found");
            return;
        };
        let script = repo.join("install-boot.sh");
        match Command::new("pkexec")
            .arg(script)
            .args(["--only", "plymouth", "--remove"])
            .spawn()
        {
            Ok(mut child) => {
                std::thread::spawn(move || {
                    let _ = child.wait();
                });
                ctx_rp.notify("Plymouth boot splash removal launched");
            }
            Err(e) => ctx_rp.notify(&format!("Could not launch pkexec: {e}")),
        }
    });
    let ctx_bt = ctx.clone();
    boot_btn.connect_clicked(move |_| {
        let Some(repo) = ctx_bt.paths.repo.as_deref() else {
            ctx_bt.notify("Repository path not found");
            return;
        };
        let script = repo.join("install-boot.sh");
        match Command::new("pkexec").arg(script).arg("--with-gdm").spawn() {
            Ok(mut child) => {
                std::thread::spawn(move || {
                    let _ = child.wait();
                });
                ctx_bt.notify("Boot/GDM installer launched");
            }
            Err(e) => ctx_bt.notify(&format!("Could not launch pkexec: {e}")),
        }
    });
    sys_group.add(&boot_row);

    page.upcast()
}
