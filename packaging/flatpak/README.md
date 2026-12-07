# Flatpak & Snap Integration

## Flatpak Apps

Flatpak applications run inside a sandbox that hides `~/.config/gtk-3.0`, `~/.config/gtk-4.0`, `~/.local/share/themes`, and `~/.local/share/icons` unless explicitly granted read-only access.

`install.sh` applies these user-level read-only overrides automatically whenever `flatpak` is installed (skip with `--no-flatpak`, or force with `--flatpak`):

- `xdg-config/gtk-3.0:ro`
- `xdg-config/gtk-4.0:ro`
- `xdg-data/themes:ro`
- `xdg-data/icons:ro`
- `GTK_THEME=<base GTK3 theme>` (optional; omitted by `apply-overrides.sh --enable` unless passed explicitly, so Libadwaita GTK 4 apps keep native Dark Style syncing via `xdg-config/gtk-4.0:ro`)

You can also toggle GTK CSS overrides in **Bordeaux Atelier Studio -> Ecosystem** or run:

```bash
./packaging/flatpak/apply-overrides.sh --enable             # recommended for Libadwaita + GTK 4 apps
./packaging/flatpak/apply-overrides.sh --enable Adwaita-dark # optional GTK 3 base theme override
./packaging/flatpak/apply-overrides.sh --status
./packaging/flatpak/apply-overrides.sh --disable
```

> Restart open Flatpak GTK 3 / GTK 4 applications after toggling overrides so they reload `~/.config/gtk-{3,4}.0/gtk.css`.

`uninstall.sh` resets only the overrides recorded by `install.sh`.

## Snap Apps (Ubuntu 24.04+)

Snap packages use AppArmor confinement and theme snaps (`gtk-common-themes`).

- **Snap Firefox:** `install.sh --apps` detects `~/snap/firefox/common/.mozilla/firefox/*/` profiles and installs `userChrome.css` + `user.js` directly.
- **Snap Chromium / Electron apps (VS Code):** Chromium's unpacked Atelier theme (`~/.local/share/bordeaux-gnome/chromium/Bordeaux-Atelier`) can be loaded via `chrome://extensions` with Developer Mode enabled; VS Code extensions under `~/.vscode/extensions` work natively without extra confinement overrides.
- **GTK Snap apps:** Set `org.gnome.desktop.interface color-scheme` (`prefer-dark` / `default`) so Snap portals mirror Bordeaux's light/dark polarity.
