// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

pub mod actions;
pub mod gsettings;
pub mod paths;
pub mod presets;

pub use actions::{
    apply_wallpaper, cross_app_status, detect_gtk_theme, flatpak_css_enabled,
    install_and_apply_cursor, install_and_apply_icons, install_and_apply_sound, install_cross_apps,
    normalize_variant, probe_ram, read_status, run_doctor, set_flatpak_css, set_motion,
    switch_variant, CrossAppItem, DoctorCheck, RamSnapshot, StatusReport,
};
pub use gsettings::SchemaRegistry;
pub use paths::Paths;
pub use presets::{
    apply_preset, builtin_presets, delete_user_preset, list_presets, save_user_preset,
    snapshot_current, StudioPreset,
};
