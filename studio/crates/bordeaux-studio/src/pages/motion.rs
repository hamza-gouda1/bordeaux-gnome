// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::rc::Rc;

use bordeaux_core::gsettings::AURA_SCHEMA;
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::window::AppCtx;

const PROFILES: &[&str] = &[
    "liquid", "silk", "spring", "cinema", "atelier", "velvet", "crisp",
];

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- Motion & Seam Snapping -----------------------------------------
    let motion_group = adw::PreferencesGroup::builder()
        .title("Motion & Feel")
        .description("Weighted GNOME Shell easing curves and resize-seam snapping.")
        .build();
    page.add(&motion_group);

    let thick_row = adw::SwitchRow::builder()
        .title("Enable Atelier motion engine")
        .subtitle("Weighted easing for windows, workspaces, Quick Settings, popups, and OSD")
        .build();
    let profile_row = adw::ComboRow::builder()
        .title("Motion profile")
        .model(&gtk4::StringList::new(&[
            "Liquid v3 — Analytical springs (Recommended)",
            "Silk — Fluid & immediate",
            "Quadrifoglio Spring — Tactile overshoot",
            "Grand Tourer Cinema — Measured deceleration",
            "Atelier v1 — Classic balanced",
            "Velvet v1 — Rich & unhurried",
            "Crisp v1 — Brisk focus",
        ]))
        .build();
    let seam_row = adw::SwitchRow::builder()
        .title("Snap tiled resize seams")
        .subtitle("Close 1–12 px gaps left between adjacent tiled windows after resizing")
        .build();
    motion_group.add(&thick_row);
    motion_group.add(&profile_row);
    motion_group.add(&seam_row);

    // ---- Dock Aura -------------------------------------------------------
    let aura_group = adw::PreferencesGroup::builder()
        .title("Dock Aura & Icon Halos")
        .build();
    page.add(&aura_group);

    let aura_enabled = adw::SwitchRow::builder()
        .title("Enable Bordeaux Aura")
        .subtitle("Master switch for the glow, motion, highlights and readouts")
        .build();
    let intensity_row = adw::ActionRow::builder()
        .title("Glow intensity")
        .subtitle("38 matches the calibrated Bordeaux design")
        .build();
    let scale = gtk4::Scale::with_range(gtk4::Orientation::Horizontal, 0.0, 100.0, 1.0);
    scale.set_width_request(210);
    scale.set_draw_value(true);
    scale.set_value_pos(gtk4::PositionType::Left);
    scale.set_valign(gtk4::Align::Center);
    intensity_row.add_suffix(&scale);

    let hover_only = adw::SwitchRow::builder()
        .title("Show glow only on hover")
        .build();
    let blur_row = adw::SpinRow::with_range(0.0, 48.0, 2.0);
    blur_row.set_title("Halo blur radius");
    blur_row.set_subtitle("Logical pixels at 48 px icon size");

    aura_group.add(&aura_enabled);
    aura_group.add(&intensity_row);
    aura_group.add(&hover_only);
    aura_group.add(&blur_row);

    // ---- Atelier Surfaces & Lock Screen ---------------------------------
    let surf_group = adw::PreferencesGroup::builder()
        .title("Surfaces & Lock Screen")
        .description("Disabling App Grid or Alt-Tab aura reduces Shell memory usage.")
        .build();
    page.add(&surf_group);

    let bevel_row = adw::SwitchRow::builder()
        .title("Cairo specular bevels")
        .subtitle("Thin top-edge catchlight on Quick Settings and the OSD")
        .build();
    let readout_row = adw::SwitchRow::builder()
        .title("Live Geist Mono readouts")
        .build();
    let grid_row = adw::SwitchRow::builder()
        .title("Overview App Grid aura (lazy-loaded)")
        .build();
    let alttab_row = adw::SwitchRow::builder()
        .title("Alt-Tab window switcher aura")
        .build();
    let lock_row = adw::SwitchRow::builder()
        .title("Dynamic lock-screen theme")
        .build();
    let serif_row = adw::SwitchRow::builder()
        .title("Ceremonial serif lock clock")
        .subtitle("Georgia, or your system serif")
        .build();

    for r in [
        &bevel_row,
        &readout_row,
        &grid_row,
        &alttab_row,
        &lock_row,
        &serif_row,
    ] {
        surf_group.add(r);
    }

    // ---- Liquid Optics (v3) ---------------------------------------------
    let liquid_group = adw::PreferencesGroup::builder()
        .title("Liquid Optics (v3)")
        .description("Direct-stage GLSL liquid notches, metaball pours, and zero-FBO Shell slabs.")
        .build();
    page.add(&liquid_group);

    let liq_surfaces_row = adw::SwitchRow::builder()
        .title("Liquid Shell surfaces")
        .subtitle("Quick Settings, Calendar, OSD, Dock, Notifications, and Alt-Tab in GLSL liquid")
        .build();
    let liq_notches_row = adw::SwitchRow::builder()
        .title("Liquid top-bar notches")
        .subtitle(
            "Sculpt left, center, and right panel islands (yields center notch to Hippocrene)",
        )
        .build();
    let liq_pour_row = adw::SwitchRow::builder()
        .title("Metaball notch-to-popup pour")
        .subtitle("Pour Quick Settings and Calendar from their top-bar notches")
        .build();
    let liq_ripples_row = adw::SwitchRow::builder()
        .title("Interactive shockwave ripples")
        .subtitle("Specular ripples on notch, Quick Settings, workspace, and OSD events")
        .build();
    let liq_ambient_row = adw::SwitchRow::builder()
        .title("Ambient idle shimmer")
        .subtitle("Gentle idle shimmer; off keeps strict 0 fps at rest")
        .build();
    let liq_intensity_row = adw::ActionRow::builder()
        .title("Liquid optical depth")
        .subtitle("70 balances obsidian wine / frosted porcelain contrast")
        .build();
    let liq_scale = gtk4::Scale::with_range(gtk4::Orientation::Horizontal, 0.0, 100.0, 5.0);
    liq_scale.set_width_request(210);
    liq_scale.set_draw_value(true);
    liq_scale.set_value_pos(gtk4::PositionType::Left);
    liq_scale.set_valign(gtk4::Align::Center);
    liq_intensity_row.add_suffix(&liq_scale);
    let shader_aura_row = adw::SwitchRow::builder()
        .title("Direct-stage SDF icon aura")
        .subtitle("Render dock, App Grid, and Alt-Tab icon halos via GLSL shaders")
        .build();

    liquid_group.add(&liq_surfaces_row);
    liquid_group.add(&liq_notches_row);
    liquid_group.add(&liq_pour_row);
    liquid_group.add(&liq_ripples_row);
    liquid_group.add(&liq_ambient_row);
    liquid_group.add(&liq_intensity_row);
    liquid_group.add(&shader_aura_row);

    let sync_from_gs: Rc<dyn Fn()> = {
        let ctx_r = ctx.clone();
        let thick_c = thick_row.clone();
        let prof_c = profile_row.clone();
        let seam_c = seam_row.clone();
        let aura_c = aura_enabled.clone();
        let scale_c = scale.clone();
        let hover_c = hover_only.clone();
        let blur_c = blur_row.clone();
        let bevel_c = bevel_row.clone();
        let read_c = readout_row.clone();
        let grid_c = grid_row.clone();
        let alt_c = alttab_row.clone();
        let lock_c = lock_row.clone();
        let serif_c = serif_row.clone();
        let liq_surf_c = liq_surfaces_row.clone();
        let liq_notch_c = liq_notches_row.clone();
        let liq_pour_c = liq_pour_row.clone();
        let liq_rip_c = liq_ripples_row.clone();
        let liq_amb_c = liq_ambient_row.clone();
        let liq_scale_c = liq_scale.clone();
        let sh_aura_c = shader_aura_row.clone();
        Rc::new(move || {
            // Each read drops its borrow before the widget is set: setters run the
            // change handlers at once, and those borrow the settings too.
            let flag = |key: &str, default: bool| {
                let mut gs = ctx_r.gs.borrow_mut();
                gs.get_bool(AURA_SCHEMA, key).unwrap_or(default)
            };
            let number = |key: &str, default: i32| {
                let mut gs = ctx_r.gs.borrow_mut();
                f64::from(gs.get_int(AURA_SCHEMA, key).unwrap_or(default))
            };
            let profile = {
                let mut gs = ctx_r.gs.borrow_mut();
                gs.get_string(AURA_SCHEMA, "animation-profile")
            };
            let idx = PROFILES
                .iter()
                .position(|&p| Some(p) == profile.as_deref())
                .unwrap_or(0);
            prof_c.set_selected(idx as u32);
            thick_c.set_active(flag("thick-animations", true));
            seam_c.set_active(flag("fix-tiled-resize-gap", true));
            aura_c.set_active(flag("enabled", true));
            scale_c.set_value(number("intensity", 38));
            hover_c.set_active(flag("only-on-hover", false));
            blur_c.set_value(number("blur-radius", 22));
            bevel_c.set_active(flag("specular-bevels", true));
            read_c.set_active(flag("live-readouts", true));
            grid_c.set_active(flag("app-grid-aura", true));
            alt_c.set_active(flag("alt-tab-aura", true));
            lock_c.set_active(flag("lock-screen-theme", true));
            serif_c.set_active(flag("ceremonial-display", false));
            liq_surf_c.set_active(flag("liquid-surfaces", true));
            liq_notch_c.set_active(flag("liquid-notches", true));
            liq_pour_c.set_active(flag("liquid-pour", true));
            liq_rip_c.set_active(flag("liquid-ripples", true));
            liq_amb_c.set_active(flag("liquid-ambient", false));
            liq_scale_c.set_value(number("liquid-intensity", 70));
            sh_aura_c.set_active(flag("shader-aura", true));
        })
    };

    sync_from_gs();
    ctx.on_refresh(sync_from_gs);

    let bind_bool = |row: &adw::SwitchRow, key: &'static str| {
        let ctx_b = ctx.clone();
        row.connect_active_notify(move |r| {
            if ctx_b.is_refreshing() {
                return;
            }
            let mut gs = ctx_b.gs.borrow_mut();
            let _ = gs.set_bool(AURA_SCHEMA, key, r.is_active());
        });
    };
    bind_bool(&thick_row, "thick-animations");
    bind_bool(&seam_row, "fix-tiled-resize-gap");
    bind_bool(&aura_enabled, "enabled");
    bind_bool(&hover_only, "only-on-hover");
    bind_bool(&bevel_row, "specular-bevels");
    bind_bool(&readout_row, "live-readouts");
    bind_bool(&grid_row, "app-grid-aura");
    bind_bool(&alttab_row, "alt-tab-aura");
    bind_bool(&lock_row, "lock-screen-theme");
    bind_bool(&serif_row, "ceremonial-display");
    bind_bool(&liq_surfaces_row, "liquid-surfaces");
    bind_bool(&liq_notches_row, "liquid-notches");
    bind_bool(&liq_pour_row, "liquid-pour");
    bind_bool(&liq_ripples_row, "liquid-ripples");
    bind_bool(&liq_ambient_row, "liquid-ambient");
    bind_bool(&shader_aura_row, "shader-aura");

    let ctx_lq = ctx.clone();
    liq_scale.connect_value_changed(move |s| {
        if ctx_lq.is_refreshing() {
            return;
        }
        let mut gs = ctx_lq.gs.borrow_mut();
        let _ = gs.set_int(AURA_SCHEMA, "liquid-intensity", s.value().round() as i32);
    });

    let ctx_pr = ctx.clone();
    profile_row.connect_selected_notify(move |r| {
        if ctx_pr.is_refreshing() {
            return;
        }
        if let Some(p) = PROFILES.get(r.selected() as usize) {
            let mut gs = ctx_pr.gs.borrow_mut();
            let _ = gs.set_string(AURA_SCHEMA, "animation-profile", p);
        }
    });

    let ctx_sc = ctx.clone();
    scale.connect_value_changed(move |s| {
        if ctx_sc.is_refreshing() {
            return;
        }
        let mut gs = ctx_sc.gs.borrow_mut();
        let _ = gs.set_int(AURA_SCHEMA, "intensity", s.value().round() as i32);
    });

    let ctx_bl = ctx.clone();
    blur_row.connect_value_notify(move |s| {
        if ctx_bl.is_refreshing() {
            return;
        }
        let mut gs = ctx_bl.gs.borrow_mut();
        let _ = gs.set_int(AURA_SCHEMA, "blur-radius", s.value().round() as i32);
    });

    page.upcast()
}
