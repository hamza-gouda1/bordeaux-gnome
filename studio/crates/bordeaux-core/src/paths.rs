// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::env;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct Paths {
    pub repo: Option<PathBuf>,
    pub data_dir: PathBuf,
    pub config_dir: PathBuf,
    pub state_dir: PathBuf,
    pub home_dir: PathBuf,
}

impl Paths {
    pub fn discover() -> Self {
        let home_dir = env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/tmp"));
        let data_dir = env::var_os("XDG_DATA_HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home_dir.join(".local/share"));
        let config_dir = env::var_os("XDG_CONFIG_HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home_dir.join(".config"));
        let state_base = env::var_os("XDG_STATE_HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home_dir.join(".local/state"));
        let state_dir = state_base.join("bordeaux-gnome");
        let repo = resolve_repo(&state_dir, &data_dir);
        Self {
            repo,
            data_dir,
            config_dir,
            state_dir,
            home_dir,
        }
    }

    pub fn presets_dir(&self) -> PathBuf {
        self.state_dir.join("presets")
    }

    pub fn extension_dirs(&self) -> Vec<PathBuf> {
        vec![
            self.data_dir.join("gnome-shell/extensions"),
            PathBuf::from("/usr/local/share/gnome-shell/extensions"),
            PathBuf::from("/usr/share/gnome-shell/extensions"),
        ]
    }
}

fn is_repo_root(p: &Path) -> bool {
    p.join("tokens/tokens.toml").is_file() && p.join("themes").is_dir()
}

pub fn resolve_repo(state_dir: &Path, data_dir: &Path) -> Option<PathBuf> {
    if let Some(env_repo) = env::var_os("BORDEAUX_REPO") {
        let p = PathBuf::from(env_repo);
        if is_repo_root(&p) {
            return Some(p);
        }
    }
    if let Ok(raw) = std::fs::read_to_string(state_dir.join("repo")) {
        let p = PathBuf::from(raw.trim());
        if is_repo_root(&p) {
            return Some(p);
        }
    }
    if let Ok(exe) = env::current_exe() {
        for anc in exe.ancestors() {
            if is_repo_root(anc) {
                return Some(anc.to_path_buf());
            }
        }
    }
    [
        data_dir.join("bordeaux-gnome"),
        PathBuf::from("/usr/local/share/bordeaux-gnome"),
        PathBuf::from("/usr/share/bordeaux-gnome"),
    ]
    .into_iter()
    .find(|cand| is_repo_root(cand))
}
