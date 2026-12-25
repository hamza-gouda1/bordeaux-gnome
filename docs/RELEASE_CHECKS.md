# Release checks

This is the current verification record for `v0.4.6` (offscreen-FBO autohide dock liquid pill fix, joined Hippocrene center-notch clock menu pour, autohide dock offscreen-FBO regression test, Blur my Shell repeat-install idempotency fix, and refreshed `serde 1.0.230` lockfile). Run `bash tools/check.sh` and `python3 tools/shell_qa.py --variant all` for live results.

Verified on 2026-12-25 on Ubuntu 24.04 (`Python 3.12.3`, `gjs 1.80.2`, `cargo 1.100.1`, `glib-compile-schemas 2.80.0`, `desktop-file-validate 0.27`, `appstreamcli 1.0.2`).

- `tools/check.sh`: **31/31** checks pass (including `installer` after removing the redundant `pipeline_bordeaux_slab` prune in `install.sh`, `shell qa runner tests` 10/10, `test_liquid_logic.js` 157/157, `rustfmt`, `rust tests`, `clippy`, and `release archive`).
- Declared contrast checks: **390/390** pairs meet their text (`4.5:1`) or UI (`3.0:1`) threshold, including Merlot Day selected `fzf` match contrast at `5.34:1` (`tools/check_contrast.py`).
- Headless GNOME Shell 46 visual & motion QA (`tools/shell_qa.py --variant all`):
  - **114/114** motion trace checks pass (**38/38** per variant across `Bordeaux`, `Oxblood-Noir`, and `Merlot-Day`), **0** idle shader callbacks, and zero offending `shell.log` lines.
  - New `dockAutohideSlab` offscreen-FBO regression passes on all three variants (`offMonitor=True`, `edgeSlabOffMonitor=True`, `hasLiquidHost=True`, `hasLiquidSlab=True`, `dashOffscreenRedirect=True`): Bordeaux `meanRgbDist=30.5`, `opaqueFrac=1.00` (`n=13394`); Oxblood Noir `meanRgbDist=23.6`, `opaqueFrac=1.00` (`n=13394`); Merlot Day `meanRgbDist=92.0`, `opaqueFrac=1.00` (`n=13394`).
  - `dockRebaseRecovery` passes on all three variants (`rebuilt=True`, `slab=True`, `icons=9`).
  - Idle aura CPU ticks over 4 s: Bordeaux `0 on / 0 off`, Oxblood Noir `1 on / 0 off`, Merlot Day `1 on / 0 off`.
  - Quick Settings & Calendar geometry across all three variants: `cards=10`, `overflow=0px`, `minInset=17px`, `notchGap=11px`, `rightEdge=0px`, `calCards=6`, `screenshot capture notch=56px`.
  - Rendered popover WCAG contrast (0.5% quantile sampling): Quick Settings (`14.45:1` Bordeaux, `15.69:1` Oxblood Noir, `8.98:1` Merlot Day) and Calendar (`12.77:1` Bordeaux, `13.56:1` Oxblood Noir, `12.40:1` Merlot Day).
  - Note: on the initial 3-variant pass, `Merlot-Day` hit a headless startup-order timing race reporting `ubuntu-appindicators@ubuntu.com` in state `3` before `ubuntu-dock`/`ding`/`tiling-assistant` finished registering; the immediate `Merlot-Day` re-run passed cleanly (`QA checks passed`, exit 0).
- Rust workspace (`studio/`): `serde`, `serde_core`, and `serde_derive` updated from yanked `1.0.229` to `1.0.230`; `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace` pass (`14` passed, `1` display-gated ignored).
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
