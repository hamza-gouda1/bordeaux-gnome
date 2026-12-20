// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::rc::Rc;

use bordeaux_core::gsettings::IFACE_SCHEMA;
use bordeaux_core::{install_and_apply_cursor, install_and_apply_icons};
use gtk4::gdk;
use gtk4::gdk_pixbuf::Pixbuf;
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::pages::{action_row, pref_group};
use crate::window::AppCtx;

struct LookItem {
    id: &'static str,
    title: &'static str,
    subtitle: &'static str,
    badge: &'static str,
}

const CURSORS: &[LookItem] = &[
    LookItem {
        id: "Bordeaux-Cursor",
        title: "Obsidian & Alabaster",
        subtitle: "PyCairo vector dark core, clean white hairline rim, animated dial, complete resize glyphs",
        badge: "v2 DEFAULT",
    },
    LookItem {
        id: "Bordeaux-Cursor-Light",
        title: "Porcelain & Espresso",
        subtitle: "Light porcelain fill with sharp dark edge for bright workflows",
        badge: "v2 LIGHT",
    },
    LookItem {
        id: "Bordeaux-Cursor-Alabaster",
        title: "Pure Alabaster",
        subtitle: "High-visibility crisp white pointer paired with dark obsidian stroke",
        badge: "v2 BRIGHT",
    },
    LookItem {
        id: "Bordeaux-Cursor-Vintage",
        title: "Champagne Vintage",
        subtitle: "Preserved v1 dark core with champagne gold hairline",
        badge: "v1 SAVED",
    },
    LookItem {
        id: "Bordeaux-Cursor-Vintage-Light",
        title: "Vintage Light",
        subtitle: "Light pointer with a merlot outline",
        badge: "v1 LIGHT",
    },
    LookItem {
        id: "Yaru",
        title: "System Default (Yaru)",
        subtitle: "Revert pointer to Ubuntu's stock Yaru cursor theme",
        badge: "SYSTEM",
    },
];

const ICONS: &[LookItem] = &[
    LookItem {
        id: "Bordeaux-Folders",
        title: "Smoked Alcantara",
        subtitle:
            "Dark matte architectural folios with jewel garnet spine & 16 px monoline symbolics",
        badge: "v2 DEFAULT",
    },
    LookItem {
        id: "Bordeaux-Folders-Light",
        title: "Ivory Linen",
        subtitle: "Warm paper folios with espresso hairline glyphs & Merlot accents",
        badge: "v2 LIGHT",
    },
    LookItem {
        id: "Bordeaux-Minimal",
        title: "Minimal Graphite",
        subtitle: "Monochrome charcoal folios with subtle oxblood accent mark",
        badge: "v2 MINIMAL",
    },
    LookItem {
        id: "Bordeaux-Folders-Classic",
        title: "Classic Burgundy",
        subtitle: "Preserved v1 rich burgundy & gold gradient folder pack",
        badge: "v1 SAVED",
    },
    LookItem {
        id: "Bordeaux-Folders-Classic-Light",
        title: "Classic Light",
        subtitle: "Ivory folders with classic burgundy and gold details",
        badge: "v1 LIGHT",
    },
    LookItem {
        id: "Papirus-Dark",
        title: "Papirus Dark",
        subtitle: "Upstream Papirus icon pack without Bordeaux folder overrides",
        badge: "SYSTEM",
    },
];

