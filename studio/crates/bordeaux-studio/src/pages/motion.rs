// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::rc::Rc;

use bordeaux_core::gsettings::AURA_SCHEMA;
use gtk4::gdk;
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::pages::{action_row, pref_group, switch_row};
use crate::window::AppCtx;

const PROFILES: &[&str] = &[
    "liquid", "silk", "spring", "cinema", "atelier", "velvet", "crisp",
];
const THEME_MODES: &[&str] = &["auto", "dark", "light"];

fn format_hex(rgba: &gdk::RGBA) -> String {
    let ch = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!(
        "#{:02X}{:02X}{:02X}",
        ch(rgba.red()),
        ch(rgba.green()),
        ch(rgba.blue())
    )
}

// Mirror the standard popup timings in Aura's motionLogic.js. Replaying the
// sample never opens a real Shell menu or writes a desktop setting.
fn popup_motion(profile: &str) -> (u32, adw::Easing, f64, f64) {
    use adw::Easing::*;
    match profile {
        "liquid" => (210, EaseOutBack, 0.96, 8.0),
        "spring" => (230, EaseOutBack, 0.95, 10.0),
        "cinema" => (270, EaseOutQuint, 0.94, 12.0),
        "atelier" => (310, EaseOutExpo, 0.93, 16.0),
        "velvet" => (400, EaseOutExpo, 0.91, 20.0),
        "crisp" => (220, EaseOutExpo, 0.95, 10.0),
        _ => (195, EaseOutQuart, 0.965, 8.0),
    }
}

