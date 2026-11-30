// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::rc::Rc;

use bordeaux_core::{apply_preset, builtin_presets, probe_ram, run_doctor};
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::window::AppCtx;

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- RAM Monitor & Low-Memory Diet ----------------------------------
    let ram_group = adw::PreferencesGroup::builder()
        .title("Memory Footprint")
        .description("Measured live from /proc/pid/smaps_rollup — zero polling daemons or background scripts.")
        .build();
    page.add(&ram_group);

    let shell_row = adw::ActionRow::builder().title("GNOME Shell").build();
    let studio_row = adw::ActionRow::builder().title("Bordeaux Studio").build();
    let refresh_btn = gtk4::Button::builder()
        .icon_name("view-refresh-symbolic")
        .valign(gtk4::Align::Center)
        .tooltip_text("Refresh metrics")
        .build();
    refresh_btn.update_property(&[gtk4::accessible::Property::Label("Refresh metrics")]);
    shell_row.add_suffix(&refresh_btn);

    let low_ram_row = adw::ActionRow::builder()
        .title("Ultra-Low RAM Preset")
        .subtitle("Switches to 1080p wallpaper and disables extra overview/Alt-Tab halos")
        .build();
    let low_ram_btn = gtk4::Button::builder()
        .label("Apply Diet")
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
            let r = probe_ram();
            match r.gnome_shell_pid {
                Some(pid) => {
                    sh.set_subtitle(&format!(
                        "PID {pid} · RSS {:.1} MiB · PSS {:.1} MiB",
                        r.gnome_shell_rss_mb, r.gnome_shell_pss_mb
                    ));
                }
                None => sh.set_subtitle("GNOME Shell process not detected in this session"),
            }
            st.set_subtitle(&format!(
                "RSS {:.1} MiB (exits cleanly when closed)",
                r.self_rss_mb
            ));
        })
    };
    update_ram();

    let upd_c = update_ram.clone();
    refresh_btn.connect_clicked(move |_| upd_c());

    let upd_m = update_ram.clone();
    page.connect_map(move |_| upd_m());

    let ctx_lr = ctx.clone();
    low_ram_btn.connect_clicked(move |_| {
        if let Some(diet) = builtin_presets()
            .into_iter()
            .find(|p| p.name == "Ultra-Low RAM")
        {
            let res = {
                let mut gs = ctx_lr.gs.borrow_mut();
                apply_preset(&ctx_lr.paths, &mut gs, &diet)
            };
            match res {
                Ok(()) => {
                    ctx_lr.trigger_refresh();
                    ctx_lr.notify("Applied Ultra-Low RAM profile");
                }
                Err(e) => ctx_lr.notify(&format!("Failed: {e}")),
            }
        }
    });

    // ---- Doctor Diagnostics ---------------------------------------------
    let doc_group = adw::PreferencesGroup::builder()
        .title("System Diagnostics")
        .build();
    page.add(&doc_group);

    let list = gtk4::ListBox::builder()
        .selection_mode(gtk4::SelectionMode::None)
        .css_classes(["boxed-list"])
        .build();
    for check in run_doctor(&ctx.paths) {
        let row = adw::ActionRow::builder()
            .title(&check.label)
            .subtitle(&check.detail)
            .build();
        let icon = gtk4::Image::from_icon_name(if check.ok {
            "emblem-ok-symbolic"
        } else {
            "dialog-information-symbolic"
        });
        row.add_prefix(&icon);
        list.append(&row);
    }
    doc_group.add(&list);

    page.upcast()
}
