// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

mod pages;
mod window;

use gtk4::gdk;
use gtk4::prelude::*;
use libadwaita as adw;

const APP_ID: &str = "io.github.hamzagouda.BordeauxStudio";
const STUDIO_CSS: &str = include_str!("style.css");

fn load_css() {
    let provider = gtk4::CssProvider::new();
    provider.load_from_string(STUDIO_CSS);
    if let Some(display) = gdk::Display::default() {
        gtk4::style_context_add_provider_for_display(
            &display,
            &provider,
            gtk4::STYLE_PROVIDER_PRIORITY_APPLICATION,
        );
    }
}

fn main() -> glib::ExitCode {
    let app = adw::Application::builder().application_id(APP_ID).build();
    app.connect_startup(|_| load_css());
    app.connect_activate(|app| {
        if let Some(win) = app.active_window() {
            win.present();
            return;
        }
        window::build_window(app).present();
    });
    app.run()
}
