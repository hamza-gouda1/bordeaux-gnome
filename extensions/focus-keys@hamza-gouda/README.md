# Focus Keys

A GNOME Shell 46–49 extension for app shortcuts that behave like the dock and an animated **Show Desktop** shortcut. Press an app shortcut and the app comes to the front if it is already open (on any workspace, unminimized if needed), or starts if it is not. Press it again while focused to cycle through the app's windows.

## Why

A custom shortcut in GNOME Settings runs a command such as `gtk-launch app`. On Wayland that command has no activation token, so when the app is already running GNOME refuses to raise it and shows an "*App* is ready" notification instead. Focus Keys has GNOME Shell itself activate the window (the same mechanism used by the dock and `Alt+Tab`) or launch the `.desktop` entry with a valid activation context.

## Session Mode

Runs in `user` session mode only (not active on the lock screen) and makes no network requests.

## Shortcuts & Show Desktop

### App Shortcuts (`bindings`)

One GSettings key, `bindings`, holds each shortcut as `ACCELERATOR=desktop-id`:

```text
<Control>F9=spotify.desktop
<Shift><Super>XF86TouchpadOff=org.gnome.Calculator.desktop
```

Accelerators use GTK syntax. The desktop id is the filename of the app's `.desktop` file (in `~/.local/share/applications`, `/usr/share/applications`, or Flatpak/Snap export directories). The first entry for a given accelerator wins, and `cycle-windows` (default `true`) controls cycling across an app's windows.

Configure bindings in **Extensions -> Focus Keys -> Settings** (click **+** to pick an app and capture a shortcut, or type accelerator names such as `XF86Launch1` if another binding already grabs a key).

```bash
dir=~/.local/share/gnome-shell/extensions/focus-keys@hamza-gouda/schemas
GSETTINGS_SCHEMA_DIR=$dir gsettings set org.gnome.shell.extensions.focus-keys bindings \
  "['<Control>F9=spotify.desktop']"
```

A key already grabbed by a GNOME custom shortcut is not bound by Focus Keys (the Shell assigns each accelerator to a single owner); remove the conflicting shortcut first.

### Show Desktop (`show-desktop-shortcut`)

Off by default (`[]`). When bound, pressing the shortcut fades and minimizes visible windows on the active workspace and restores them on the next press, preserving hidden-window restore state across workspace switches and screen lock/unlock cycles. Native three-finger gestures remain untouched with GNOME. Grab conflicts are surfaced in Preferences as plain-text notices via the read-only `show-desktop-grab-status` key.

## Settings (`org.gnome.shell.extensions.focus-keys`)

| Key | Type | Default | Description |
|---|---|---|---|
| `bindings` | `as` | `[]` | List of `ACCELERATOR=desktop-id` entries |
| `show-desktop-shortcut` | `as` | `[]` | Accelerator(s) for animated Show Desktop / restore |
| `show-desktop-grab-status` | `as` | `[]` | Read-only status of the last Show Desktop grab check |
| `cycle-windows` | `b` | `true` | Cycle through the focused app's windows on repeat press |

## Manual Installation & Removal

### Install

```bash
dest=~/.local/share/gnome-shell/extensions/focus-keys@hamza-gouda
mkdir -p "$dest" && cp -r extensions/focus-keys@hamza-gouda/. "$dest"
glib-compile-schemas "$dest/schemas"
gnome-extensions enable focus-keys@hamza-gouda
```

When installed from the repository root via `./install.sh`, `<Control>F9=spotify.desktop` is added by default (pass `--no-shortcuts` to skip Focus Keys). Log out and back in once on Wayland so GNOME Shell discovers the new extension.

### Uninstall

```bash
gnome-extensions disable focus-keys@hamza-gouda
rm -rf ~/.local/share/gnome-shell/extensions/focus-keys@hamza-gouda
dconf reset -f /org/gnome/shell/extensions/focus-keys/
```

## How It Works & Tests

Each entry is registered via `global.display.grab_accelerator()` in `NORMAL` and `OVERVIEW` modes and handled through a single `accelerator-activated` listener. `disable()` ungrabs every accelerator and disconnects every signal.

```bash
gjs -m tests/test_focus_keys.js
gjs -m tests/test_show_desktop.js
```

Live headless accelerator injection is also covered by the `focus-keys` scene in `tools/shell_qa.py`.

License: GPL-3.0-or-later. © 2026 Hamza Gouda.
