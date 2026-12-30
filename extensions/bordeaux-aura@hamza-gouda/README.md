# Bordeaux Aura

GNOME Shell 46–49 companion extension for **Bordeaux GNOME** providing direct-stage GLSL liquid top-bar notches and floating slabs, radial SDF icon halos, analytical spring motion, tabular slider readouts, automatic light/dark variant following, and lock-screen theming.

## Components

- **Direct-stage GLSL liquid optics (`liquidNotch.js`, `liquidShaders.js`, `liquidLogic.js`).** Renders specular liquid glass behind `#panelLeft`, `#panelCenter`, and `#panelRight`, pours into Quick Settings and Calendar via an analytical spring metaball (`0.28s` in `liquid`), styles floating slabs (Quick Settings, Calendar, Dock, OSDs, Alt-Tab, Notification Banners, Workspace Switcher, Screenshot UI), and emits interactive shockwaves. Yields `#panelCenter` automatically when Hippocrene joins the top bar. Timelines stop once springs settle so idle overhead stays at `0 fps` unless `liquid-ambient` is enabled. A bundled `stylesheet.css` keeps `.bordeaux-liquid-*` transparency rules coherent even when `User Themes` is off, with defensive GNOME 46–49 guards (`NotificationMessageGroup` + `_messageView`, `Main.brightnessManager`, optional `_proxy`).
- **Icon aura (`auraShader.js`, `colour.js`, `extension.js`).** Samples each app icon at 32 px in OKLCH (`L` clamped to `0.62–0.74` on dark / `0.66–0.76` on light, `C` capped at `0.12` / `0.11`, hue pulled 15% toward `accent`), rendering radial SDF halos via `AuraGlowEffect` (or CSS fallback) behind Ubuntu Dock / Dash to Dock, lazy App Grid icons and folders, and Alt-Tab items. Icons themselves are never recoloured.
- **Motion engine & tiling seam snap (`motion.js`, `motionLogic.js`).** Seven motion profiles (`liquid`, `silk`, `spring`, `cinema`, `atelier`, `velvet`, `crisp`), synchronous non-Overview window mapping, and `fix-tiled-resize-gap` to close 1–12 px seams between side-by-side tiled windows after `grab-op-end`.
- **Atelier chrome & readouts (`chrome.js`, `chromeLogic.js`).** Cairo specular top-edge bevel fallback when liquid surfaces are disabled (`specular-bevels` sensitivity in Preferences disables cleanly while `liquid-surfaces` is on), plus tabular `Geist Mono` percentage readouts on Quick Settings sliders and OSDs.
- **Light/dark following (`follow.js`, `followApply.js`, `variants/*.json`).** Switches Shell/GTK themes, terminal profiles, wallpaper, and accent when `org.gnome.desktop.interface color-scheme` changes. Keys holding custom user values outside Bordeaux's presets are never overwritten.
- **Dynamic lock screen (`lockscreen.js`, `lockscreenLogic.js`).** Loads the active variant's lock stylesheet in `unlock-dialog` mode, with an optional serif clock (`ceremonial-display`).

## Session Modes & Privacy

- **`user`:** Runs dock/grid/switcher aura, liquid notches/slabs, motion curves, live readouts, and theme following.
- **`unlock-dialog`:** Used strictly by `lockscreen.js` to apply the active Bordeaux variant's lock-screen stylesheet (and optional ceremonial clock styling) while the screen is locked. No user notifications, clipboard data, or window lists are read or retained in `unlock-dialog` mode, and no network requests are ever made.

## Settings (`org.gnome.shell.extensions.bordeaux-aura`)

