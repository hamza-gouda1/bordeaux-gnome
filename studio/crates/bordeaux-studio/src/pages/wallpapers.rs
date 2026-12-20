// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::cell::Cell;
use std::rc::Rc;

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
    preview_rel: &'static str,
}

const WALLPAPERS: &[WallpaperCard] = &[
    WallpaperCard {
        id: "dynamic-24h",
        title: "24-Hour Living Slideshow",
        subtitle:
            "Transitions smoothly across Dawn, Merlot Day, Dusk, and Bordeaux Night (~66 MB VRAM)",
        preview_rel: "wallpapers/dynamic/Bordeaux-Dusk.jpg",
    },
    WallpaperCard {
        id: "drape-1080p",
        title: "Signature Drape 1080p (Ultra-Low RAM)",
        subtitle: "Velvet architectural drape scaled for crisp 1080p/1200p displays (~16 MB VRAM)",
        preview_rel: "wallpapers/Bordeaux-1080p.jpg",
    },
    WallpaperCard {
        id: "drape-4k",
        title: "Signature Drape 4K",
        subtitle: "Full 4K studio cloth drape for Bordeaux / Merlot-Day",
        preview_rel: "wallpapers/Bordeaux.jpg",
    },
    WallpaperCard {
        id: "cannocchiale",
        title: "Cannocchiale — Quiet Wine",
        subtitle: "Architectural telescope perspective in Bordeaux dark + Merlot Day",
        preview_rel: "wallpapers/collections/Cannocchiale-Bordeaux.jpg",
    },
    WallpaperCard {
        id: "cannocchiale-oxblood",
        title: "Cannocchiale — Oxblood Noir",
        subtitle: "Carbon obsidian & oxblood studio framing",
        preview_rel: "wallpapers/collections/Cannocchiale-Oxblood-Noir.jpg",
    },
    WallpaperCard {
        id: "scarpa",
        title: "Scarpa — Quiet Wine",
        subtitle: "Interlocking Brion geometric planes with subtle gold seam",
        preview_rel: "wallpapers/collections/Scarpa-Bordeaux.jpg",
    },
    WallpaperCard {
        id: "scarpa-oxblood",
        title: "Scarpa — Oxblood Noir",
        subtitle: "Sharp carbon geometric layers in Oxblood Noir",
        preview_rel: "wallpapers/collections/Scarpa-Oxblood-Noir.jpg",
    },
];

pub fn build(ctx: Rc<AppCtx>) -> gtk4::Widget {
    let page = adw::PreferencesPage::new();
    let group = pref_group(
        "Wallpaper Collections",
        Some("Thumbnails decode lazily off the UI thread when this view opens."),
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

    let slots: Rc<Vec<(gtk4::Box, &'static str)>> = {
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
                .css_classes(["heading"])
                .build();
            let sub = gtk4::Label::builder()
                .label(w.subtitle)
                .max_width_chars(32)
                .xalign(0.0)
                .wrap(true)
                .css_classes(["dim-label", "caption"])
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
            s.push((thumb_holder, w.preview_rel));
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
            let paths: Vec<(usize, std::path::PathBuf)> = slots_c
                .iter()
                .enumerate()
                .map(|(i, (_, rel))| (i, repo.join(rel)))
                .collect();
            let decoded = gio::spawn_blocking(move || {
                paths
                    .into_iter()
                    .filter_map(|(idx, path)| {
                        if !path.is_file() {
                            return None;
                        }
                        let pb = Pixbuf::from_file_at_scale(&path, 208, 130, true).ok()?;
                        let w = pb.width();
                        let h = pb.height();
                        let stride = pb.rowstride() as usize;
                        let alpha = pb.has_alpha();
                        let bytes = pb.read_pixel_bytes().to_vec();
                        Some((idx, w, h, stride, alpha, bytes))
                    })
                    .collect::<Vec<_>>()
            })
            .await;
            if let Ok(items) = decoded {
                for (idx, w, h, stride, alpha, bytes) in items {
                    if let Some((holder, _)) = slots_c.get(idx) {
                        let fmt = if alpha {
                            gdk::MemoryFormat::R8g8b8a8
                        } else {
                            gdk::MemoryFormat::R8g8b8
                        };
                        let tex = gdk::MemoryTexture::new(
                            w,
                            h,
                            fmt,
                            &glib::Bytes::from_owned(bytes),
                            stride,
                        );
                        let pic = gtk4::Picture::for_paintable(&tex);
                        pic.set_size_request(208, 130);
                        pic.set_content_fit(gtk4::ContentFit::Cover);
                        holder.append(&pic);
                    }
                }
            }
        });
    });

    page.upcast()
}
