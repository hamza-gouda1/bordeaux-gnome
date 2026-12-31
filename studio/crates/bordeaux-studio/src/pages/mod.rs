// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

pub mod atelier;
pub mod doctor;
pub mod ecosystem;
pub mod looks;
pub mod motion;
pub mod wallpapers;

use libadwaita as adw;
use libadwaita::prelude::*;

/// Build an `adw::PreferencesGroup` with plain text escaped for Pango markup,
/// since Libadwaita parses `title` and `description` as markup.
pub(crate) fn pref_group(title: &str, description: Option<&str>) -> adw::PreferencesGroup {
    let escaped_title = glib::markup_escape_text(title);
    let mut builder = adw::PreferencesGroup::builder().title(escaped_title.as_str());
    if let Some(desc) = description {
        let escaped_desc = glib::markup_escape_text(desc);
        builder = builder.description(escaped_desc.as_str());
    }
    builder.build()
}

/// Build an `adw::ActionRow` with `use_markup(false)` applied before text properties.
pub(crate) fn action_row(title: &str, subtitle: Option<&str>) -> adw::ActionRow {
    let row = adw::ActionRow::builder()
        .use_markup(false)
        .focusable(false)
        .build();
    row.set_title(title);
    if let Some(sub) = subtitle {
        row.set_subtitle(sub);
    }
    row
}

/// Build an `adw::SwitchRow` with `use_markup(false)` applied before text properties.
pub(crate) fn switch_row(title: &str, subtitle: Option<&str>) -> adw::SwitchRow {
    let row = adw::SwitchRow::builder().use_markup(false).build();
    row.set_title(title);
    if let Some(sub) = subtitle {
        row.set_subtitle(sub);
    }
    row
}
