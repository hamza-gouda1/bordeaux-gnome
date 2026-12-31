// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::cell::Cell;
use std::rc::Rc;

use bordeaux_core::{apply_preset, builtin_presets, probe_ram, run_doctor};
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::pages::{action_row, pref_group};
use crate::window::AppCtx;

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    let issues = ctx.setup_issues();
    if !issues.is_empty() {
        let setup = pref_group("Finish setup", None);
        for (title, detail) in issues {
            setup.add(&action_row(title, Some(detail)));
        }
        page.add(&setup);
    }

    // ---- RAM Monitor & Low-Memory Diet ----------------------------------
    let ram_group = pref_group(
        "Memory Footprint",
        Some("Measured live from /proc/pid/smaps_rollup — zero polling daemons or background scripts."),
    );
    page.add(&ram_group);

    let shell_row = action_row("GNOME Shell", Some("Open this page to measure…"));
    shell_row.add_css_class("atelier-numeric");
    let studio_row = action_row("Bordeaux Studio", Some("Open this page to measure…"));
    studio_row.add_css_class("atelier-numeric");
    let refresh_btn = gtk4::Button::builder()
        .icon_name("view-refresh-symbolic")
        .valign(gtk4::Align::Center)
        .tooltip_text("Refresh metrics")
        .build();
    refresh_btn.update_property(&[gtk4::accessible::Property::Label("Refresh metrics")]);
    shell_row.add_suffix(&refresh_btn);

    let low_ram_row = action_row(
        "Ultra-Low RAM Preset",
        Some("Review theme, wallpaper, sound and effects before applying."),
    );
    let low_ram_btn = gtk4::Button::builder()
        .label("Review low-memory preset…")
        .valign(gtk4::Align::Center)
        .build();
    low_ram_row.add_suffix(&low_ram_btn);

    ram_group.add(&shell_row);
    ram_group.add(&studio_row);
    ram_group.add(&low_ram_row);

    let update_ram: Rc<dyn Fn()> = {
        let sh = shell_row.clone();
        let st = studio_row.clone();
        Rc::new(move || {
            let sh_c = sh.clone();
            let st_c = st.clone();
            glib::MainContext::default().spawn_local(async move {
                if let Ok(r) = gio::spawn_blocking(probe_ram).await {
                    match r.gnome_shell_pid {
                        Some(pid) => {
                            sh_c.set_subtitle(&format!(
                                "PID {pid} · RSS {:.1} MiB · PSS {:.1} MiB",
                                r.gnome_shell_rss_mb, r.gnome_shell_pss_mb
                            ));
                        }
                        None => {
                            sh_c.set_subtitle("GNOME Shell process not detected in this session")
                        }
                    }
                    st_c.set_subtitle(&format!(
                        "RSS {:.1} MiB (exits cleanly when closed)",
                        r.self_rss_mb
                    ));
                }
            });
        })
    };

    // ---- Doctor Diagnostics ---------------------------------------------
    let doc_group = pref_group("System Diagnostics", None);
    page.add(&doc_group);

    let list = gtk4::ListBox::builder()
        .selection_mode(gtk4::SelectionMode::None)
        .focusable(false)
        .css_classes(["boxed-list"])
        .build();
    let placeholder_row = action_row(
        "Diagnostics",
        Some("Checking GNOME Shell, extensions, and fonts…"),
    );
    list.append(&placeholder_row);
    doc_group.add(&list);

    let run_checks: Rc<dyn Fn()> = {
        let ctx_d = ctx.clone();
        let list_c = list.clone();
        Rc::new(move || {
            let paths = ctx_d.paths.clone();
            let list_r = list_c.clone();
            glib::MainContext::default().spawn_local(async move {
                if let Ok(checks) = gio::spawn_blocking(move || run_doctor(&paths)).await {
                    while let Some(child) = list_r.first_child() {
                        list_r.remove(&child);
                    }
                    for check in checks {
                        let row = action_row(&check.label, Some(&check.detail));
                        row.add_css_class("atelier-numeric");
                        let icon_name = if check.ok {
                            "emblem-ok-symbolic"
                        } else if check.critical {
                            "dialog-warning-symbolic"
                        } else {
                            "dialog-information-symbolic"
                        };
                        let icon = gtk4::Image::from_icon_name(icon_name);
                        row.add_prefix(&icon);
                        list_r.append(&row);
                    }
                }
            });
        })
    };

    let upd_c = update_ram.clone();
    let chk_c = run_checks.clone();
    refresh_btn.connect_clicked(move |_| {
        upd_c();
        chk_c();
    });

    let upd_m = update_ram.clone();
    let chk_m = run_checks.clone();
    let ran_doctor = Rc::new(Cell::new(false));
    page.connect_map(move |_| {
        upd_m();
        if !ran_doctor.replace(true) {
            chk_m();
        }
    });

    let ctx_lr = ctx.clone();
    low_ram_btn.connect_clicked(move |button| {
        if let Some(preset) = builtin_presets()
            .into_iter()
            .find(|p| p.name == "Ultra-Low RAM")
        {
            request_preset(&ctx_lr, button, &preset);
        }
    });

    page.upcast()
}

pub(super) fn request_preset(
    ctx: &Rc<AppCtx>,
    button: &gtk4::Button,
    preset: &bordeaux_core::StudioPreset,
) {
    let ctx = ctx.clone();
    let preset = preset.clone();
    let review = preset.builtin && preset.name == "Ultra-Low RAM";
    let apply = move || {
        let result = apply_preset(&ctx.paths, &mut ctx.gs.borrow_mut(), &preset);
        ctx.trigger_refresh();
        match result {
            Ok(()) => ctx.notify(&format!("Applied preset '{}'", preset.name)),
            Err(e) => ctx.notify(&format!("Some settings may have changed. {e}")),
        }
    };
    if !review {
        apply();
        return;
    }
    let dialog = adw::AlertDialog::new(
        Some("Apply the low-memory preset?"),
        Some(concat!(
            "This replaces your current appearance.\n\n",
            "• Bordeaux with automatic light and dark switching, 1080p Drape wallpaper and lock screen\n",
            "• Bordeaux folders, pointer and event sounds\n",
            "• Silk motion, tiled seam correction and live readouts\n",
            "• Dock glow at 32% with a 16 px radius\n\n",
            "Liquid effects, shader glow, bevels, app grid and Alt-Tab halos, and the ceremonial clock will turn off."
        )),
    );
    dialog.add_response("cancel", "Cancel");
    dialog.add_response("apply", "Apply preset");
    dialog.set_default_response(Some("cancel"));
    dialog.set_close_response("cancel");
    dialog.connect_response(Some("apply"), move |_, _| apply());
    dialog.present(Some(button));
}
