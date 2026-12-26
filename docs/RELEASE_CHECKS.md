# Release checks

This is the current verification record for `v0.4.7` (joined center-notch calendar popover centering, slim wine-tinted scrollbars, notification scrollbar gutter and controls spacing, softened active clock pill and 14 px unread indicator dot, anchor teardown guards, and scrollable/joined-notch calendar QA). Run `bash tools/check.sh` and `python3 tools/shell_qa.py --variant all` for live results.

Verified on 2026-12-27 on Ubuntu 24.04 (`Python 3.12.3`, `gjs 1.80.2`, `cargo 1.100.1`, `glib-compile-schemas 2.80.0`, `desktop-file-validate 0.27`, `appstreamcli 1.0.2`).

- `tools/check.sh`: **31/31** checks pass (including `shell qa runner tests` 11/11, `test_liquid_logic.js` 174/174, `rustfmt`, `rust tests`, `clippy`, and `release archive`).
- Declared contrast checks: **399/399** pairs meet their text (`4.5:1`) or UI (`3.0:1`) threshold, including the wine-tinted scrollbar and notification indicator pairs across all three variants (`tools/check_contrast.py`).
- Headless GNOME Shell 46 visual & motion QA (`tools/shell_qa.py --variant all`):
  - **114/114** motion trace checks pass (**38/38** per variant across `Bordeaux`, `Oxblood-Noir`, and `Merlot-Day`), **0** idle shader callbacks, and zero offending `shell.log` lines.
  - `calLayout` (10 scrollable notifications) passes on all three variants: `cards=10`, `vscroll=10px`, `gap=20px`, `cardScrollbarOverlapPx=0`, `controlsOverlapPx=0`, `indicatorBox=14×14`, `centerDeltaPx=-0.5px`.
  - `calJoinedLayout` (simulated joined center notch + unjoin restore) passes on all three variants: `centerDeltaPx=-0.5px`, `clockDeltaPx=106.5px`, `notchGap=12px`, `anchoredToCenter=True`, `restoredAnchor=True`, `restoredCenterDeltaPx=-0.5px`.
  - `dockAutohideSlab` offscreen-FBO regression passes on all three variants (`offMonitor=True`, `edgeSlabOffMonitor=True`, `hasLiquidHost=True`, `hasLiquidSlab=True`, `dashOffscreenRedirect=True`, `n=13394`): Bordeaux `meanRgbDist=30.5`, `opaqueFrac=1.00`; Oxblood Noir `meanRgbDist=23.6`, `opaqueFrac=1.00`; Merlot Day `meanRgbDist=92.0`, `opaqueFrac=1.00`.
  - `dockRebaseRecovery` passes on all three variants (`rebuilt=True`, `slab=True`, `icons=9`).
  - `overviewSwipeUp` passes on all three variants (`watchersAfterHide=0`).
  - Idle aura CPU ticks over 4 s: Bordeaux `0 on / 7 off`, Oxblood Noir `0 on / 1 off`, Merlot Day `1 on / 0 off`.
- Rust workspace (`studio/`): `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --locked --workspace` pass (`14` passed, `1` display-gated ignored).
- Packaging & metadata: `desktop-file-validate`, `appstreamcli validate --no-net`, `glib-compile-schemas --strict --dry-run`, `shellcheck`, packaging manifest consistency checks (`flake.nix`, `PKGBUILD`, Deb `control`/`rules`, RPM `.spec`), and deterministic `tools/release_archive.py --check` all pass cleanly.
- Installer & boot: install, variant switch, reinstall, Flatpak/profile-keyed browser asset staging, and uninstall pass in a temporary home (`tests/test_install.sh`), and `BORDEAUX_BOOT_ROOT` mock-root tests verify GRUB config generation, Plymouth rollback on failure, and `gdm-direct` backup restoration (`tests/test_boot.sh`).

## Not Covered in Headless / Static Environment

- **GNOME Shell 47, 48, and 49 live sessions:** Declared in `metadata.json` with defensive API guards (`NotificationMessageGroup` + `_messageView`, `Main.brightnessManager`, optional `_proxy`, `Gtk.ShortcutLabel` fallback), while automated headless QA runs on GNOME Shell 46.
- **TUF Control sibling scenes:** `profile-osd` and `gesture-drag` in `tools/shell_qa.py` require a sibling `tuf-control-quick@hamza-gouda` checkout (configurable via `BORDEAUX_TUF_EXT`); sibling `tools/sync_tuf_palette.py` sync in Asusius runs separately.
- **Real hardware boot/GDM & high-refresh VRR monitors:** Boot checks cover `--dry-run`, isolated `BORDEAUX_BOOT_ROOT` backup/restore, and unprivileged GDM resource checks rather than physical GRUB/Plymouth frame capture.

To repeat the visual checks:

```sh
python3 tools/shell_qa.py --variant all --out /tmp/bordeaux-shell-review
```

The harness limits its scope to 1500 MB and disables swap for that scope.
