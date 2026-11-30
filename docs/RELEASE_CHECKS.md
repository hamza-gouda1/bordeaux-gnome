# Release checks

This is the record for v0.1.1. Its counts describe that release, not `main`. Run
`tools/check.sh` and `tools/shell_qa.py --variant all` for current results.

Reviewed on 2026-11-04 for GNOME Shell 46.

- Generated outputs: all 18 current.
- Declared contrast checks: 198/198 unique meet their text or non-text threshold.
- Installer: temporary-home install, variant switch, reinstall and uninstall pass.
- Migration regressions: legacy original GTK backup survives an upgrade; GTK CSS
  edited after installation is preserved when the original file was absent.
- Boot snapshot tests pass without privileged actions.
- Extension logic: 256 assertions pass across colour, focus, show-desktop and
  theme-following tests; schemas validate and ShellCheck passes.
- Full headless Shell QA: all scenes pass for Bordeaux, Oxblood-Noir and Merlot-Day,
  including shortcuts, Show desktop, theme following, lock/unlock and backdrop metrics.
- Tracked-text scan found no real home paths or obvious credential patterns.

Headless renders exercise isolated fake services. They cannot establish physical
hotkey mapping, real touchpad feel, GPU compositor performance or boot appearance.
The lock screen keeps the session's stock theme because User Themes is disabled
while locked. No real hardware or boot settings were written during this review.

Boot validation covers dry runs and isolated backup/restore logic. Privileged
installation and the resulting GRUB/Plymouth appearance have not been tested on
a real boot. Physical touchpad feel and high-refresh-display performance also
remain live-session checks; headless tests cannot establish them.

To reproduce the visual checks:

```sh
python3 tools/shell_qa.py --variant all \
  --out /tmp/bordeaux-shell-review
```

The harness limits its scope to 1500 MB and disables swap for that scope.
