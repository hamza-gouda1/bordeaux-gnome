# Release checks

This is the record for v0.3.1 (Bordeaux Atelier v3). Run `tools/check.sh` and
`tools/shell_qa.py --variant all` for current results.

Reviewed on 2026-12-04 for GNOME Shell 46 (46.0) on Ubuntu 24.04 (Wayland).

- `tools/check.sh`: all 20 checks pass cleanly. CI runs the same checks, plus
  the Studio refresh test on an offscreen display.
- Generated outputs: all 36 theme, preset, terminal and follow files and all 37
  cross-app files are current. Icon, boot, palette and Studio swatch drift is tested.
- GTK stylesheets: every theme sheet and Studio's own load without errors in GTK's own
  parser (`GTK 3.24` and `GTK 4.14.5`).
- Declared contrast checks: 327/327 meet their text (4.5:1) or UI (3:1) threshold.
  They include tinted surfaces and measured lock-screen references.
- Extension & core logic: 403 GJS assertions pass across colour, modules, focus,
  liquid logic, show-desktop and theme-following tests, alongside 18 Python tests,
  6 Rust `bordeaux-core` tests and `cargo clippy -- -D warnings`. All extension
  GSettings schemas validate with `--strict`.
- Installer: install, variant switch, reinstall and uninstall pass in a temporary home.
  Files added or modified in shared app folders survive an uninstall, and so do saved
  Studio presets.
- GDM: a failed build leaves the current theme in place (temporary paths, no root).
- Shell QA (`tools/shell_qa.py --variant all`): every scene passes for `Bordeaux`,
  `Oxblood-Noir` and `Merlot-Day`, including dock hover/menu, idle & hover-sweep CPU
  (CPU ticks per 4 s, aura on vs off: idle 6–7 vs 6–7, hover sweep 65–81 vs 49–64),
  Quick Settings submenus,
  notifications & calendar, OSDs, overview, app grid & folders, Alt-Tab, workspace
  switcher, run dialog, end-session, focus keys, show desktop, dark/light following,
  and lock/unlock — with `bordeaux-aura` active (state `1`), `errors: []`, zero
  extension critical warnings and uniform `11px` dock margins. The only critical
  line in each log is GNOME Shell's own `unlockDialog` "incorrect pop" during
  headless teardown, with no extension frame in its stack.
- Quick Settings layout, measured in every variant at 1920x1200 and for Bordeaux
  and Merlot-Day at 2560x1600: 17 px padding on all four sides, a 12 px gap below
  the right island, the right edge flush with the island (0 px), no content
  overflowing the liquid and 10 liquid cards.

## Not covered

- GNOME Shell 47, 48 and 49 are declared in `metadata.json` but were not booted
  live in this pass.
- TUF Control scenes (`profile-osd`, `gesture-drag`) in `tools/shell_qa.py` were
  skipped because the sibling `tuf-control-quick@hamza-gouda` source directory was not
  present; sibling `sync_tuf_palette.py` sync in Asusius should be run separately.
- Multi-extension Hippocrene live rendering was not booted alongside `bordeaux-aura`
  inside the headless QA run (center-notch yield `.hippocrene-joined` logic is
  verified by unit tests in `tests/test_liquid_logic.js`).
- Boot checks cover dry runs, isolated backup and restore, and an unprivileged GDM
  build; real-hardware GRUB/Plymouth/GDM frames and high-refresh VRR monitors were not
  tested in this run.
- Overview and lock-screen contrast is measured on the shipped wallpapers. Check any
  other wallpaper by eye.

To repeat the visual checks:

```sh
python3 tools/shell_qa.py --variant all --out /tmp/bordeaux-shell-review
```

The harness limits its scope to 1500 MB and disables swap for that scope.
