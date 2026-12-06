// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

pub mod actions;
pub mod gsettings;
pub mod paths;
pub mod presets;

pub use actions::{
    apply_wallpaper, cross_app_status, detect_gtk_theme, flatpak_available, flatpak_css_enabled,
    install_and_apply_cursor, install_and_apply_icons, install_and_apply_sound, install_cross_apps,
    normalize_variant, probe_ram, read_status, run_doctor, set_flatpak_css, set_motion,
    switch_variant, switch_variant_with_options, CrossAppItem, DoctorCheck, RamSnapshot,
    StatusReport,
};
pub use gsettings::SchemaRegistry;
pub use paths::Paths;
pub use presets::{
    apply_preset, builtin_presets, delete_user_preset, list_presets, save_user_preset,
    snapshot_current, StudioPreset,
};

pub fn to_json_pretty<T: serde::Serialize>(val: &T) -> Result<String, String> {
    serde_json::to_string_pretty(val).map_err(|e| format!("json serialize: {e}"))
}

pub fn error_json(err: &str) -> String {
    serde_json::json!({ "ok": false, "error": err }).to_string()
}