| Key | Type | Default | Description |
|---|---|---|---|
| `enabled` | `b` | `true` | Master toggle for aura, motion, highlights, and readouts |
| `intensity` | `i` | `38` | Aura opacity (`0–100`; `38` matches the design spec) |
| `hover-boost` | `d` | `1.6` | Opacity multiplier on pointer hover (`1.0–3.0`) |
| `only-on-hover` | `b` | `false` | Hide icon aura until hovered |
| `blur-radius` | `i` | `22` | Halo blur radius in px at 48 px icon size (`0–48`) |
| `accent` | `s` | `'#9E2A47'` | Target tint `#RRGGBB` (`#9E2A47`, `#A82A3E`, `#7A1C34`) |
| `theme-mode` | `enum` | `'auto'` | Clamps polarity: `'auto'`, `'dark'`, `'light'` |
| `follow-color-scheme` | `b` | `false` | Sync desktop variant with Dark Style (`install.sh` enables this) |
| `dark-variant` | `s` | `'Bordeaux'` | Dark variant (`'Bordeaux'` or `'Oxblood-Noir'`) |
| `light-variant` | `s` | `'Merlot-Day'` | Light variant (`'Merlot-Day'`) |
| `thick-animations` | `b` | `true` | Enable weighted Atelier motion curves across the Shell |
| `animation-profile` | `enum` | `'silk'` | `'liquid'`, `'silk'`, `'spring'`, `'cinema'`, `'atelier'`, `'velvet'`, `'crisp'` |
| `fix-tiled-resize-gap` | `b` | `true` | Snap 1–12 px gaps between adjacent tiled windows after resize |
| `specular-bevels` | `b` | `true` | Cairo top-edge catchlights when liquid surfaces are off |
| `live-readouts` | `b` | `true` | Tabular `Geist Mono` percentages on sliders and OSDs |
| `app-grid-aura` | `b` | `true` | Extend icon aura to Overview App Grid icons and folders |
| `alt-tab-aura` | `b` | `true` | Extend icon aura to Alt-Tab / window switcher popups |
| `lock-screen-theme` | `b` | `true` | Apply active variant stylesheet in `unlock-dialog` mode |
| `ceremonial-display` | `b` | `false` | Use Bitstream Charter / Georgia / system serif for the lock-screen clock |
| `liquid-surfaces` | `b` | `true` | Direct-stage GLSL SDF liquid Shell surfaces |
| `liquid-notches` | `b` | `true` | Liquid top-bar islands and pours |
| `liquid-pour` | `b` | `true` | Metaball notch-to-popup pour animation |
| `liquid-ripples` | `b` | `true` | Interactive specular shockwave ripples |
| `liquid-ambient` | `b` | `false` | Gentle idle shimmer at rest (`false` enforces `0 fps` idle) |
| `liquid-intensity` | `i` | `70` | Marbled depth and rim glow intensity (`0–100`) |
| `shader-aura` | `b` | `true` | Render icon halos via `AuraGlowEffect` shader instead of CSS |

## Manual Installation & Removal

### Install

```bash
dest=~/.local/share/gnome-shell/extensions/bordeaux-aura@hamza-gouda
mkdir -p "$dest" && cp -r extensions/bordeaux-aura@hamza-gouda/. "$dest"
glib-compile-schemas "$dest/schemas"
# On Wayland, log out and back in so GNOME Shell discovers the new extension:
gnome-extensions enable bordeaux-aura@hamza-gouda
```

`schemas/gschemas.compiled` is a build product and is not committed to git.

### Uninstall

```bash
gnome-extensions disable bordeaux-aura@hamza-gouda
rm -rf ~/.local/share/gnome-shell/extensions/bordeaux-aura@hamza-gouda
dconf reset -f /org/gnome/shell/extensions/bordeaux-aura/
```

If installed via the repository `./install.sh`, use `./uninstall.sh` to restore your prior settings and backups cleanly.

## Tests

```bash
gjs -m tests/test_aura_colour.js
gjs -m tests/test_atelier_modules.js
gjs -m tests/test_liquid_logic.js
gjs -m tests/test_theme_follow.js
python3 tests/test_follow_json.py
```

For full headless Shell verification, run `python3 tools/shell_qa.py --variant all`.

License: GPL-3.0-or-later. © 2026 Hamza Gouda.
