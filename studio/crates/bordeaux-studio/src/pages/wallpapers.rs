// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::cell::Cell;
use std::rc::Rc;

use bordeaux_core::actions::wallpaper_pair;
use bordeaux_core::apply_wallpaper;
use gtk4::gdk;
use gtk4::gdk_pixbuf::Pixbuf;
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::*;

use crate::pages::pref_group;
use crate::window::AppCtx;

struct WallpaperCard {
    id: &'static str,
    title: &'static str,
    subtitle: &'static str,
}

const WALLPAPERS: &[WallpaperCard] = &[
    WallpaperCard {
        id: "dynamic-24h",
        title: "24-Hour Living Slideshow",
        subtitle:
            "Transitions smoothly across Dawn, Merlot Day, Dusk, and Bordeaux Night (~66 MB VRAM)",
    },
    WallpaperCard {
        id: "drape-1080p",
        title: "Signature Drape 1080p",
        subtitle: "Merlot Day and Bordeaux · Low memory",
    },
    WallpaperCard {
        id: "drape-1080p-oxblood",
        title: "Signature Drape 1080p",
        subtitle: "Merlot Day and Oxblood Noir · Low memory",
    },
    WallpaperCard {
        id: "drape-4k",
        title: "Signature Drape 4K",
        subtitle: "Merlot Day and Bordeaux",
    },
    WallpaperCard {
        id: "drape-4k-oxblood",
        title: "Signature Drape 4K",
        subtitle: "Merlot Day and Oxblood Noir",
    },
    WallpaperCard {
        id: "cannocchiale",
        title: "Cannocchiale — Quiet Wine",
        subtitle: "Architectural telescope perspective in Bordeaux dark + Merlot Day",
    },
    WallpaperCard {
        id: "cannocchiale-oxblood",
        title: "Cannocchiale — Oxblood Noir",
        subtitle: "Carbon obsidian & oxblood studio framing",
    },
    WallpaperCard {
        id: "scarpa",
        title: "Scarpa — Quiet Wine",
        subtitle: "Interlocking Brion geometric planes with subtle gold seam",
    },
    WallpaperCard {
        id: "scarpa-oxblood",
        title: "Scarpa — Oxblood Noir",
        subtitle: "Sharp carbon geometric layers in Oxblood Noir",
    },
];

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();
    let group = pref_group(
        "Wallpaper Collections",
        Some("Choose a light and dark wallpaper pair or a 24-hour slideshow."),
    );
    page.add(&group);

    let flow = gtk4::FlowBox::builder()
        .selection_mode(gtk4::SelectionMode::None)
        .min_children_per_line(1)
        .max_children_per_line(2)
        .row_spacing(12)
        .column_spacing(12)
        .homogeneous(true)
        .build();
    group.add(&flow);

    let slots: Rc<Vec<(gtk4::Picture, &'static str, i32)>> = {
        let mut s = Vec::new();
        for w in WALLPAPERS {
            let btn = gtk4::Button::builder()
                .css_classes(["flat", "atelier-card"])
                .build();
            let vbox = gtk4::Box::builder()
                .orientation(gtk4::Orientation::Vertical)
                .spacing(8)
                .build();
            let thumb_holder = gtk4::Box::builder()
                .halign(gtk4::Align::Center)
                .valign(gtk4::Align::Center)
                .width_request(208)
                .height_request(130)
                .overflow(gtk4::Overflow::Hidden)
                .css_classes(["thumb-frame"])
                .build();
            let title = gtk4::Label::builder()
                .label(w.title)
                .max_width_chars(26)
                .xalign(0.0)
                .wrap(true)
                .css_classes(["heading", "atelier-numeric"])
                .build();
            let sub = gtk4::Label::builder()
                .label(w.subtitle)
                .max_width_chars(32)
                .xalign(0.0)
                .wrap(true)
                .css_classes(["dim-label", "caption", "atelier-numeric"])
                .build();
            vbox.append(&thumb_holder);
            vbox.append(&title);
            vbox.append(&sub);
            btn.set_child(Some(&vbox));

            let ctx_w = ctx.clone();
            let wid = w.id;
            btn.connect_clicked(move |_| {
                let res = {
                    let mut gs = ctx_w.gs.borrow_mut();
                    apply_wallpaper(&ctx_w.paths, &mut gs, wid)
                };
                match res {
                    Ok(lbl) => ctx_w.notify(&format!("Wallpaper set: {lbl}")),
                    Err(e) => ctx_w.notify(&format!("Wallpaper failed: {e}")),
                }
            });

            let child = gtk4::FlowBoxChild::builder()
                .focusable(false)
                .child(&btn)
                .build();
            flow.insert(&child, -1);
            let mut add_preview = |rel: &'static str, name: &str, offset, width| {
                let pic = gtk4::Picture::builder()
                    .width_request(width)
                    .height_request(130)
                    .content_fit(gtk4::ContentFit::Cover)
                    .alternative_text(name)
                    .tooltip_text(name)
                    .build();
                thumb_holder.append(&pic);
                s.push((pic, rel, offset));
            };
            if let Some((light, dark)) = wallpaper_pair(w.id) {
                add_preview(light, "Light wallpaper", 0, 104);
                add_preview(dark, "Dark wallpaper", 104, 104);
            } else {
                add_preview("dynamic/Bordeaux-Dusk.jpg", "Dusk", 0, 208);
            }
        }
        Rc::new(s)
    };

    let loaded = Rc::new(Cell::new(false));
    let ctx_m = ctx.clone();
    page.connect_map(move |_| {
        if loaded.replace(true) {
            return;
        }
        let Some(repo) = ctx_m.paths.repo.clone() else {
            return;
        };
        let slots_c = slots.clone();
        glib::MainContext::default().spawn_local(async move {
            let mut thumbnails = std::collections::HashMap::new();
            for (pic, rel, offset) in slots_c.iter() {
                let thumbnail = match thumbnails.entry(*rel) {
                    std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
                    std::collections::hash_map::Entry::Vacant(entry) => {
                        let file = gio::File::for_path(repo.join("wallpapers").join(rel));
                        let Ok(stream) = file.read_future(glib::Priority::LOW).await else {
                            continue;
                        };
                        let Ok(pb) =
                            Pixbuf::from_stream_at_scale_future(&stream, -1, 130, true).await
                        else {
                            continue;
                        };
                        if pb.width() < 208 || pb.height() < 130 {
                            continue;
                        }
                        entry.insert(pb)
                    }
                };
                // Keep the two halves aligned at their centre seam. Each paintable's
                // natural width must fit its slot or the flow box reflows on load.
                let x = (thumbnail.width() - 208) / 2 + offset;
                let part = thumbnail.new_subpixbuf(x, 0, pic.width_request(), 130);
                pic.set_paintable(Some(&gdk::Texture::for_pixbuf(&part)));
            }
        });
    });

    page.upcast()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn static_cards_preview_the_files_they_apply() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../wallpapers");
        for card in WALLPAPERS.iter().filter(|card| card.id != "dynamic-24h") {
            let (light, dark) = wallpaper_pair(card.id).unwrap();
            assert!(root.join(light).exists() && root.join(dark).exists());
            assert!(light.contains("Merlot-Day"));
            assert_eq!(dark.contains("Oxblood-Noir"), card.id.ends_with("-oxblood"));
        }
    }
}
