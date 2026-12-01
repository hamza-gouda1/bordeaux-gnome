# Release checks

This is the record for v0.2.1. Its counts describe that release, not later changes on
`main`. Run `tools/check.sh` and `tools/shell_qa.py --variant all` for current results.

Reviewed on 2026-12-01 for GNOME Shell 46 on Ubuntu 24.04 (Wayland).

- `tools/check.sh`: all 19 checks pass. CI runs the same checks, plus the Studio
  refresh test on an offscreen display.
- Generated outputs: all 36 theme, preset, terminal and follow files and all 37
  cross-app files are current. Icon, boot, palette and Studio swatch drift is tested.
- GTK stylesheets: every theme sheet and Studio's own load without errors in GTK's own
  parser (GTK 3.24 and 4.14). On GTK 4.14 a set of common widgets renders exactly as
  in v0.2.0. In the GNOME 50 and 51 runtimes (GTK 4.22 and 4.24) the GTK 4 sheets also
  load without errors, and the accent fill and its text are ours, even with another
  system accent.
- Declared contrast checks: 327/327 meet their text (4.5:1) or UI (3:1) threshold.
  They include tinted surfaces, and measured lock-screen references.
- Extension logic: 354 assertions pass across colour, modules, focus, show-desktop and
  theme-following tests. The schemas validate.
- Installer: install, variant switch, reinstall and uninstall pass in a temporary home.
  Files the user adds to or changes in shared app folders survive an uninstall, and so
  do saved Studio presets.
- GDM: a failed build leaves the current theme in place (temporary paths, no root).
- Shell QA: every scene passes for Bordeaux, Oxblood-Noir and Merlot-Day, including
  lock and unlock, with no crashes, Aura errors or GTK theme parser errors. The
  screenshots are from the v0.2.0 run.
- After a new login on the maintainer's GNOME 46 desktop, v0.2.0's extensions were
  active, and the Shell log showed no extension errors. They are unchanged in v0.2.1.

## Not covered

- GNOME Shell 47, 48 and 49 are declared but have not been run. Support for the GNOME 48
  unredirect change has a unit test only. For their GTK accent, only the source of
  Libadwaita 1.6.0, 1.7.0 and 1.8.0 was checked.
- Boot checks cover dry runs, isolated backup and restore, and an unprivileged GDM
  build. The GRUB, Plymouth and GDM screens of this release have not been seen on a
  real boot.
- Headless renders use isolated fake services. They cannot check physical shortcuts,
  touchpad feel, or performance on a real GPU or high-refresh display.
- Overview and lock-screen contrast is measured on the shipped wallpapers. Check any
  other wallpaper by eye.

To repeat the visual checks:

```sh
python3 tools/shell_qa.py --variant all --out /tmp/bordeaux-shell-review
```

The harness limits its scope to 1500 MB and disables swap for that scope.
