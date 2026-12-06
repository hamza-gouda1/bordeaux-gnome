# Bordeaux GNOME

[![check](https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/check.yml/badge.svg)](https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/check.yml)
![GNOME 46–49](https://img.shields.io/badge/GNOME-46--49-8E2A44)
![Rust](https://img.shields.io/badge/Studio%20%26%20CLI-Rust%20%2F%20GTK4%20%2F%20Libadwaita-C9AE86)
![License](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)

A complete burgundy design system for the GNOME desktop (`v0.4.0-dev` **Bordeaux Atelier v3**), pairing wine-obsidian dark and frosted-porcelain light desktop themes with **direct-stage zero-FBO GLSL liquid top-bar notches, metaball pours and slabs**, a native **Rust GTK 4 + Libadwaita 1.5 Control Center (`bordeaux-studio`)**, a native Rust CLI (`bordeaux-ctl`), **4× supersampled PyCairo vector cursors**, **architectural icon themes with monoline symbolics**, an **acoustic soundscape**, **24-hour dynamic wallpapers**, **15 cross-app palettes**, and a **0 fps-idle GNOME Shell motion & surface companion**.

Every declared contrast pair across all three variants meets its WCAG 2.1 threshold (`4.5:1` for text, `3.0:1` for UI components): **375/375** pairs pass in `tools/check_contrast.py`, including tinted, disabled, and lock-screen surfaces.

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
| **Bordeaux** | dark | `#9E2A47` | wine-obsidian surfaces, neutral hairlines, gold for focus and place |
| **Oxblood Noir** | dark | `#A82A3E` | deeper obsidian-carbon neutrals, sharper oxblood highlight |
| **Merlot Day** | light | `#7A1C34` | warm ivory paper whites and frosted-porcelain light liquid, deep merlot accents |

## What's in Atelier v3 (`v0.4.0-dev`)

### 1. Direct-Stage GLSL Liquid Notches, Pours & Radial Shader Aura (`bordeaux-aura`)
Built with direct Compositor `Clutter.Effect` + `Cogl.PipelineNode` shaders (zero offscreen FBOs) and exact analytical damped springs:
- **Top-Bar Liquid Notches & Metaball Pours**: Renders specular liquid glass behind `#panelLeft`, `#panelCenter`, and `#panelRight` with integrated notch highlights, `0.45s` metaball pours into Quick Settings and Calendar, touch/click shockwaves, and `0 fps` rest once settled (`liquid-ambient` opt-in). Yields `#panelCenter` cleanly whenever Hippocrene joins the top bar.
- **Unified Floating Liquid Slabs**: Applies shared direct-stage liquid surfaces across Quick Settings, Calendar, Dock, OSDs, Alt-Tab, Notification Banners, Workspace Switcher, and Screenshot UI, with pointer-tracked card speculars (`0 fps` at rest) and dual dark / frosted-porcelain `Merlot Day` light shaders.
- **Standalone Surface CSS & Multi-Version Guards**: Bundles `.bordeaux-liquid-*` base rules in `extensions/bordeaux-aura@hamza-gouda/stylesheet.css` and defensive GNOME 46–49 API checks (`_messageView` fallback, optional `_proxy`).
- **Radial SDF Icon Aura (`AuraGlowEffect`)**: Replaces per-icon CSS `box-shadow` parsing across the Dock, lazy App Grid & folders, and Alt-Tab with a shared radial SDF pipeline using expanded paint volumes (with CSS fallback).

### 2. Native Rust Control Center (`bordeaux-studio`) & CLI (`bordeaux-ctl`)
Built in Rust (`studio/crates/{bordeaux-core,bordeaux-studio,bordeaux-ctl}`) talking directly to `libgio`, `gtk4`, and `libadwaita-1` with **zero background daemons** (each binary is under 1 MB, and nothing runs once closed):
- **Atelier & Presets**: Live variant cards (*Bordeaux*, *Oxblood Noir*, *Merlot Day*), Dark Style following toggle, built-in presets (**Atelier v3 (Liquid)**, **Atelier v2 Signature**, **Atelier v1 Classic Saved**, **Quadrifoglio Dynamic**, **Ultra-Low RAM**), plus custom TOML snapshot saving, inspection, and deletion under `~/.local/state/bordeaux-gnome/presets/`.
- **Motion, Liquid Optics & Aura**: Configure all **7 motion profiles**, Liquid Optics switches (notches, metaball pours, ripples, ambient flow, liquid intensity), shader vs. CSS icon aura, resize-seam snapping, OKLCH dock/grid/Alt-Tab aura controls, accent/theme-mode controls, Cairo bevel fallback, and ceremonial lock clock.
- **Cursors, Icons & Wallpapers**: Instant switching across all 5 cursor collections and 5 icon packs with live SVG previews, plus lazy-decoded wallpaper cards (**Drape 4K & 1080p**, **Cannocchiale**, **Scarpa**, and the **24-Hour Living Slideshow**).
- **Sound, Ecosystem, RAM & Doctor**: Non-blocking soundscape preview (`pw-play` / `canberra-gtk-play`), cross-app installer, Flatpak GTK override toggle, `pkexec` Boot/GDM trigger, live `/proc/<pid>/smaps_rollup` memory probe, and system diagnostics.
- **`bordeaux-ctl` CLI**: Supports `--json` machine-readable output (`status`, `preset list`, `preset show`, `apps status`, `ram`, `doctor`), `preset show <name>` and `preset delete <name>`, `switch`, `motion`, `icons`, `cursor`, `wallpaper`, and `apps install`.

### 3. PyCairo Precision Cursors & Architectural Icons
- **5 Cursor Themes** (`24`, `32`, `48` px multi-size Xcursor binaries, 82 X11/Wayland/GTK4 aliases, 12-frame animated dial for `watch` / `left_ptr_watch`):
  - **`Bordeaux-Cursor`** (*Obsidian & Alabaster v2 Default*) — deep obsidian fill (`#0F0C0D`) with pure alabaster rim (`#F6F3F1`) and garnet accents.
  - **`Bordeaux-Cursor-Light`** (*Porcelain & Espresso v2*) — crisp porcelain fill with deep espresso stroke.
  - **`Bordeaux-Cursor-Alabaster`** (*Pure Alabaster v2*) — high-visibility white pointer with obsidian rim.
  - **`Bordeaux-Cursor-Vintage{,-Light}`** (*Classic v1 Preserved*) — champagne-gold hairline variant kept selectable in Studio.
- **5 Icon Themes** pairing matte architectural folios with 16×16 monoline `scalable/status/` and `scalable/places/` symbolics:
  - **`Bordeaux-Folders`** (*Smoked Alcantara v2 Default*) & **`Bordeaux-Folders-Light`** (*Ivory Linen v2*)
  - **`Bordeaux-Minimal`** (*Monochrome Graphite v2*)
  - **`Bordeaux-Folders-Classic{,-Light}`** (*Classic v1 Burgundy & Gold Preserved*)

### 4. Motion Engine, Resize-Seam Fix & Tiling Polish
- **7 Motion Profiles** (`motion.js` / `motionLogic.js`): `liquid` (analytical damped spring), `silk`, `spring`, `cinema`, plus preserved v1 `atelier`, `velvet`, and `crisp`.
- **Synchronous Non-Overview Map & Tiled Seam Snapper**: Eliminates 1-frame popup flashes and closes 1–12 px gaps between adjacent tiled windows after `grab-op-end` when `window-gap` is `0`, alongside flush tiled corners and variant-matched Tiling Assistant active hints.

### 5. Cross-App Ecosystem, Flatpak/Snap, Audio, Lock Screen & Boot
- **Expanded Cross-App Suite (`--apps`)**: Generated from `tokens/tokens.toml` (`52` files) for:
  - **Terminals & Shell:** Ptyxis, Ghostty, Kitty, Alacritty, **Tmux**, **Starship**, **Bat**, **Fzf**
  - **Editors & Toolkits:** **Neovim**, GtkSourceView 5, VS Code, qt6ct, Kvantum
  - **Browsers:** **Firefox** (`userChrome.css` + `user.js`, auto-installed into native, Flatpak, and Snap Firefox profiles) and **Chromium** (staged unpacked theme at `~/.local/share/bordeaux-gnome/chromium/Bordeaux-Atelier`)
- **Flatpak & Snap Workflow**: `install.sh` automatically configures user-level read-only overrides (`xdg-config/gtk-3.0:ro`, `xdg-config/gtk-4.0:ro`, `xdg-data/themes:ro`, `xdg-data/icons:ro`, `GTK_THEME`) when `flatpak` is present (control via `--flatpak` / `--no-flatpak`, Studio's Ecosystem page, or [`packaging/flatpak/apply-overrides.sh`](packaging/flatpak/apply-overrides.sh)). See [`packaging/flatpak/README.md`](packaging/flatpak/README.md) for Snap notes.
- **Bordeaux Soundscape**: 21 stereo `.oga` clips (`sounds/bordeaux/stereo/*.oga`) with `index.theme`, restoring prior sound theme and `event-sounds` cleanly on uninstall/disable.
- **Dynamic Lock Screen & Focus Keys**: Safe `unlock-dialog` styling with optional `--ceremonial-font`, plus Wayland-native raise-or-launch shortcuts and animated **Show Desktop** (`focus-keys`).
- **Boot & GDM (`install-boot.sh`)**: Reversible GRUB, Plymouth, and `--with-gdm` themes with `/var/lib/bordeaux-gnome/boot-backup` rollback.

## Quick Start

Requirements: GNOME 46–49, **User Themes** extension (`sudo apt install gnome-shell-extensions`), `python3-gi`, `python3-cairo`, `python3-pil`, and `libgtk-4-dev libadwaita-1-dev` + Rust toolchain if building Studio.

```bash
git clone https://github.com/hamza-gouda1/bordeaux-gnome.git
cd bordeaux-gnome

# Recommended full Atelier v3 install (compiles native bordeaux-studio & bordeaux-ctl):
./install.sh --build-studio --wallpaper --icons --cursor --sounds --apps --ceremonial-font

# Or choose a dynamic 24-hour slideshow setup:
./install.sh --dynamic-wallpaper --icons --cursor --sounds --apps --ceremonial-font

# Launch the native GTK4 Control Center (or open "Bordeaux Atelier Studio" from App Grid):
bordeaux-studio

# Live CLI control (native build adds --json, wallpaper, and preset subcommands):
bordeaux-ctl status --json
bordeaux-ctl motion liquid     # liquid | silk | spring | cinema | atelier | velvet | crisp | off
bordeaux-ctl cursor Bordeaux-Cursor-Alabaster
bordeaux-ctl icons Bordeaux-Minimal
bordeaux-ctl preset list
bordeaux-ctl preset show "Atelier v3"
bordeaux-ctl ram
bordeaux-ctl doctor

# Optional GRUB + Plymouth + reversible GDM login theme:
sudo ./install-boot.sh --with-gdm

# Restore everything cleanly:
./uninstall.sh
```

> Log out and back in once after first install so GNOME Shell discovers `bordeaux-aura` and `focus-keys`.

## Packaging & Distribution

- **Arch Linux (`PKGBUILD`):** [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD)
- **Debian / Ubuntu (`deb`):** [`packaging/deb/`](packaging/deb/control)
- **Fedora / RHEL (`spec`):** [`packaging/rpm/bordeaux-gnome.spec`](packaging/rpm/bordeaux-gnome.spec)
- **Nix Flake & Home Manager:** [`flake.nix`](flake.nix) (`nix build`, `nix develop`, `homeManagerModules.default`)
- **Flatpak / Snap Overrides:** [`packaging/flatpak/`](packaging/flatpak/README.md)
- **AppStream Metadata:** [`studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml`](studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml)

## Upgrading & Migration Notes

- **Rebuilding Rust Binaries (`v0.2` / `v0.3` -> `v0.4.0-dev`):** Pass `--build-studio` when re-running `./install.sh` so `~/.local/bin/bordeaux-studio` and `~/.local/bin/bordeaux-ctl` match the checked-out repository version (otherwise `install.sh` warns and installs the up-to-date `bin/bordeaux-ctl` script instead of stale binaries).
- **Saved `v0.2` Presets:** Existing TOML presets without `v0.3`/`v0.4` liquid keys preserve non-liquid behavior rather than enabling GLSL liquid surfaces implicitly.
- **Retired Extension Keys:** Upgrading removes retired `blur-my-shell` lockscreen pipeline and `rounded-window-corners` border-color values when applying presets.
- **Security Policy:** See [`SECURITY.md`](SECURITY.md) for vulnerability reporting and privilege boundaries.

## Verification & Checks

```bash
tools/check.sh                    # runs shellcheck, all 7 generator checks, contrast, unit/GJS/Rust tests, desktop/AppStream & archive checks
tools/shell_qa.py --variant all   # renders each surface in a private headless Shell
```

CI runs `tools/check.sh`, workflow YAML validation, `release_archive.py --check`, and the `bordeaux-studio` offscreen Broadway refresh test. See [`docs/RELEASE_CHECKS.md`](docs/RELEASE_CHECKS.md) for the full verification record.

## License

GPL-3.0-or-later — see [`LICENSE`](LICENSE).

Preset and material names nod to cars, fabrics and architects. Any trademarks belong to their owners, and this project is not affiliated with or endorsed by them.
