# Release checks

This is the record for `v0.4.0-dev` (Bordeaux Atelier v3 audit pass). Run `tools/check.sh` and `tools/shell_qa.py --variant all` for current results.

Verified on 2026-12-06 on Ubuntu 24.04 (`Python 3.12.3`, `gjs 1.80.2`, `cargo 1.99.1`, `glib-compile-schemas 2.80.0`, `desktop-file-validate 0.27`, `appstreamcli 1.0.2`).

- `tools/check.sh`: all 30 checks pass cleanly. CI runs the same suite, workflow YAML validation, and the Studio refresh test on an offscreen Broadway display.
- Generated outputs: 39 theme/preset/terminal/follow files (`tools/build.py --check`), 52 cross-app files (`tools/make_apps.py --check`), boot assets (`tools/make_boot.py --check`), `docs/palette.svg` (`tools/make_palette.py --check`), 5 icon themes & 5 cursor themes (`tools/make_icons.py --check`), 21 sound clips & `index.theme` (`tools/make_sounds.py --check`), and 16 wallpapers & 2 dynamic XML templates (`tools/make_wallpapers.py --check`) are all verified current.
- Declared contrast checks: **375/375** pairs meet their text (`4.5:1`) or UI (`3.0:1`) threshold, including tinted, disabled, and measured lock-screen references (`tools/check_contrast.py`).
- Extension & core logic: **435** GJS assertions pass (`test_atelier_modules.js` 104, `test_aura_colour.js` 115, `test_focus_keys.js` 61, `test_liquid_logic.js` 60, `test_show_desktop.js` 15, `test_theme_follow.js` 80), alongside **24** Python unit tests (`unittest discover -s tests`), `test_shell_css.py`, `test_follow_json.py`, `test_shell_qa.py`, **8** Rust `bordeaux-core` tests, `cargo fmt --check`, and `cargo clippy -- -D warnings`.
- Headless GNOME Shell 46 QA (`tools/shell_qa.py --variant all --out /tmp/bxqa-audit --publish screenshots`): **passed** across all three variants (`Bordeaux`, `Oxblood-Noir`, `Merlot-Day`), publishing **26** refreshed captures to `screenshots/`:
  - Quick Settings & Calendar geometry: `cards=10`, `overflow=0px`, `minInset=17px`, `notchGap=11px`, `calCards=6`, `screenshot capture notch=56px`.
  - Top-bar active pill geometry & chroma guard: `h=30/56px` across `calendar`, `quick-settings`, `scheme-dark`, and `scheme-light`; `redFraction <= 0.04` and `redExcess <= 18.1` (zero solid-red oval clipping).
  - Rendered popover WCAG contrast (0.5% quantile sampling): Quick Settings (`14.40:1` Bordeaux, `15.65:1` Oxblood Noir, `8.97:1` Merlot Day) and Calendar (`12.77:1` Bordeaux, `13.53:1` Oxblood Noir, `12.40:1` Merlot Day).
  - Idle aura CPU ticks over 4 s: `5 on / 5 off` (Bordeaux, Oxblood Noir) and `4 on / 6 off` (Merlot Day); zero extension, shader, or theme errors in `shell.log`.
- Packaging & metadata: `desktop-file-validate`, `appstreamcli validate --no-net`, `glib-compile-schemas --strict --dry-run`, `shellcheck`, and deterministic `tools/release_archive.py --check` all pass cleanly.
- Installer & boot: install, variant switch, reinstall, Flatpak/browser asset staging, and uninstall pass in a temporary home (`tests/test_install.sh`, `tests/test_boot.sh`). Files added or modified in shared app folders survive an uninstall, as do saved Studio presets.

## Not Covered in Headless / Static Environment

- **GNOME Shell 47, 48, and 49 live sessions:** Declared in `metadata.json` with defensive API guards (`_messageView`, optional `_proxy`, `Gtk.ShortcutLabel` fallback), while automated headless QA runs on GNOME Shell 46.
- **TUF Control sibling scenes:** `profile-osd` and `gesture-drag` in `tools/shell_qa.py` require a sibling `tuf-control-quick@hamza-gouda` checkout; sibling `tools/sync_tuf_palette.py` sync in Asusius should be run separately.
- **Real hardware boot/GDM & high-refresh VRR monitors:** Boot checks cover dry runs, isolated backup/restore, and unprivileged GDM resource checks rather than physical GRUB/Plymouth frames.

To repeat the visual checks:

```sh
python3 tools/shell_qa.py --variant all --out /tmp/bordeaux-shell-review
```

The harness limits its scope to 1500 MB and disables swap for that scope.
