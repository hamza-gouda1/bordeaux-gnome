// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::cell::Cell;
use std::process::Command;
use std::rc::Rc;

use bordeaux_core::gsettings::SOUND_SCHEMA;
use bordeaux_core::{
    cross_app_status, flatpak_available, flatpak_css_enabled, install_and_apply_sound,
    install_cross_apps, set_flatpak_css,
};
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::pages::{action_row, pref_group, switch_row};
use crate::window::AppCtx;

const SOUND_PREVIEWS: &[(&str, &str)] = &[
    ("audio-volume-change", "Volume Detent (Rosewood Tap)"),
    ("message", "Notification Bloom"),
    ("desktop-login", "Session Login Chord"),
    ("complete", "Task Complete"),
    ("screen-capture", "Camera Shutter"),
    ("dialog-warning", "Warning Tone"),
];

fn play_clip_nonblocking(ctx: &Rc<AppCtx>, clip: &str) {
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
        ctx.notify(&format!("Audio clip missing: {clip}.oga"));
        return;
    }
    let path_str = path.to_string_lossy().into_owned();
    let ctx_c = ctx.clone();
    glib::MainContext::default().spawn_local(async move {
        let res = gio::spawn_blocking(move || -> Result<(), String> {
            for bin in ["pw-play", "paplay"] {
                if let Ok(status) = Command::new(bin).arg(&path_str).status() {
                    if status.success() {
                        return Ok(());
                    }
                }
            }
            if let Ok(status) = Command::new("canberra-gtk-play")
                .args(["-f", &path_str])
                .status()
            {
                if status.success() {
                    return Ok(());
                }
            }
            Err("No working audio playback helper (pw-play, paplay, or canberra-gtk-play)".into())
        })
        .await;
        if let Ok(Err(msg)) = res {
            ctx_c.notify(&msg);
        }
    });
}

