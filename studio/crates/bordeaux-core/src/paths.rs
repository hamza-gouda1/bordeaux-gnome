// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::env;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static ATOMIC_SEQ: AtomicU64 = AtomicU64::new(0);

#[cfg(unix)]
fn strip_world_group_write_path(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = fs::metadata(path) {
        let mode = meta.permissions().mode();
        if mode & 0o022 != 0 {
            let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode & !0o022));
        }
    }
}

#[cfg(not(unix))]
fn strip_world_group_write_path(_path: &Path) {}

pub fn atomic_write(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent).map_err(|e| format!("mkdir {}: {e}", parent.display()))?;
    let pid = std::process::id();
    for _ in 0..32 {
        let seq = ATOMIC_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp = parent.join(format!(".bordeaux-tmp.{pid}.{seq}"));
        match OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Ok(mut fh) => {
                let res = fh
                    .write_all(data)
                    .and_then(|()| fh.sync_all())
                    .map_err(|e| format!("write {}: {e}", tmp.display()));
                drop(fh);
                if let Err(err) = res {
                    let _ = fs::remove_file(&tmp);
                    return Err(err);
                }
                strip_world_group_write_path(&tmp);
                if let Err(err) = fs::rename(&tmp, path) {
                    let _ = fs::remove_file(&tmp);
                    return Err(format!(
                        "rename {} -> {}: {err}",
                        tmp.display(),
                        path.display()
                    ));
                }
                return Ok(());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("create temp {}: {e}", tmp.display())),
        }
    }
    Err(format!(
        "exhausted temp file attempts for {}",
        path.display()
    ))
}

fn xdg_data_dirs() -> Vec<PathBuf> {
    env::var_os("XDG_DATA_DIRS")
        .filter(|v| !v.is_empty())
        .map(|raw| {
            env::split_paths(&raw)
                .filter(|p| !p.as_os_str().is_empty())
                .collect()
        })
        .unwrap_or_default()
}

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
        let mut dirs = vec![
            self.data_dir.join("gnome-shell/extensions"),
            PathBuf::from("/usr/local/share/gnome-shell/extensions"),
            PathBuf::from("/usr/share/gnome-shell/extensions"),
        ];
        for base in xdg_data_dirs() {
            let cand = base.join("gnome-shell/extensions");
            if !dirs.contains(&cand) {
                dirs.push(cand);
            }
        }
        dirs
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
    let mut candidates = vec![
        data_dir.join("bordeaux-gnome"),
        PathBuf::from("/usr/local/share/bordeaux-gnome"),
        PathBuf::from("/usr/share/bordeaux-gnome"),
    ];
    for base in xdg_data_dirs() {
        let cand = base.join("bordeaux-gnome");
        if !candidates.contains(&cand) {
            candidates.push(cand);
        }
    }
    candidates.into_iter().find(|cand| is_repo_root(cand))
}
