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
        subtitle: "Dark pointer with a white outline and an animated wait indicator.",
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

fn theme_path(ctx: &AppCtx, id: &str) -> std::path::PathBuf {
    ctx.paths
        .repo
        .as_ref()
        .map(|root| root.join("icons").join(id))
        .filter(|path| path.is_dir())
        .unwrap_or_else(|| ctx.paths.data_dir.join("icons").join(id))
}

// Xcursor stores premultiplied ARGB pixels as little-endian words. Read only the
// exact shipped pointer sizes so small outlines never get resampled from 64 px.
fn pointer_frame(data: &[u8], size: usize) -> Option<&[u8]> {
    const IMAGE: usize = 0xfffd0002;
    let word = |offset: usize| -> Option<usize> {
        let bytes = data.get(offset..offset.checked_add(4)?)?;
        Some(u32::from_le_bytes(bytes.try_into().ok()?) as usize)
    };
    if data.get(..4)? != b"Xcur" || !matches!(size, 24 | 32) {
        return None;
    }
    let table = word(4)?;
    let count = word(12)?;
    if table < 16 || count > data.len().checked_sub(table)? / 12 {
        return None;
    }
    for i in 0..count {
        let entry = table + i * 12;
        if word(entry)? != IMAGE || word(entry + 4)? != size {
            continue;
        }
        let chunk = word(entry + 8)?;
        data.get(chunk..chunk.checked_add(36)?)?;
        let header = word(chunk)?;
        if header < 36
            || word(chunk + 4)? != IMAGE
            || word(chunk + 8)? != size
            || word(chunk + 16)? != size
            || word(chunk + 20)? != size
        {
            return None;
        }
        let start = chunk.checked_add(header)?;
        return data.get(start..start.checked_add(size * size * 4)?);
    }
    None
}

fn pointer_preview(ctx: &AppCtx, id: &str) -> Option<gtk4::Box> {
    let path = theme_path(ctx, id).join("cursors/left_ptr");
    let data = std::fs::read(path).ok()?;
    let samples = gtk4::Box::new(gtk4::Orientation::Horizontal, 6);
    samples.set_valign(gtk4::Align::Center);
    for size in [24, 32] {
        let pixels = pointer_frame(&data, size)?;
        let texture = gdk::MemoryTexture::new(
            size as i32,
            size as i32,
            gdk::MemoryFormat::B8g8r8a8Premultiplied,
            &glib::Bytes::from(pixels),
            size * 4,
        );
        let sample = gtk4::Picture::for_paintable(&texture);
        sample.set_can_shrink(false);
        sample.set_valign(gtk4::Align::Center);
        sample.set_alternative_text(Some(&format!("{size} px pointer")));
        samples.append(&sample);
    }
    samples.set_tooltip_text(Some("24 px and 32 px"));
    Some(samples)
}

fn folder_preview_widget(ctx: &AppCtx, id: &str) -> gtk4::Widget {
    let places = theme_path(ctx, id).join("scalable/places");
    let strip = gtk4::Box::new(gtk4::Orientation::Horizontal, 4);
    strip.set_valign(gtk4::Align::Center);
    for (name, label) in [
        ("home", "Home"),
        ("documents", "Documents"),
        ("pictures", "Pictures"),
    ] {
        let svg = places.join(format!("folder-{name}.svg"));
        if let Ok(pb) = Pixbuf::from_file_at_scale(svg, 24, 24, true) {
            let picture = gtk4::Picture::for_paintable(&gdk::Texture::for_pixbuf(&pb));
            picture.set_can_shrink(false);
            picture.set_tooltip_text(Some(label));
            picture.set_alternative_text(Some(label));
            strip.append(&picture);
        }
    }
    if strip.first_child().is_some() {
        return strip.upcast();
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
        row.add_css_class("atelier-numeric");
        if let Some(samples) = pointer_preview(&ctx, item.id) {
            row.add_prefix(&samples);
        }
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
        row.add_css_class("atelier-numeric");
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_both_pointer_sizes_and_rejects_truncated_images() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../icons");
        for item in CURSORS
            .iter()
            .filter(|item| item.id.starts_with("Bordeaux-"))
        {
            let data = std::fs::read(root.join(item.id).join("cursors/left_ptr")).unwrap();
            for size in [24, 32] {
                let pixels = pointer_frame(&data, size).unwrap();
                assert_eq!(pixels.len(), size * size * 4);
                assert!(pixels.iter().skip(3).step_by(4).any(|alpha| *alpha > 0));
                assert!(pointer_frame(&data[..128], size).is_none());
            }
        }
    }
}
