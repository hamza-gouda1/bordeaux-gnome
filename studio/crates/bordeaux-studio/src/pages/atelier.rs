// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::rc::Rc;

use bordeaux_core::gsettings::AURA_SCHEMA;
use bordeaux_core::{
    delete_user_preset, list_presets, read_status, save_user_preset, snapshot_current,
    switch_variant,
};
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::pages::{action_row, pref_group};
use crate::window::AppCtx;

struct VariantCardSpec {
    id: &'static str,
    title: &'static str,
    subtitle: &'static str,
    bg: &'static str,
    accent: &'static str,
    gold: &'static str,
    desktop: &'static [u8],
}

const VARIANTS: &[VariantCardSpec] = &[
    VariantCardSpec {
        id: "Bordeaux",
        title: "Bordeaux",
        subtitle: "Quiet Wine",
        bg: "#201A1D",
        accent: "#9E2A47",
        gold: "#D2B88E",
        desktop: include_bytes!("../../../../data/previews/bordeaux.jpg"),
    },
    VariantCardSpec {
        id: "Oxblood-Noir",
        title: "Oxblood Noir",
        subtitle: "Carbon Oxblood",
        bg: "#1A191C",
        accent: "#A82A3E",
        gold: "#CEAA78",
        desktop: include_bytes!("../../../../data/previews/oxblood-noir.jpg"),
    },
    VariantCardSpec {
        id: "Merlot-Day",
        title: "Merlot Day",
        subtitle: "Ivory Merlot",
        bg: "#F8F4EE",
        accent: "#7A1C34",
        gold: "#936E38",
        desktop: include_bytes!("../../../../data/previews/merlot-day.jpg"),
    },
];

fn parse_hex_rgb(hex: &str) -> (f64, f64, f64) {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&h[0..2], 16),
            u8::from_str_radix(&h[2..4], 16),
            u8::from_str_radix(&h[4..6], 16),
        ) {
            return (
                f64::from(r) / 255.0,
                f64::from(g) / 255.0,
                f64::from(b) / 255.0,
            );
        }
    }
    (0.5, 0.5, 0.5)
}

fn color_dot(hex: &str) -> gtk4::DrawingArea {
    let (r, g, b) = parse_hex_rgb(hex);
    let dot = gtk4::DrawingArea::builder()
        .content_width(16)
        .content_height(16)
        .focus_on_click(false)
        .css_classes(["swatch-dot"])
        .valign(gtk4::Align::Center)
        .build();
    dot.set_draw_func(move |_area, cr, w, h| {
        let radius = (f64::from(w.min(h)) * 0.5 - 1.0).max(1.0);
        cr.arc(
            f64::from(w) * 0.5,
            f64::from(h) * 0.5,
            radius,
            0.0,
            std::f64::consts::TAU,
        );
        cr.set_source_rgb(r, g, b);
        let _ = cr.fill();
    });
    dot
}

