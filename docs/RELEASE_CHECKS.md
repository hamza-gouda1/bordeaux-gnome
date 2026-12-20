# Release checks

This is the current verification record for `v0.4.5` (Atelier visual polish, Merlot Day & bright-surface contrast fixes, clipped slab shadow fix, synchronized menu reveal, Studio live previews, and 42 refreshed screenshots). Run `bash tools/check.sh` and `python3 tools/shell_qa.py --variant all` for live results.

Verified on 2026-12-20 on Ubuntu 24.04 (`Python 3.12.3`, `gjs 1.80.2`, `cargo 1.99.1`, `glib-compile-schemas 2.80.0`, `desktop-file-validate 0.27`, `appstreamcli 1.0.2`).

- `tools/check.sh`: **30/31** checks pass; the single pre-existing failure is the installer repeat-installation check reporting reordered Blur my Shell pipeline entries (reproduced on untouched `4a1b60e`).
- Declared contrast checks: **390/390** pairs meet their text (`4.5:1`) or UI (`3.0:1`) threshold, including Merlot Day selected `fzf` match contrast at `5.34:1` (`tools/check_contrast.py`).
- Headless GNOME Shell 46 visual & motion QA (`tools/shell_qa.py --variant all`): **114/114** motion trace checks pass across all three variants, **0** idle shader callbacks (menus open and closed), **42** refreshed screenshots in `screenshots/`, Merlot Day dock shadow edge discontinuity reduced from `26.83` to `1.07` (Bordeaux `6.2 → 1.1`, Oxblood Noir `4.9 → 0.8`), and shipped dark drapes unchanged on overview labels.
- Studio release binaries (`cargo build --release --locked --manifest-path studio/Cargo.toml`): `bordeaux-studio` (`863,896` bytes / `844 KiB`) and `bordeaux-ctl` (`865,832` bytes / `846 KiB`), with `cargo fmt --check`, `clippy --workspace --all-targets -- -D warnings`, **15** Rust tests (including isolated GTK test), and all 6 Studio pages verified at `980 px` and `420 px`.
- Headless GNOME Shell 46 `dock,overview,liquid-motion` QA (`tools/shell_qa.py --variant Bordeaux --scene dock,overview,liquid-motion`): `dockRebaseRecovery` (`rebuilt=True`, `hasLiquidHost=True`, `hasLiquidSlab=True`, `hasDashHook=True`, `iconAuraCount=9`), `overviewSwipeUp` (`enteredPicker=True`, `enteredAppGrid=True`, `returnedHidden=True`, `watchersAfterHide=0`, `overviewSearchAlignment` `deltaToClock=0px`), and `liquid-motion` **38/38** smoothness gates passing (`qs-open` `w=3.1%, h=3.5%, y=0.00px`, `qs-close` `min_h=18.83px, rebound_h=1.17px`, `qs-open-while-closing` `h_at_reopen=109.32px, delta=0.00px`, `qs-close-while-opening` `min_h=19.35px, rebound_h=0.65px`, `cal-open` `w=3.0%, h=3.4%, y=0.00px`, `cal-close` `min_h=18.42px, rebound_h=1.58px`), with zero `shell.log` warnings.
- Headless GNOME Shell 46 visual QA (`v0.4.0` baseline captures in `screenshots/`, 26 files across `Bordeaux`, `Oxblood-Noir`, `Merlot-Day`):
  - Quick Settings & Calendar geometry: `cards=10`, `overflow=0px`, `minInset=17px`, `notchGap=11px`, `calCards=6`, `screenshot capture notch=56px`.
  - Top-bar active pill geometry & chroma guard: `h=30/56px` across `calendar`, `quick-settings`, `scheme-dark`, and `scheme-light`; `redFraction <= 0.04` and `redExcess <= 18.1`.
  - Rendered popover WCAG contrast (0.5% quantile sampling): Quick Settings (`14.40:1` Bordeaux, `15.65:1` Oxblood Noir, `8.97:1` Merlot Day) and Calendar (`12.77:1` Bordeaux, `13.53:1` Oxblood Noir, `12.40:1` Merlot Day).
  - Idle aura CPU ticks over 4 s: `5 on / 5 off` (Bordeaux, Oxblood Noir) and `4 on / 6 off` (Merlot Day); zero extension, shader, or theme errors in `shell.log`.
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