fn run_pkexec_script(
    ctx: &Rc<AppCtx>,
    btn: &gtk4::Button,
    args: &'static [&'static str],
    ok_msg: &'static str,
) {
    let Some(repo) = ctx.paths.repo.as_deref() else {
        ctx.notify("Repository path not found");
        return;
    };
    let script = repo.join("install-boot.sh");
    if !script.is_file() {
        ctx.notify("install-boot.sh not found in repository");
        return;
    }
    btn.set_sensitive(false);
    let btn_c = btn.clone();
    let ctx_c = ctx.clone();
    glib::MainContext::default().spawn_local(async move {
        let res =
            gio::spawn_blocking(move || Command::new("pkexec").arg(script).args(args).output())
                .await;
        btn_c.set_sensitive(true);
        match res {
            Ok(Ok(out)) if out.status.success() => ctx_c.notify(ok_msg),
            Ok(Ok(out)) => {
                let code = out.status.code().unwrap_or(-1);
                if code == 126 {
                    ctx_c.notify("Authentication cancelled");
                } else {
                    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    let detail = if stderr.is_empty() {
                        format!("exit status {code}")
                    } else {
                        stderr
                    };
                    ctx_c.notify(&format!("Boot/GDM task failed: {detail}"));
                }
            }
            Ok(Err(e)) => ctx_c.notify(&format!("Could not launch pkexec: {e}")),
            Err(_) => ctx_c.notify("Boot/GDM background task failed"),
        }
    });
}

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- Bordeaux Acoustic Soundscape -----------------------------------
    let sound_group = pref_group(
        "Bordeaux Acoustic Soundscape",
        Some("Damped rosewood, felt, and crystal Freedesktop event sounds."),
    );
    page.add(&sound_group);

    let sound_switch = switch_row(
        "Use Bordeaux sound theme",
        Some("Keeps the tactile volume tick, notification chime, and login chord"),
    );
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
        let want = r.is_active();
        let res = {
            let mut gs = ctx_s.gs.borrow_mut();
            install_and_apply_sound(&ctx_s.paths, &mut gs, want)
        };
        match res {
            Ok(()) => ctx_s.notify(if want {
                "Bordeaux soundscape enabled"
            } else {
                "Restored the previous sound theme"
            }),
            Err(e) => ctx_s.notify(&format!("Sound error: {e}")),
        }
    });
    sound_group.add(&sound_switch);

    for (clip, label) in SOUND_PREVIEWS {
        let row = action_row(label, None);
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
    let apps_group = pref_group(
        "Cross-App Atelier Palettes",
        Some("Sync Bordeaux colors across terminals, editors, and Qt/KDE apps."),
    );
    page.add(&apps_group);

    let install_apps_btn = gtk4::Button::builder()
        .label("Install All App Themes")
        .css_classes(["suggested-action"])
        .valign(gtk4::Align::Center)
        .build();
    let apps_action_row = action_row(
        "Terminal, Editor & Qt Themes",
        Some("Terminals, editors, Qt/Kvantum, and browsers (15 targets)"),
    );
    apps_action_row.add_css_class("atelier-numeric");
    apps_action_row.add_suffix(&install_apps_btn);
    apps_group.add(&apps_action_row);

    let apps_status_row = action_row("Cross-app target status", Some("Checking targets…"));
    apps_status_row.add_css_class("atelier-numeric");
    let apps_count_pill = gtk4::Label::builder()
        .label("0/15")
        .css_classes(["atelier-pill"])
        .valign(gtk4::Align::Center)
        .build();
    let disclosure_btn = gtk4::ToggleButton::builder()
        .icon_name("pan-end-symbolic")
        .css_classes(["flat", "circular", "disclosure-toggle"])
        .valign(gtk4::Align::Center)
        .tooltip_text("Show installed app targets")
        .build();
    disclosure_btn.update_property(&[gtk4::accessible::Property::Label(
        "Show installed app targets",
    )]);
    apps_status_row.add_suffix(&apps_count_pill);
    apps_status_row.add_suffix(&disclosure_btn);
    apps_status_row.set_activatable_widget(Some(&disclosure_btn));
    apps_status_row.set_focusable(true);
    apps_group.add(&apps_status_row);

    let app_rows_box = gtk4::Box::builder()
        .orientation(gtk4::Orientation::Vertical)
        .margin_top(6)
        .build();
    let app_rows_revealer = gtk4::Revealer::builder()
        .transition_type(gtk4::RevealerTransitionType::SlideDown)
        .transition_duration(220)
        .reveal_child(false)
        .child(&app_rows_box)
        .build();
    disclosure_btn.connect_toggled({
        let revealer = app_rows_revealer.clone();
        move |btn| {
            let expanded = btn.is_active();
            revealer.set_reveal_child(expanded);
            let label = if expanded {
                "Hide installed app targets"
            } else {
                "Show installed app targets"
            };
            btn.set_tooltip_text(Some(label));
            btn.update_property(&[gtk4::accessible::Property::Label(label)]);
        }
    });
    apps_group.add(&app_rows_revealer);

    let refresh_apps: Rc<dyn Fn()> = {
        let ctx_a = ctx.clone();
        let box_c = app_rows_box.clone();
        let status_c = apps_status_row.clone();
        let pill_c = apps_count_pill.clone();
        Rc::new(move || {
            while let Some(ch) = box_c.first_child() {
                box_c.remove(&ch);
            }
            let items = cross_app_status(&ctx_a.paths);
            let total = items.len();
            let installed = items.iter().filter(|item| item.installed).count();
            status_c.set_subtitle(&format!("{installed} of {total} installed"));
            pill_c.set_label(&format!("{installed}/{total}"));
            let boxed = gtk4::ListBox::builder()
                .selection_mode(gtk4::SelectionMode::None)
                .focusable(false)
                .css_classes(["boxed-list"])
                .build();
            for item in items {
                let row = action_row(item.name, Some(&item.target));
                row.add_css_class("atelier-numeric");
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
    let sys_group = pref_group("System Integration", None);
    page.add(&sys_group);

    let flatpak_row = switch_row(
        "Share GTK 3/4 colors with Flatpak apps",
        Some("Checking Flatpak overrides…"),
    );
    flatpak_row.set_sensitive(false);
    let updating_flatpak = Rc::new(Cell::new(false));
    {
        let row_c = flatpak_row.clone();
        let guard = updating_flatpak.clone();
        glib::MainContext::default().spawn_local(async move {
            let res = gio::spawn_blocking(|| (flatpak_available(), flatpak_css_enabled())).await;
            if let Ok((avail, enabled)) = res {
                guard.set(true);
                row_c.set_active(avail && enabled);
                guard.set(false);
                row_c.set_sensitive(avail);
                if avail {
                    row_c.set_subtitle(
                        "Grants read-only Flatpak access to ~/.config/gtk-3.0 and gtk-4.0",
                    );
                } else {
                    row_c.set_subtitle("Flatpak is not installed on this system");
                }
            }
        });
    }
    let ctx_fp = ctx.clone();
    let guard_fp = updating_flatpak.clone();
    flatpak_row.connect_active_notify(move |r| {
        if guard_fp.get() || ctx_fp.is_refreshing() {
            return;
        }
        let want = r.is_active();
        let row_c = r.clone();
        let ctx_c = ctx_fp.clone();
        let guard_c = guard_fp.clone();
        row_c.set_sensitive(false);
        glib::MainContext::default().spawn_local(async move {
            let res = gio::spawn_blocking(move || set_flatpak_css(want)).await;
            row_c.set_sensitive(true);
            match res {
                Ok(Ok(())) => ctx_c.notify(if want {
                    "Flatpak CSS override enabled"
                } else {
                    "Flatpak CSS override removed"
                }),
                Ok(Err(e)) => {
                    guard_c.set(true);
                    row_c.set_active(!want);
                    guard_c.set(false);
                    ctx_c.notify(&format!("Flatpak error: {e}"));
                }
                Err(_) => {
                    guard_c.set(true);
                    row_c.set_active(!want);
                    guard_c.set(false);
                    ctx_c.notify("Flatpak background task failed");
                }
            }
        });
    });
    sys_group.add(&flatpak_row);

    let boot_row = action_row(
        "GRUB, Plymouth & GDM Login Theme",
        Some("Installs boot splash and reversible login backdrop, or removes Plymouth logo"),
    );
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
    remove_ply_btn.connect_clicked(move |btn| {
        run_pkexec_script(
            &ctx_rp,
            btn,
            &["--only", "plymouth", "--remove"],
            "Plymouth boot splash removed",
        );
    });
    let ctx_bt = ctx.clone();
    boot_btn.connect_clicked(move |btn| {
        run_pkexec_script(
            &ctx_bt,
            btn,
            &["--with-gdm"],
            "Boot and GDM theme installed",
        );
    });
    sys_group.add(&boot_row);

    page.upcast()
}
