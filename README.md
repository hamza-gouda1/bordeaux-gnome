# Bordeaux GNOME

[![check](https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/check.yml/badge.svg)](https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/check.yml)
![GNOME 46–49](https://img.shields.io/badge/GNOME-46--49-8E2A44)
![Rust](https://img.shields.io/badge/Studio%20%26%20CLI-Rust%20%2F%20GTK4%20%2F%20Libadwaita-C9AE86)
![License](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)

A complete burgundy design system for the GNOME desktop (`v0.2.0` **Bordeaux Atelier v2**) — pairing architectural dark and light desktop themes with a native **Rust GTK 4 + Libadwaita 1.5 Control Center (`bordeaux-studio`)**, a native Rust CLI (`bordeaux-ctl`), **4× supersampled PyCairo vector cursors**, **architectural icon themes with monoline symbolics**, an **acoustic soundscape**, **24-hour dynamic wallpapers**, **cross-app palettes**, and a **RAM-conscious GNOME Shell motion & surface companion**.

All declared contrast pairs (243/243 across every variant) meet WCAG AA/AAA text or UI thresholds and are checked automatically in CI.

![Bordeaux desktop](screenshots/bordeaux-desktop.jpg)

| Quick Settings | Calendar and notifications | Overview |
|---|---|---|
| ![Bordeaux Quick Settings](screenshots/bordeaux-quick-settings.png) | ![Bordeaux calendar](screenshots/bordeaux-calendar.png) | ![Bordeaux overview](screenshots/bordeaux-overview.jpg) |
| ![Oxblood Noir Quick Settings](screenshots/oxblood-noir-quick-settings.png) | ![Oxblood Noir calendar](screenshots/oxblood-noir-calendar.png) | ![Oxblood Noir overview](screenshots/oxblood-noir-overview.jpg) |
| ![Merlot Day Quick Settings](screenshots/merlot-day-quick-settings.png) | ![Merlot Day calendar](screenshots/merlot-day-calendar.png) | ![Merlot Day overview](screenshots/merlot-day-overview.jpg) |

> Screenshots above are rendered deterministically in a headless GNOME Shell 46 by [`tools/shell_qa.py`](tools/shell_qa.py). See [`screenshots/`](screenshots/README.md).

## Variants & Palette

![Palette of the three variants](docs/palette.svg)

| Variant | Mode | Accent | Character |
|---|---|---|---|
| **Bordeaux** | dark | `#8E2A44` | wine-black surfaces, champagne-gold hairlines |
| **Oxblood Noir** | dark | `#A3283A` | near-black neutrals, sharper oxblood highlight |
| **Merlot Day** | light | `#7A1C34` | warm ivory paper whites, deep merlot accents |

## What's in Atelier v2

### 1. Native Rust Control Center (`bordeaux-studio`) & CLI (`bordeaux-ctl`)
Built in Rust (`studio/crates/{bordeaux-core,bordeaux-studio,bordeaux-ctl}`) talking directly to `libgio`, `gtk4`, and `libadwaita-1` with **zero background daemons** (`~809 KB` stripped GUI binary, `~944 KB` CLI binary, 0 MiB footprint when closed):
- **Atelier & Presets**: Live variant cards (*Bordeaux*, *Oxblood Noir*, *Merlot Day*), Dark Style following toggle, built-in presets (**Atelier v2 Signature**, **Atelier v1 Classic Saved**, **Quadrifoglio Dynamic**, **Ultra-Low RAM**), plus custom TOML snapshot saving under `~/.local/state/bordeaux-gnome/presets/`.
- **Motion & Aura**: Toggle & configure all **6 motion profiles**, resize-seam snapping, OKLCH dock/grid/Alt-Tab aura controls, Cairo bevels, and ceremonial lock clock.
- **Cursors & Icons**: Instant switching across all 5 cursor collections and 5 icon packs with live SVG previews.
- **Wallpapers**: Lazy-decoded thumbnail cards for **Drape (4K & low-RAM 1080p)**, **Cannocchiale**, **Scarpa**, and the **24-Hour Living Slideshow**.
- **Sound & Ecosystem**: Non-blocking soundscape preview buttons (`pw-play` / `paplay`), cross-app palette installer, Flatpak GTK CSS override toggle, and `pkexec` Boot/GDM trigger.
- **RAM & Doctor**: Live `/proc/<pid>/smaps_rollup` memory telemetry for `gnome-shell` + one-click Ultra-Low RAM diet + diagnostics.

### 2. PyCairo Precision Cursors & Architectural Icons
- **5 Cursor Themes** compiled cleanly into multi-size Xcursor binaries (`24`, `32`, `48` px, 85+ X11/Wayland/GTK4 resize & MD5 aliases, 12-frame animated dial for `watch` / `left_ptr_watch`):
  - **`Bordeaux-Cursor`** (*Obsidian & Alabaster v2 Default*) — deep obsidian fill (`#0F0C0D`) with pure alabaster rim (`#F6F3F1`) and garnet functional accents.
  - **`Bordeaux-Cursor-Light`** (*Porcelain & Espresso v2*) — crisp porcelain fill with deep espresso stroke.
  - **`Bordeaux-Cursor-Alabaster`** (*Pure Alabaster v2*) — high-visibility white pointer with obsidian rim.
  - **`Bordeaux-Cursor-Vintage{,-Light}`** (*Classic v1 Preserved*) — champagne-gold hairline variant kept selectable in Studio.
- **5 Icon Themes** pairing matte architectural folios with 16×16 pixel-snapped monoline `scalable/status/` and `scalable/places/` symbolics:
  - **`Bordeaux-Folders`** (*Smoked Alcantara v2 Default*) & **`Bordeaux-Folders-Light`** (*Ivory Linen v2*)
  - **`Bordeaux-Minimal`** (*Monochrome Graphite v2*)
  - **`Bordeaux-Folders-Classic{,-Light}`** (*Classic v1 Burgundy & Gold Preserved*)

### 3. Next-Gen Motion Engine, Resize-Seam Fix & Tiling Polish
- **6 Selectable Motion Profiles** (`motion.js` / `motionLogic.js`):
  - **v2 Profiles**: `silk` (recommended fluid `EASE_OUT_QUART` + `230ms`), `spring` (Quadrifoglio tactile `EASE_OUT_BACK` popups/dock), `cinema` (measured Grand Tourer `EASE_OUT_QUINT`).
  - **v1 Preserved**: `atelier`, `velvet`, `crisp`.
- **Synchronous Non-Overview Map**: Eliminates 1-frame popup flashes when opening windows on a clean desktop.
- **Tiled Resize Seam Snapper (`computeSeamSnap`)**: Closes 1–12 px gaps left between adjacent tiled windows (e.g., Chromium/Electron beside GTK 4) right after `grab-op-end` when `window-gap` is `0`.
- **Flush Tiled Window Corners & Accent Hint**: Removes corner gaps on tiled/maximized GTK 3/4 windows and replaces Ubuntu Tiling Assistant's orange active-window hint with each variant's Bordeaux/Oxblood/Merlot RGB accent.

### 4. Engineered for Minimal Shell RAM
- **Thin Cairo Specular Bevels**: Bevel `St.DrawingArea` overlays bind `POSITION` + `WIDTH` only (~34 px tall top band instead of full popup height — over **95% less** offscreen Cairo/Cogl allocation).
- **32 px Icon Colour Sampling**: Downsized OKLCH sampling buffer (`SAMPLE_SIZE = 32`, `MAX_CACHE = 96` entries).
- **Lazy App Grid Hooking**: App Grid glow actors aren't allocated at shell startup — deferred until Overview is actually opened (`showing` signal).
- **Idle Variant Eviction**: Variant JSON docs and compiled schema sources auto-evict 5 seconds after dark/light switches.

### 5. Audio, Cross-App Ecosystem, Lock Screen & Boot
- **Bordeaux Soundscape**: Damped rosewood, felt, and crystal Freedesktop audio clips (`sounds/bordeaux/stereo/*.oga`), including the tactile `audio-volume-change` detent.
- **Cross-App Palettes**: Generated directly from `tokens/tokens.toml` for **Ptyxis**, **Ghostty**, **Kitty**, **Alacritty**, **GtkSourceView 5**, **qt6ct**, **Kvantum**, **VS Code**, and **Chromium**.
- **Dynamic Lock Screen & Ceremonial Clock**: Safe `unlock-dialog`-scoped styling with optional **Bodoni Moda / Instrument Serif** clock display (`--ceremonial-font`).
- **Focus Keys**: Wayland-native raise-or-launch shortcuts plus animated **Show desktop**.
- **Boot & GDM (`install-boot.sh`)**: Optional GRUB menu, Plymouth splash, and reversible `--with-gdm` theme.

## Quick Start

Requirements: GNOME 46–49, **User Themes** extension (`sudo apt install gnome-shell-extensions`), `python3-gi`, `python3-cairo`, `python3-pil`, and `libgtk-4-dev libadwaita-1-dev` + Rust toolchain if building Studio.

```bash
git clone https://github.com/hamza-gouda1/bordeaux-gnome.git
cd bordeaux-gnome

# Recommended full Atelier v2 install (compiles native bordeaux-studio & bordeaux-ctl):
./install.sh --build-studio --wallpaper --icons --cursor --sounds --apps --ceremonial-font

# Or choose a lightweight / dynamic setup:
./install.sh --dynamic-wallpaper --icons --cursor --sounds --apps --ceremonial-font

# Launch the native GTK4 Control Center (or open "Bordeaux Atelier Studio" from App Grid):
bordeaux-studio

# Live CLI control:
bordeaux-ctl status
bordeaux-ctl motion silk       # silk | spring | cinema | atelier | velvet | crisp | off
bordeaux-ctl cursor Bordeaux-Cursor-Alabaster
bordeaux-ctl icons Bordeaux-Minimal
bordeaux-ctl preset list
bordeaux-ctl ram
bordeaux-ctl doctor

# Optional GRUB + Plymouth + reversible GDM login theme:
sudo ./install-boot.sh --with-gdm

# Restore everything cleanly:
./uninstall.sh
```

> Log out and back in once after first install so GNOME Shell loads `bordeaux-aura` and `focus-keys`. Cursors, icons, sounds, GTK colors, `tiling-assistant` hint, `bordeaux-studio`, and `bordeaux-ctl` apply immediately.

## Verification & Checks

```bash
python3 tools/build.py --check
python3 tools/make_apps.py --check
python3 tools/check_contrast.py
shellcheck -S warning install.sh uninstall.sh install-boot.sh bin/bordeaux-ctl tests/*.sh
python3 tests/test_shell_css.py
python3 tests/test_follow_json.py
python3 -m unittest discover -s tests
for f in extensions/*/*.js tests/*.js; do node --input-type=module --check < "$f"; done
for f in tests/*.js; do gjs -m "$f"; done
cargo test --workspace --manifest-path studio/Cargo.toml
cargo clippy --workspace --manifest-path studio/Cargo.toml -- -D warnings
bash tests/test_install.sh
bash tests/test_boot.sh
```

## License

GPL-3.0-or-later — see [`LICENSE`](LICENSE).