fn motion_preview(profile: &adw::ComboRow) -> adw::ActionRow {
    let row = action_row("Menu preview", None);
    let preview = gtk4::DrawingArea::builder()
        .content_width(96)
        .content_height(64)
        .focus_on_click(false)
        .valign(gtk4::Align::Center)
        .build();
    let replay = gtk4::Button::builder()
        .icon_name("media-playback-start-symbolic")
        .tooltip_text("Replay the selected motion profile")
        .valign(gtk4::Align::Center)
        .build();
    replay.update_property(&[gtk4::accessible::Property::Label("Replay menu preview")]);
    row.add_suffix(&preview);
    row.add_suffix(&replay);

    let frame = Rc::new(std::cell::Cell::new((1.0_f64, 1.0_f64, 0.0_f64)));
    let state = frame.clone();
    preview.set_draw_func(move |area, cr, width, _| {
        let (progress, scale, slide) = state.get();
        let ink = area.color();
        cr.translate(f64::from(width) / 2.0, 12.0 - slide * (1.0 - progress));
        let zoom = scale + (1.0 - scale) * progress;
        cr.scale(zoom, zoom);
        let line = |x, y, length, weight, opacity: f64| {
            cr.set_source_rgba(
                ink.red().into(),
                ink.green().into(),
                ink.blue().into(),
                opacity * progress.clamp(0.0, 1.0),
            );
            cr.set_line_cap(gtk4::cairo::LineCap::Round);
            cr.set_line_width(weight);
            cr.move_to(x, y);
            cr.rel_line_to(length, 0.0);
            let _ = cr.stroke();
        };
        line(-22.0, 20.0, 44.0, 42.0, 0.10);
        line(-29.0, 10.0, 56.0, 4.0, 0.85);
        line(-29.0, 20.0, 38.0, 4.0, 0.52);
        line(-29.0, 30.0, 46.0, 4.0, 0.52);
    });

    let frame_click = frame.clone();
    let weak = preview.downgrade();
    let target = adw::CallbackAnimationTarget::new(move |value| {
        let (_, scale, slide) = frame.get();
        frame.set((value, scale, slide));
        if let Some(area) = weak.upgrade() {
            area.queue_draw();
        }
    });
    let animation = adw::TimedAnimation::new(&preview, 0.0, 1.0, 210, target);
    let profile = profile.clone();
    replay.connect_clicked(move |_| {
        let name = PROFILES
            .get(profile.selected() as usize)
            .copied()
            .unwrap_or("silk");
        let (ms, easing, scale, slide) = popup_motion(name);
        animation.reset();
        frame_click.set((0.0, scale, slide));
        animation.set_duration(ms);
        animation.set_easing(easing);
        animation.play();
    });
    let settings = preview.settings();
    settings
        .bind_property("gtk-enable-animations", &replay, "sensitive")
        .sync_create()
        .build();
    row
}

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- Motion & Seam Snapping -----------------------------------------
    let motion_group = pref_group(
        "Motion & Feel",
        Some("Weighted GNOME Shell easing curves and resize-seam snapping."),
    );
    page.add(&motion_group);

    let thick_row = switch_row(
        "Enable Atelier motion engine",
        Some("Weighted easing for windows, workspaces, Quick Settings, popups, and OSD"),
    );
    let profile_row = adw::ComboRow::builder()
        .use_markup(false)
        .model(&gtk4::StringList::new(&[
            "Liquid v3 — Analytical springs",
            "Silk — Fluid & immediate",
            "Quadrifoglio Spring — Tactile overshoot",
            "Grand Tourer Cinema — Measured deceleration",
            "Atelier v1 — Classic balanced",
            "Velvet v1 — Rich & unhurried",
            "Crisp v1 — Brisk focus",
        ]))
        .build();
    profile_row.set_title("Motion profile");
    profile_row.set_use_subtitle(true);
    let seam_row = switch_row(
        "Snap tiled resize seams",
        Some("Close 1–12 px gaps left between adjacent tiled windows after resizing"),
    );
    seam_row.add_css_class("atelier-numeric");
    motion_group.add(&thick_row);
    motion_group.add(&profile_row);
    motion_group.add(&motion_preview(&profile_row));
    motion_group.add(&seam_row);

    // ---- Dock Aura -------------------------------------------------------
    let aura_group = pref_group("Dock Aura & Icon Halos", None);
    page.add(&aura_group);

    let aura_enabled = switch_row(
        "Enable Bordeaux Aura",
        Some("Master switch for the glow, motion, highlights and readouts"),
    );
    let intensity_row = action_row(
        "Glow intensity",
        Some("38 matches the calibrated Bordeaux design"),
    );
    intensity_row.add_css_class("atelier-numeric");
    let scale = gtk4::Scale::with_range(gtk4::Orientation::Horizontal, 0.0, 100.0, 1.0);
    scale.set_width_request(210);
    scale.set_draw_value(true);
    scale.set_value_pos(gtk4::PositionType::Left);
    scale.set_valign(gtk4::Align::Center);
    scale.update_property(&[gtk4::accessible::Property::Label("Glow intensity")]);
    intensity_row.add_suffix(&scale);

    let hover_only = switch_row("Show glow only on hover", None);
    let hover_boost_row = adw::SpinRow::with_range(1.0, 3.0, 0.1);
    hover_boost_row.set_use_markup(false);
    hover_boost_row.set_digits(1);
    hover_boost_row.set_title("Hover glow boost");
    hover_boost_row.set_subtitle("Alpha multiplier while the pointer is over an icon");
    hover_boost_row.add_css_class("atelier-numeric");

    let blur_row = adw::SpinRow::with_range(0.0, 48.0, 2.0);
    blur_row.set_use_markup(false);
    blur_row.set_title("Halo blur radius");
    blur_row.set_subtitle("Logical pixels at 48 px icon size");
    blur_row.add_css_class("atelier-numeric");

    let accent_row = action_row(
        "Aura tint accent",
        Some("Icon halos pull 15% toward this color"),
    );
    let color_dialog = gtk4::ColorDialog::builder()
        .title("Select Aura Accent")
        .with_alpha(false)
        .build();
    let accent_btn = gtk4::ColorDialogButton::new(Some(color_dialog));
    accent_btn.set_valign(gtk4::Align::Center);
    accent_row.add_suffix(&accent_btn);

    let theme_mode_row = adw::ComboRow::builder()
        .use_markup(false)
        .model(&gtk4::StringList::new(&[
            "Auto (Follow System)",
            "Dark",
            "Light",
        ]))
        .build();
    theme_mode_row.set_title("Aura & lock-screen mode");
    theme_mode_row
        .set_subtitle("Auto follows GNOME Dark Style; Dark/Light locks clamp calibration");

    aura_group.add(&aura_enabled);
    aura_group.add(&intensity_row);
    aura_group.add(&hover_only);
    aura_group.add(&hover_boost_row);
    aura_group.add(&blur_row);
    aura_group.add(&accent_row);
    aura_group.add(&theme_mode_row);

    // ---- Atelier Surfaces & Lock Screen ---------------------------------
    let surf_group = pref_group(
        "Surfaces & Lock Screen",
        Some("Disabling App Grid or Alt-Tab aura reduces Shell memory usage."),
    );
    page.add(&surf_group);

    let bevel_row = switch_row(
        "Cairo specular bevels",
        Some("Thin top-edge catchlight on Quick Settings and the OSD"),
    );
    let readout_row = switch_row("Live Geist Mono readouts", None);
    let grid_row = switch_row("Overview App Grid aura (lazy-loaded)", None);
    let alttab_row = switch_row("Alt-Tab window switcher aura", None);
    let lock_row = switch_row("Dynamic lock-screen theme", None);
    let serif_row = switch_row(
        "Ceremonial serif lock clock",
        Some("Bitstream Charter, Georgia, or your system serif"),
    );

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
    let liquid_group = pref_group(
        "Liquid Optics (v3)",
        Some("Adjust how the top bar, menus and dock move and catch light."),
    );
    page.add(&liquid_group);

    let liq_surfaces_row = switch_row(
        "Liquid Shell surfaces",
        Some("Quick Settings, Calendar, OSD, Dock, Notifications, and Alt-Tab in GLSL liquid"),
    );
    let liq_notches_row = switch_row(
        "Liquid top-bar notches",
        Some("Sculpt left, center, and right panel islands (yields center notch to Hippocrene)"),
    );
    let liq_pour_row = switch_row(
        "Animate menus opening from the top bar",
        Some("Pour Quick Settings and Calendar from their top-bar notches"),
    );
    let liq_ripples_row = switch_row(
        "Interactive shockwave ripples",
        Some("Specular ripples on notch, Quick Settings, workspace, and OSD events"),
    );
    let liq_ambient_row = switch_row(
        "Ambient idle shimmer",
        Some("Gentle idle shimmer; off keeps strict 0 fps at rest"),
    );
    let liq_intensity_row = action_row(
        "Liquid optical depth",
        Some("70 balances obsidian wine / frosted porcelain contrast"),
    );
    liq_intensity_row.add_css_class("atelier-numeric");
    let liq_scale = gtk4::Scale::with_range(gtk4::Orientation::Horizontal, 0.0, 100.0, 5.0);
    liq_scale.set_width_request(210);
    liq_scale.set_draw_value(true);
    liq_scale.set_value_pos(gtk4::PositionType::Left);
    liq_scale.set_valign(gtk4::Align::Center);
    liq_scale.update_property(&[gtk4::accessible::Property::Label("Liquid optical depth")]);
    liq_intensity_row.add_suffix(&liq_scale);
    let shader_aura_row = switch_row(
        "Direct-stage SDF icon aura",
        Some("Render dock, App Grid, and Alt-Tab icon halos via GLSL shaders"),
    );

    liquid_group.add(&liq_surfaces_row);
    liquid_group.add(&liq_notches_row);
    liquid_group.add(&liq_pour_row);
    liquid_group.add(&liq_ripples_row);
    liquid_group.add(&liq_ambient_row);
    liquid_group.add(&liq_intensity_row);
    liquid_group.add(&shader_aura_row);

    let update_sensitivity: Rc<dyn Fn()> = {
        let thick_c = thick_row.clone();
        let prof_c = profile_row.clone();
        let aura_c = aura_enabled.clone();
        let int_c = intensity_row.clone();
        let hover_c = hover_only.clone();
        let boost_c = hover_boost_row.clone();
        let blur_c = blur_row.clone();
        let acc_c = accent_row.clone();
        let ls_c = liq_surfaces_row.clone();
        let ln_c = liq_notches_row.clone();
        let lp_c = liq_pour_row.clone();
        let lr_c = liq_ripples_row.clone();
        let la_c = liq_ambient_row.clone();
        let li_c = liq_intensity_row.clone();
        Rc::new(move || {
            prof_c.set_sensitive(thick_c.is_active());
            let aura_on = aura_c.is_active();
            int_c.set_sensitive(aura_on);
            hover_c.set_sensitive(aura_on);
            boost_c.set_sensitive(aura_on);
            blur_c.set_sensitive(aura_on);
            acc_c.set_sensitive(aura_on);

            let surf_on = ls_c.is_active();
            let notch_on = ln_c.is_active();
            lp_c.set_sensitive(surf_on && notch_on);
            lr_c.set_sensitive(surf_on || notch_on);
            la_c.set_sensitive(surf_on || notch_on);
            li_c.set_sensitive(surf_on || notch_on);
        })
    };

    let sync_from_gs: Rc<dyn Fn()> = {
        let ctx_r = ctx.clone();
        let thick_c = thick_row.clone();
        let prof_c = profile_row.clone();
        let seam_c = seam_row.clone();
        let aura_c = aura_enabled.clone();
        let scale_c = scale.clone();
        let hover_c = hover_only.clone();
        let boost_c = hover_boost_row.clone();
        let blur_c = blur_row.clone();
        let accent_c = accent_btn.clone();
        let mode_c = theme_mode_row.clone();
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
        let sens_c = update_sensitivity.clone();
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
            let dbl = |key: &str, default: f64| {
                let mut gs = ctx_r.gs.borrow_mut();
                gs.get_double(AURA_SCHEMA, key).unwrap_or(default)
            };
            let (profile, accent_hex, mode_val) = {
                let mut gs = ctx_r.gs.borrow_mut();
                (
                    gs.get_string(AURA_SCHEMA, "animation-profile"),
                    gs.get_string(AURA_SCHEMA, "accent")
                        .unwrap_or_else(|| "#9E2A47".to_string()),
                    gs.get_string(AURA_SCHEMA, "theme-mode"),
                )
            };
            let idx = PROFILES
                .iter()
                .position(|&p| Some(p) == profile.as_deref())
                .unwrap_or(0);
            prof_c.set_selected(idx as u32);
            let mode_idx = THEME_MODES
                .iter()
                .position(|&m| Some(m) == mode_val.as_deref())
                .unwrap_or(0);
            mode_c.set_selected(mode_idx as u32);
            if let Ok(rgba) = gdk::RGBA::parse(&accent_hex) {
                accent_c.set_rgba(&rgba);
            }
            thick_c.set_active(flag("thick-animations", true));
            seam_c.set_active(flag("fix-tiled-resize-gap", true));
            aura_c.set_active(flag("enabled", true));
            scale_c.set_value(number("intensity", 38));
            hover_c.set_active(flag("only-on-hover", false));
            boost_c.set_value(dbl("hover-boost", 1.6));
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
            sens_c();
        })
    };

    sync_from_gs();
    ctx.on_refresh(sync_from_gs);

    let bind_bool = |row: &adw::SwitchRow, key: &'static str, refresh_sens: bool| {
        let ctx_b = ctx.clone();
        let sens = update_sensitivity.clone();
        row.connect_active_notify(move |r| {
            if refresh_sens {
                sens();
            }
            if ctx_b.is_refreshing() {
                return;
            }
            let res = {
                let mut gs = ctx_b.gs.borrow_mut();
                gs.set_bool(AURA_SCHEMA, key, r.is_active())
            };
            if let Err(e) = res {
                ctx_b.notify(&e);
            }
        });
    };
    bind_bool(&thick_row, "thick-animations", true);
    bind_bool(&seam_row, "fix-tiled-resize-gap", false);
    bind_bool(&aura_enabled, "enabled", true);
    bind_bool(&hover_only, "only-on-hover", false);
    bind_bool(&bevel_row, "specular-bevels", false);
    bind_bool(&readout_row, "live-readouts", false);
    bind_bool(&grid_row, "app-grid-aura", false);
    bind_bool(&alttab_row, "alt-tab-aura", false);
    bind_bool(&lock_row, "lock-screen-theme", false);
    bind_bool(&serif_row, "ceremonial-display", false);
    bind_bool(&liq_surfaces_row, "liquid-surfaces", true);
    bind_bool(&liq_notches_row, "liquid-notches", true);
    bind_bool(&liq_pour_row, "liquid-pour", false);
    bind_bool(&liq_ripples_row, "liquid-ripples", false);
    bind_bool(&liq_ambient_row, "liquid-ambient", false);
    bind_bool(&shader_aura_row, "shader-aura", false);

    let ctx_lq = ctx.clone();
    liq_scale.connect_value_changed(move |s| {
        if ctx_lq.is_refreshing() {
            return;
        }
        let res = {
            let mut gs = ctx_lq.gs.borrow_mut();
            gs.set_int(AURA_SCHEMA, "liquid-intensity", s.value().round() as i32)
        };
        if let Err(e) = res {
            ctx_lq.notify(&e);
        }
    });

    let ctx_pr = ctx.clone();
    profile_row.connect_selected_notify(move |r| {
        if ctx_pr.is_refreshing() {
            return;
        }
        if let Some(p) = PROFILES.get(r.selected() as usize) {
            let res = {
                let mut gs = ctx_pr.gs.borrow_mut();
                gs.set_string(AURA_SCHEMA, "animation-profile", p)
            };
            if let Err(e) = res {
                ctx_pr.notify(&e);
            }
        }
    });

    let ctx_tm = ctx.clone();
    theme_mode_row.connect_selected_notify(move |r| {
        if ctx_tm.is_refreshing() {
            return;
        }
        if let Some(m) = THEME_MODES.get(r.selected() as usize) {
            let res = {
                let mut gs = ctx_tm.gs.borrow_mut();
                gs.set_string(AURA_SCHEMA, "theme-mode", m)
            };
            if let Err(e) = res {
                ctx_tm.notify(&e);
            }
        }
    });

    let ctx_ac = ctx.clone();
    accent_btn.connect_rgba_notify(move |btn| {
        if ctx_ac.is_refreshing() {
            return;
        }
        let hex = format_hex(&btn.rgba());
        let res = {
            let mut gs = ctx_ac.gs.borrow_mut();
            gs.set_string(AURA_SCHEMA, "accent", &hex)
        };
        if let Err(e) = res {
            ctx_ac.notify(&e);
        }
    });

    let ctx_sc = ctx.clone();
    scale.connect_value_changed(move |s| {
        if ctx_sc.is_refreshing() {
            return;
        }
        let res = {
            let mut gs = ctx_sc.gs.borrow_mut();
            gs.set_int(AURA_SCHEMA, "intensity", s.value().round() as i32)
        };
        if let Err(e) = res {
            ctx_sc.notify(&e);
        }
    });

    let ctx_hb = ctx.clone();
    hover_boost_row.connect_value_notify(move |s| {
        if ctx_hb.is_refreshing() {
            return;
        }
        let val = (s.value() * 10.0).round() / 10.0;
        let res = {
            let mut gs = ctx_hb.gs.borrow_mut();
            gs.set_double(AURA_SCHEMA, "hover-boost", val)
        };
        if let Err(e) = res {
            ctx_hb.notify(&e);
        }
    });

    let ctx_bl = ctx.clone();
    blur_row.connect_value_notify(move |s| {
        if ctx_bl.is_refreshing() {
            return;
        }
        let res = {
            let mut gs = ctx_bl.gs.borrow_mut();
            gs.set_int(AURA_SCHEMA, "blur-radius", s.value().round() as i32)
        };
        if let Err(e) = res {
            ctx_bl.notify(&e);
        }
    });

    page.upcast()
}
