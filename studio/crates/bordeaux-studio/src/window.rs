// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::cell::RefCell;
use std::rc::Rc;

use bordeaux_core::{Paths, SchemaRegistry};
use gtk4::prelude::*;
use libadwaita as adw;

use crate::pages;

pub struct AppCtx {
    pub paths: Paths,
    pub gs: RefCell<SchemaRegistry>,
    pub toast_overlay: adw::ToastOverlay,
    refresh_cbs: RefCell<Vec<Rc<dyn Fn()>>>,
}

impl AppCtx {
    pub fn notify(&self, msg: &str) {
        self.toast_overlay.add_toast(adw::Toast::new(msg));
    }

    pub fn on_refresh(&self, cb: Rc<dyn Fn()>) {
        self.refresh_cbs.borrow_mut().push(cb);
    }

    pub fn trigger_refresh(&self) {
        let cbs = self.refresh_cbs.borrow().clone();
        for cb in cbs {
            cb();
        }
    }
}

struct NavSection {
    id: &'static str,
    title: &'static str,
    icon: &'static str,
}

const SECTIONS: &[NavSection] = &[
    NavSection {
        id: "atelier",
        title: "Atelier & Presets",
        icon: "applications-graphics-symbolic",
    },
    NavSection {
        id: "motion",
        title: "Motion & Aura",
        icon: "preferences-desktop-effects-symbolic",
    },
    NavSection {
        id: "looks",
        title: "Cursors & Icons",
        icon: "preferences-desktop-appearance-symbolic",
    },
    NavSection {
        id: "wallpapers",
        title: "Wallpapers",
        icon: "preferences-desktop-wallpaper-symbolic",
    },
    NavSection {
        id: "ecosystem",
        title: "Sound & Apps",
        icon: "audio-volume-high-symbolic",
    },
    NavSection {
        id: "doctor",
        title: "RAM & Doctor",
        icon: "utilities-system-monitor-symbolic",
    },
];

pub fn build_window(app: &adw::Application) -> adw::ApplicationWindow {
    let paths = Paths::discover();
    let gs = SchemaRegistry::new(&paths.extension_dirs());
    let toast_overlay = adw::ToastOverlay::new();
    let ctx = Rc::new(AppCtx {
        paths,
        gs: RefCell::new(gs),
        toast_overlay: toast_overlay.clone(),
        refresh_cbs: RefCell::new(Vec::new()),
    });

    let stack = gtk4::Stack::builder()
        .transition_type(gtk4::StackTransitionType::Crossfade)
        .transition_duration(160)
        .build();
    stack.add_named(&pages::atelier::build(ctx.clone()), Some("atelier"));
    stack.add_named(&pages::motion::build(ctx.clone()), Some("motion"));
    stack.add_named(&pages::looks::build(ctx.clone()), Some("looks"));
    stack.add_named(&pages::wallpapers::build(ctx.clone()), Some("wallpapers"));
    stack.add_named(&pages::ecosystem::build(ctx.clone()), Some("ecosystem"));
    stack.add_named(&pages::doctor::build(ctx.clone()), Some("doctor"));

    let sidebar_list = gtk4::ListBox::builder()
        .selection_mode(gtk4::SelectionMode::Single)
        .css_classes(["navigation-sidebar"])
        .build();
    for sec in SECTIONS {
        let row = gtk4::ListBoxRow::new();
        row.set_widget_name(sec.id);
        let hbox = gtk4::Box::builder()
            .orientation(gtk4::Orientation::Horizontal)
            .spacing(10)
            .margin_top(10)
            .margin_bottom(10)
            .margin_start(8)
            .margin_end(8)
            .build();
        let icon = gtk4::Image::from_icon_name(sec.icon);
        let lbl = gtk4::Label::builder()
            .label(sec.title)
            .xalign(0.0)
            .hexpand(true)
            .build();
        hbox.append(&icon);
        hbox.append(&lbl);
        row.set_child(Some(&hbox));
        sidebar_list.append(&row);
    }
    if let Some(first) = sidebar_list.row_at_index(0) {
        sidebar_list.select_row(Some(&first));
    }

    let content_header = adw::HeaderBar::new();
    let content_title = adw::WindowTitle::new("Atelier & Presets", "Bordeaux Design System v2");
    content_header.set_title_widget(Some(&content_title));

    let content_toolbar = adw::ToolbarView::new();
    content_toolbar.add_top_bar(&content_header);
    content_toolbar.set_content(Some(&stack));
    let content_page = adw::NavigationPage::builder()
        .title("Bordeaux Atelier")
        .child(&content_toolbar)
        .build();

    let sidebar_header = adw::HeaderBar::new();
    let sidebar_title = adw::WindowTitle::new("Bordeaux Studio", "v0.2");
    sidebar_header.set_title_widget(Some(&sidebar_title));
    let sidebar_scroll = gtk4::ScrolledWindow::builder()
        .hscrollbar_policy(gtk4::PolicyType::Never)
        .child(&sidebar_list)
        .build();
    let sidebar_toolbar = adw::ToolbarView::new();
    sidebar_toolbar.add_top_bar(&sidebar_header);
    sidebar_toolbar.set_content(Some(&sidebar_scroll));
    let sidebar_page = adw::NavigationPage::builder()
        .title("Studio")
        .child(&sidebar_toolbar)
        .build();

    let split = adw::NavigationSplitView::builder()
        .sidebar(&sidebar_page)
        .content(&content_page)
        .min_sidebar_width(220.0)
        .max_sidebar_width(260.0)
        .build();

    sidebar_list.connect_row_selected(move |_, row| {
        if let Some(row) = row {
            let id = row.widget_name();
            stack.set_visible_child_name(&id);
            if let Some(sec) = SECTIONS.iter().find(|s| s.id == id.as_str()) {
                content_title.set_title(sec.title);
            }
        }
    });

    toast_overlay.set_child(Some(&split));

    adw::ApplicationWindow::builder()
        .application(app)
        .title("Bordeaux Atelier Studio")
        .default_width(980)
        .default_height(680)
        .content(&toast_overlay)
        .build()
}
