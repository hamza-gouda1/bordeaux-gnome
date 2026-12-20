# Screenshots

Run `python3 tools/shell_qa.py --variant all --out /tmp/bxqa-audit --publish screenshots` to refresh the gallery and Studio’s desktop previews. The private GNOME Shell 46 session uses Ubuntu Dock, Blur my Shell, Just Perfection and Bordeaux Aura. Networks, devices, battery state, user details and notifications are test fixtures.

The three variants share the same 14 views. Use the prefix `bordeaux-`, `oxblood-noir-` or `merlot-day-` with the following filenames.

| Area | Views |
|---|---|
| Desktop | `desktop`, `dock`, `overview`, `app-grid`, `search` |
| Quick Settings | `quick-settings`, `qs-wi-fi`, `qs-bluetooth` |
| Messages and feedback | `calendar`, `notification`, `osd`, `alt-tab` |
| Session | `end-session`, `lock` |

The gallery contains 42 captures at up to 1920 pixels wide. The exporter keeps PNGs when they fit the size budget and uses JPEG for larger views. Dock crops include the shadow margin. Submenu crops include the controls below the expanded section.

The lock screens are styled by Bordeaux Aura, which loads the active variant's lock stylesheet because User Themes is off while the screen is locked. The icons are `Bordeaux-Folders` and `Bordeaux-Folders-Light`. The window contents (Files, Terminal, Calculator) are GTK apps, not the shell theme.

The mock-ups in `docs/v2-previews/` are early design studies, not the shipped look.
