# Screenshots

Rendered by `tools/shell_qa.py --variant all --out /tmp/qa --publish screenshots` in a headless GNOME Shell 46 (Ubuntu 24.04 session with Ubuntu Dock, Blur my Shell, Just Perfection, and Bordeaux Aura). The session is private: networks, Bluetooth devices, battery, user, and notifications are synthesized fixtures, so nothing here comes from a real desktop. Full-screen shots are JPEG (quality 90), crops are PNG; all are 1920 px wide or less and under 400 KB.

| Variant | Active Atelier v3 Captures |
|---|---|
| Bordeaux | `bordeaux-desktop`, `-dock`, `-quick-settings`, `-qs-wi-fi`, `-calendar`, `-notification`, `-osd`, `-overview`, `-search`, `-app-grid`, `-alt-tab`, `-end-session`, `-lock` |
| Oxblood Noir | `oxblood-noir-desktop`, `-quick-settings`, `-calendar`, `-overview`, `-lock` |
| Merlot Day | `merlot-day-desktop`, `-dock`, `-quick-settings`, `-calendar`, `-overview`, `-app-grid`, `-end-session`, `-lock` |

> **Note:** Legacy v2 captures (`bordeaux-follow-dark`, `bordeaux-follow-light`, `bordeaux-osd-profile`, `bordeaux-qs-performance`) remain in `screenshots/` from an earlier capture pass until the final Phase 4 headless QA screenshot refresh updates timestamps and prunes legacy files.

The lock screens are styled by Bordeaux Aura, which loads the active variant's lock stylesheet because User Themes is off while the screen is locked. The icons are `Bordeaux-Folders` and `Bordeaux-Folders-Light`. The window contents (Files, Terminal, Calculator) are GTK apps, not the shell theme.

The mock-ups in `docs/v2-previews/` are early design studies, not the shipped look.