fn desktop_preview(variant: &VariantCardSpec) -> Option<gtk4::Box> {
    let preview =
        gtk4::gdk_pixbuf::Pixbuf::from_read(std::io::Cursor::new(variant.desktop)).ok()?;
    let area = gtk4::DrawingArea::builder()
        .content_width(144)
        .content_height(90)
        .focus_on_click(false)
        .build();
    area.set_draw_func(move |_, cr, width, height| {
        let scale = (f64::from(width) / f64::from(preview.width()))
            .min(f64::from(height) / f64::from(preview.height()));
        cr.translate(
            (f64::from(width) - f64::from(preview.width()) * scale) / 2.0,
            0.0,
        );
        cr.scale(scale, scale);
        cr.set_source_pixbuf(&preview, 0.0, 0.0);
        let _ = cr.paint();
    });
    let frame = gtk4::Box::builder()
        .halign(gtk4::Align::Center)
        .overflow(gtk4::Overflow::Hidden)
        .css_classes(["thumb-frame"])
        .build();
    frame.append(&area);
    Some(frame)
}

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- Variant Gallery -------------------------------------------------
    let var_group = pref_group(
        "Active Variant",
        Some("Choose a theme for GNOME and supported apps. Changes take effect immediately."),
    );
    page.add(&var_group);

    let cards_box = gtk4::FlowBox::builder()
        .selection_mode(gtk4::SelectionMode::None)
        .min_children_per_line(1)
        .max_children_per_line(3)
        .column_spacing(6)
        .row_spacing(6)
        .homogeneous(true)
        .margin_top(4)
        .margin_bottom(4)
        .build();

    let card_buttons: Rc<std::cell::RefCell<Vec<(&'static str, gtk4::Button)>>> =
        Rc::new(std::cell::RefCell::new(Vec::new()));

    for v in VARIANTS {
        let btn = gtk4::Button::builder()
            .css_classes(["flat", "atelier-card", "variant-card"])
            .build();
        let inner = gtk4::Box::builder()
            .orientation(gtk4::Orientation::Vertical)
            .spacing(8)
            .build();

        let swatches = gtk4::Box::builder()
            .orientation(gtk4::Orientation::Horizontal)
            .spacing(6)
            .build();
        swatches.append(&color_dot(v.bg));
        swatches.append(&color_dot(v.accent));
        swatches.append(&color_dot(v.gold));

        let title = gtk4::Label::builder()
            .label(v.title)
            .xalign(0.0)
            .css_classes(["title-4"])
            .build();
        let sub = gtk4::Label::builder()
            .label(v.subtitle)
            .xalign(0.0)
            .css_classes(["dim-label", "caption"])
            .build();

        if let Some(preview) = desktop_preview(v) {
            inner.append(&preview);
        }
        inner.append(&swatches);
        inner.append(&title);
        inner.append(&sub);
        btn.set_child(Some(&inner));

        let ctx_c = ctx.clone();
        let vid = v.id;
        btn.connect_clicked(move |_| {
            let res = {
                let mut gs = ctx_c.gs.borrow_mut();
                switch_variant(&ctx_c.paths, &mut gs, vid)
            };
            match res {
                Ok(applied) => {
                    ctx_c.trigger_refresh();
                    ctx_c.notify(&format!("Switched active variant to {applied}"));
                }
                Err(e) => ctx_c.notify(&format!("Switch failed: {e}")),
            }
        });

        let card = gtk4::FlowBoxChild::builder()
            .focusable(false)
            .child(&btn)
            .build();
        cards_box.insert(&card, -1);
        card_buttons.borrow_mut().push((v.id, btn));
    }
    var_group.add(&cards_box);

    // ---- Light & Dark Following -----------------------------------------
    let follow_group = pref_group("Automatic switching", None);
    page.add(&follow_group);

    let follow_row = adw::SwitchRow::builder()
        .title("Follow system Dark Style")
        .subtitle("Swap automatically between Merlot Day (light) and your chosen dark variant")
        .build();
    follow_group.add(&follow_row);

    let dark_choices = ["Bordeaux", "Oxblood-Noir"];
    let dark_row = adw::ComboRow::builder()
        .title("Dark variant")
        .model(&gtk4::StringList::new(&[
            "Bordeaux (Quiet Wine)",
            "Oxblood Noir",
        ]))
        .build();
    follow_group.add(&dark_row);

    {
        let mut gs = ctx.gs.borrow_mut();
        follow_row.set_active(
            gs.get_bool(AURA_SCHEMA, "follow-color-scheme")
                .unwrap_or(true),
        );
        let cur_dark = gs
            .get_string(AURA_SCHEMA, "dark-variant")
            .unwrap_or_else(|| "Bordeaux".into());
        dark_row.set_selected(if cur_dark == "Oxblood-Noir" { 1 } else { 0 });
    }

    ctx.on_refresh({
        let ctx_r = ctx.clone();
        let follow = follow_row.clone();
        let dark = dark_row.clone();
        Rc::new(move || {
            // Read first: setting the rows runs handlers that borrow the settings.
            let (on, variant) = {
                let mut gs = ctx_r.gs.borrow_mut();
                (
                    gs.get_bool(AURA_SCHEMA, "follow-color-scheme")
                        .unwrap_or(true),
                    gs.get_string(AURA_SCHEMA, "dark-variant"),
                )
            };
            follow.set_active(on);
            dark.set_selected(u32::from(variant.as_deref() == Some("Oxblood-Noir")));
        })
    });

    let ctx_f = ctx.clone();
    follow_row.connect_active_notify(move |row| {
        if ctx_f.is_refreshing() {
            return;
        }
        let mut gs = ctx_f.gs.borrow_mut();
        if let Err(e) = gs.set_bool(AURA_SCHEMA, "follow-color-scheme", row.is_active()) {
            ctx_f.notify(&e);
        }
    });

    let ctx_d = ctx.clone();
    dark_row.connect_selected_notify(move |row| {
        if ctx_d.is_refreshing() {
            return;
        }
        let idx = row.selected() as usize;
        if let Some(choice) = dark_choices.get(idx) {
            let mut gs = ctx_d.gs.borrow_mut();
            if let Err(e) = gs.set_string(AURA_SCHEMA, "dark-variant", choice) {
                ctx_d.notify(&e);
            }
        }
    });

    // ---- Saved & Built-in Studio Presets ---------------------------------
    let preset_group = pref_group(
        "Studio Presets",
        Some(
            "Switch between Atelier v3, v2, your saved v1 Classic setup, or your custom snapshots.",
        ),
    );
    page.add(&preset_group);

    let save_entry = adw::EntryRow::builder()
        .title("Snapshot name")
        .text("My Atelier Setup")
        .build();
    let save_btn = gtk4::Button::builder()
        .label("Save Current Setup")
        .css_classes(["suggested-action"])
        .valign(gtk4::Align::Center)
        .build();
    save_entry.add_suffix(&save_btn);
    preset_group.add(&save_entry);

    let preset_list = gtk4::Box::builder()
        .orientation(gtk4::Orientation::Vertical)
        .spacing(6)
        .margin_top(8)
        .build();
    preset_group.add(&preset_list);

    let rebuild_presets: Rc<dyn Fn()> = {
        let ctx_p = ctx.clone();
        let list_box = preset_list.clone();
        let cards_ref = card_buttons.clone();
        Rc::new(move || {
            let st = {
                let mut gs = ctx_p.gs.borrow_mut();
                read_status(&ctx_p.paths, &mut gs)
            };
            for (vid, btn) in cards_ref.borrow().iter() {
                if st.shell_theme == *vid {
                    btn.add_css_class("active");
                } else {
                    btn.remove_css_class("active");
                }
            }
            while let Some(child) = list_box.first_child() {
                list_box.remove(&child);
            }
            let boxed = gtk4::ListBox::builder()
                .selection_mode(gtk4::SelectionMode::None)
                .focusable(false)
                .css_classes(["boxed-list"])
                .build();
            for p in list_presets(&ctx_p.paths) {
                let row = action_row(&p.name, Some(&p.description));
                row.add_css_class("atelier-numeric");
                let badge = gtk4::Label::builder()
                    .label(if p.builtin { "BUILTIN" } else { "SAVED" })
                    .css_classes(["atelier-pill"])
                    .valign(gtk4::Align::Center)
                    .build();
                let apply_btn = gtk4::Button::builder()
                    .label("Apply")
                    .valign(gtk4::Align::Center)
                    .build();
                let apply_label = format!("Apply preset {}", p.name);
                apply_btn.update_property(&[gtk4::accessible::Property::Label(&apply_label)]);
                row.add_suffix(&badge);
                row.add_suffix(&apply_btn);

                let ctx_ap = ctx_p.clone();
                let preset_clone = p.clone();
                apply_btn.connect_clicked(move |button| {
                    super::doctor::request_preset(&ctx_ap, button, &preset_clone);
                });

                if !p.builtin {
                    let del_btn = gtk4::Button::builder()
                        .icon_name("user-trash-symbolic")
                        .css_classes(["flat", "destructive-action"])
                        .valign(gtk4::Align::Center)
                        .tooltip_text("Delete preset")
                        .build();
                    let del_name = format!("Delete preset {}", p.name);
                    del_btn.update_property(&[gtk4::accessible::Property::Label(&del_name)]);
                    let ctx_del = ctx_p.clone();
                    let pname = p.name.clone();
                    del_btn.connect_clicked(move |_| {
                        if let Err(e) = delete_user_preset(&ctx_del.paths, &pname) {
                            ctx_del.notify(&e);
                        } else {
                            ctx_del.trigger_refresh();
                            ctx_del.notify(&format!("Removed preset '{pname}'"));
                        }
                    });
                    row.add_suffix(&del_btn);
                }

                boxed.append(&row);
            }
            list_box.append(&boxed);
        })
    };

    rebuild_presets();
    ctx.on_refresh(rebuild_presets.clone());

    let ctx_s = ctx.clone();
    let entry_c = save_entry.clone();
    let trigger_save: Rc<dyn Fn()> = Rc::new(move || {
        let name = entry_c.text().trim().to_string();
        if name.is_empty() {
            ctx_s.notify("Enter a preset name first");
            return;
        }
        let snap = {
            let mut gs = ctx_s.gs.borrow_mut();
            snapshot_current(&ctx_s.paths, &mut gs, &name)
        };
        let existing = bordeaux_core::presets::user_preset_exists(&ctx_s.paths, &name);
        let ctx = ctx_s.clone();
        let save = move || match save_user_preset(&ctx.paths, snap.clone()) {
            Ok(_) => {
                ctx.trigger_refresh();
                ctx.notify(&format!("Saved current setup as '{}'", snap.name));
            }
            Err(e) => ctx.notify(&format!("Save failed: {e}")),
        };
        if !existing {
            save();
            return;
        }
        let dialog = adw::AlertDialog::new(
            Some("Replace saved preset?"),
            Some(&format!("Replacing “{name}” will discard its previous settings. To keep both, cancel and choose another name.")),
        );
        dialog.set_body_use_markup(false);
        dialog.add_response("cancel", "Cancel");
        dialog.add_response("replace", "Replace");
        dialog.set_response_appearance("replace", adw::ResponseAppearance::Destructive);
        dialog.set_close_response("cancel");
        dialog.set_default_response(Some("cancel"));
        dialog.connect_response(Some("replace"), move |_, _| save());
        dialog.present(Some(&entry_c));
    });
    let save_from_btn = trigger_save.clone();
    save_btn.connect_clicked(move |_| save_from_btn());
    save_entry.connect_entry_activated(move |_| trigger_save());

    page.upcast()
}