fn folder_preview_widget(ctx: &AppCtx, id: &str) -> gtk4::Widget {
    if let Some(repo) = ctx.paths.repo.as_deref() {
        let svg_path = repo
            .join("icons")
            .join(id)
            .join("scalable/places/folder-home.svg");
        if svg_path.is_file() {
            if let Ok(pb) = Pixbuf::from_file_at_scale(&svg_path, 42, 42, true) {
                let tex = gdk::Texture::for_pixbuf(&pb);
                let pic = gtk4::Picture::for_paintable(&tex);
                pic.set_size_request(42, 42);
                pic.set_can_shrink(false);
                pic.set_valign(gtk4::Align::Center);
                return pic.upcast();
            }
        }
    }
    let img = gtk4::Image::from_icon_name("folder-symbolic");
    img.set_pixel_size(32);
    img.upcast()
}

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();

    // ---- Cursors --------------------------------------------------------
    let cur_group = pref_group(
        "Pointer & Resize Cursors",
        Some(
            "PyCairo 4x supersampled vectors with animated wait dial and complete resize coverage.",
        ),
    );
    page.add(&cur_group);

    let cur_buttons: Rc<std::cell::RefCell<Vec<(&'static str, gtk4::Button)>>> =
        Rc::new(std::cell::RefCell::new(Vec::new()));

    for item in CURSORS {
        let row = action_row(item.title, Some(item.subtitle));
        let badge = gtk4::Label::builder()
            .label(item.badge)
            .css_classes(["atelier-pill"])
            .valign(gtk4::Align::Center)
            .build();
        let btn = gtk4::Button::builder()
            .label("Use")
            .valign(gtk4::Align::Center)
            .build();
        let cur_label = format!("Use {}", item.title);
        btn.update_property(&[gtk4::accessible::Property::Label(&cur_label)]);
        row.add_suffix(&badge);
        row.add_suffix(&btn);
        cur_group.add(&row);

        let ctx_c = ctx.clone();
        let cid = item.id;
        let ctitle = item.title;
        btn.connect_clicked(move |_| {
            let res = {
                let mut gs = ctx_c.gs.borrow_mut();
                install_and_apply_cursor(&ctx_c.paths, &mut gs, cid)
            };
            match res {
                Ok(()) => {
                    ctx_c.trigger_refresh();
                    ctx_c.notify(&format!("Cursor set to {ctitle}"));
                }
                Err(e) => ctx_c.notify(&format!("Cursor failed: {e}")),
            }
        });
        cur_buttons.borrow_mut().push((item.id, btn));
    }

    // ---- Folder & Symbolic Icons ----------------------------------------
    let icon_group = pref_group(
        "Folders & Status Symbolics",
        Some("Architectural folios paired with pixel-snapped monoline status icons."),
    );
    page.add(&icon_group);

    let icon_buttons: Rc<std::cell::RefCell<Vec<(&'static str, gtk4::Button)>>> =
        Rc::new(std::cell::RefCell::new(Vec::new()));

    for item in ICONS {
        let row = action_row(item.title, Some(item.subtitle));
        row.add_prefix(&folder_preview_widget(&ctx, item.id));

        let badge = gtk4::Label::builder()
            .label(item.badge)
            .css_classes(["atelier-pill"])
            .valign(gtk4::Align::Center)
            .build();
        let btn = gtk4::Button::builder()
            .label("Use")
            .valign(gtk4::Align::Center)
            .build();
        let icon_label = format!("Use {}", item.title);
        btn.update_property(&[gtk4::accessible::Property::Label(&icon_label)]);
        row.add_suffix(&badge);
        row.add_suffix(&btn);
        icon_group.add(&row);

        let ctx_i = ctx.clone();
        let iid = item.id;
        let ititle = item.title;
        btn.connect_clicked(move |_| {
            let res = {
                let mut gs = ctx_i.gs.borrow_mut();
                install_and_apply_icons(&ctx_i.paths, &mut gs, iid)
            };
            match res {
                Ok(()) => {
                    ctx_i.trigger_refresh();
                    ctx_i.notify(&format!("Icons set to {ititle}"));
                }
                Err(e) => ctx_i.notify(&format!("Icon switch failed: {e}")),
            }
        });
        icon_buttons.borrow_mut().push((item.id, btn));
    }

    let sync_looks: Rc<dyn Fn()> = {
        let ctx_s = ctx.clone();
        let cb = cur_buttons.clone();
        let ib = icon_buttons.clone();
        Rc::new(move || {
            let (cur, ico) = {
                let mut gs = ctx_s.gs.borrow_mut();
                let cur = gs
                    .get_string(IFACE_SCHEMA, "cursor-theme")
                    .unwrap_or_default();
                let ico = gs
                    .get_string(IFACE_SCHEMA, "icon-theme")
                    .unwrap_or_default();
                (cur, ico)
            };
            for (id, btn) in cb.borrow().iter() {
                if cur == *id {
                    btn.set_label("Active");
                    btn.add_css_class("suggested-action");
                } else {
                    btn.set_label("Use");
                    btn.remove_css_class("suggested-action");
                }
            }
            for (id, btn) in ib.borrow().iter() {
                if ico == *id {
                    btn.set_label("Active");
                    btn.add_css_class("suggested-action");
                } else {
                    btn.set_label("Use");
                    btn.remove_css_class("suggested-action");
                }
            }
        })
    };
    sync_looks();
    ctx.on_refresh(sync_looks);

    page.upcast()
}
