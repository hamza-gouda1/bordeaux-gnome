# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| `0.4.x` / `main` | Yes |
| `< 0.4.0` | No (upgrade to `0.4.x`) |

## Reporting a Vulnerability

Please report security issues privately using GitHub's **Report a vulnerability** button on the repository **Security** tab, or email **Hamza Gouda** at `<hraafat357@gmail.com>`. Do not open public issues for exploitable bugs.

## Scope & Trust Boundaries

### User-Space Installation (`install.sh`, `uninstall.sh`, `bordeaux-studio`, `bordeaux-ctl`)

- `install.sh` runs unprivileged as the current user and writes only inside `$HOME` (`~/.local/share`, `~/.config`, `~/.local/state/bordeaux-gnome`, and `~/.local/bin`).
- Every modified setting or file is snapshotted first under `~/.local/state/bordeaux-gnome/backup/` so `uninstall.sh` can restore the prior desktop state without deleting pre-existing user files.
- Copied themes, icons, sounds, wallpapers, and extension files are normalized to non-group/world-writable modes (`0644` / `0755`).

### Privileged Boot & GDM Installation (`install-boot.sh`, `pkexec`)

- `install-boot.sh` is the only component that modifies system directories (`/boot/grub*`, `/etc/default/grub*`, `/usr/share/plymouth`, `/usr/share/gnome-shell`, `/var/lib/bordeaux-gnome/boot-backup`) and requires root (`sudo` or `pkexec`).
- When executing as root (`uid == 0`), `install-boot.sh` pins `PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`, unsets `PYTHONPATH`, `PYTHONHOME`, and `PYTHONSTARTUP`, invokes `python3 -I`, stages temporary GDM gresource builds inside a private `mktemp -d` directory, installs assets with `0644` modes, and snapshots originals into root-only `/var/lib/bordeaux-gnome/boot-backup` (`0700`) with automatic rollback on failure.
- When **Bordeaux Atelier Studio** triggers boot installation via `pkexec`, system-owned `/usr/local/share/bordeaux-gnome` or `/usr/share/bordeaux-gnome` paths are preferred when present, and Polkit prompts for explicit administrator authentication.

### GNOME Shell Extensions (`bordeaux-aura`, `focus-keys`)

- Neither extension makes network requests, opens sockets, or collects telemetry.
- `bordeaux-aura@hamza-gouda` declares `unlock-dialog` session mode solely so `lockscreen.js` can apply the active Bordeaux variant's lock stylesheet (and optional ceremonial clock styling) while the screen is locked. It does not read notifications, clipboard contents, or user windows in `unlock-dialog` mode.
- `focus-keys@hamza-gouda` runs in `user` session mode only and restricts accelerator matching to configured `.desktop` entries and Show Desktop window state on the active session.

### Flatpak & Snap Permissions

- Flatpak theming (`install.sh --flatpak`, Studio Ecosystem toggle, or `packaging/flatpak/apply-overrides.sh`) grants **read-only** (`:ro`) user overrides exclusively for `xdg-config/gtk-3.0`, `xdg-config/gtk-4.0`, `xdg-data/themes`, and `xdg-data/icons`. `install.sh --flatpak` also sets `GTK_THEME` to the detected base GTK theme unless already customized, whereas `packaging/flatpak/apply-overrides.sh --enable` leaves `GTK_THEME` unset by default (accepting an optional theme argument) so Libadwaita GTK 4 apps preserve native Dark Style syncing via `xdg-config/gtk-4.0:ro`. Broad overrides such as `--filesystem=home` or `--filesystem=host` are never requested.
- Firefox profile styling (`--apps`) installs only `chrome/userChrome.css` and enables `toolkit.legacyUserProfileCustomizations.stylesheets` in `user.js` inside existing user/Flatpak/Snap Firefox profiles, backed up per profile ID for `uninstall.sh`.

### Hardware Companion Scope (`tools/sync_tuf_palette.py`)

- `tools/sync_tuf_palette.py` is strictly display-free and unprivileged. It reads `tokens/tokens.toml` from an explicit `--source` checkout and writes only generated palette constants/CSS blocks into an explicit `--target` Asusius checkout. It does not touch sysfs, ACPI, kernel interfaces, or hardware devices.
