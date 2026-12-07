<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/hero-light.svg">
  <img alt="Bordeaux GNOME — Atelier v3" src="docs/hero-dark.svg" width="100%">
</picture>

<p align="center">
  <a href="https://github.com/hamza-gouda1/bordeaux-gnome/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/hamza-gouda1/bordeaux-gnome?color=9E2A47&label=release"></a>
  <a href="https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/check.yml"><img alt="check" src="https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/check.yml/badge.svg"></a>
  <a href="https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://github.com/hamza-gouda1/bordeaux-gnome/actions/workflows/codeql.yml/badge.svg"></a>
  <img alt="GNOME 46–49" src="https://img.shields.io/badge/GNOME-46--49-8E2A44">
  <img alt="Studio &amp; CLI" src="https://img.shields.io/badge/Studio%20%26%20CLI-Rust%20%2F%20GTK4%20%2F%20Libadwaita-C9AE86">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-GPL--3.0--or--later-4A3B42"></a>
</p>

<p align="center">
  <a href="#variants--palette">Variants &amp; Palette</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#whats-in-atelier-v3">Atelier v3</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#packaging--distribution">Packaging</a> ·
  <a href="#boot--gdm-safety">Boot &amp; GDM</a> ·
  <a href="#troubleshooting--compatibility">Compatibility</a>
</p>

A complete burgundy design system for the GNOME desktop (**Bordeaux Atelier v3**, `v0.4.0`), pairing wine-obsidian dark and frosted-porcelain light desktop themes with **direct-stage zero-FBO GLSL liquid top-bar notches, metaball pours and slabs**, a native **Rust GTK 4 + Libadwaita 1.5 Control Center (`bordeaux-studio`)**, a native Rust CLI (`bordeaux-ctl`), **4× supersampled PyCairo vector cursors**, **architectural icon themes with monoline symbolics**, an **acoustic soundscape**, **24-hour dynamic wallpapers**, **15 cross-app palettes**, and a **0 fps-idle GNOME Shell motion & surface companion**.

Every declared contrast pair across all three variants meets its WCAG 2.1 threshold (`4.5:1` for text, `3.0:1` for UI components): **378/378** pairs pass in [`tools/check_contrast.py`](tools/check_contrast.py), including tinted, disabled, and lock-screen surfaces.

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
| **Bordeaux** | dark | `#9E2A47` | wine-obsidian surfaces, neutral hairlines, champagne gold for focus and place |
| **Oxblood Noir** | dark | `#A82A3E` | deeper obsidian-carbon neutrals, sharper oxblood highlight |
| **Merlot Day** | light | `#7A1C34` | warm ivory paper whites and frosted-porcelain light liquid, deep merlot accents |

## Architecture

One TOML source of truth drives every desktop stylesheet, app palette, cursor/icon theme, soundscape, boot splash, and live Shell shader:

```mermaid
flowchart LR
  Tokens["tokens/tokens.toml"] --> Build["build.py · make_apps.py · make_boot.py"]
  Tokens --> Media["make_icons.py · make_sounds.py · make_wallpapers.py"]
  Build --> Surfaces["Shell · GTK3/4 · 15 App Palettes · GRUB/Plymouth"]
  Build --> Follow["variants/*.json"]
  Follow --> Aura["bordeaux-aura (GLSL Shell + OKLCH Halos)"]
  Aura --- Keys["focus-keys (App Shortcuts + Show Desktop)"]
  Surfaces --> Studio["bordeaux-studio (Rust GTK4) · bordeaux-ctl (CLI)"]
  Media --> Studio
```

## What's in Atelier v3

### 1. Direct-Stage GLSL Liquid Notches, Pours & Radial Shader Aura (`bordeaux-aura`)
Built with direct Compositor `Clutter.Effect` + `Cogl.PipelineNode` shaders (zero offscreen FBOs) and analytical damped springs:
- **Top-Bar Liquid Notches & Metaball Pours**: Renders specular liquid glass behind `#panelLeft`, `#panelCenter`, and `#panelRight` with integrated notch highlights, metaball pours across every top-bar menu (`0.28s` in `liquid`, ranging from `0.22s` in `crisp` to `0.44s` in `velvet`, `atelier`, and `cinema`), touch/click shockwaves, and `0 fps` rest once settled (`liquid-ambient` opt-in). Yields `#panelCenter` cleanly whenever Hippocrene joins the top bar.
- **Unified Floating Liquid Slabs**: Applies shared direct-stage liquid surfaces across Quick Settings, Calendar, Dock, OSDs, Alt-Tab, Notification Banners, Workspace Switcher, and Screenshot UI, with pointer-tracked card speculars (`0 fps` at rest) and dual dark / frosted-porcelain `Merlot Day` light shaders.
- **Standalone Surface CSS & Multi-Version Guards**: Bundles `.bordeaux-liquid-*` base rules in [`extensions/bordeaux-aura@hamza-gouda/stylesheet.css`](extensions/bordeaux-aura@hamza-gouda/stylesheet.css) and defensive GNOME 46–49 API checks (`NotificationMessageGroup` + `_messageView`, `Main.brightnessManager`, optional `_proxy`).
- **Radial SDF Icon Aura (`AuraGlowEffect`)**: Replaces per-icon CSS `box-shadow` parsing across the Dock, lazy App Grid & folders, and Alt-Tab with a shared radial SDF pipeline using expanded paint volumes (with CSS fallback).

### 2. Native Rust Control Center (`bordeaux-studio`) & CLI (`bordeaux-ctl`)
Built in Rust (`studio/crates/{bordeaux-core,bordeaux-studio,bordeaux-ctl}`) linking directly to `libgio`, `gtk4`, and `libadwaita-1` with **zero background daemons** (`bordeaux-studio` ~777 KiB and `bordeaux-ctl` ~846 KiB with fat LTO; nothing stays resident once closed):
- **Atelier & Presets**: Live variant cards (*Bordeaux*, *Oxblood Noir*, *Merlot Day*), Dark Style following toggle, built-in presets (**Atelier v3 — Liquid**, **Atelier v2 — Signature**, **Atelier v1 — Classic Saved**, **Quadrifoglio Dynamic**, **Ultra-Low RAM**), plus custom TOML snapshot saving, inspection, and deletion under `~/.local/state/bordeaux-gnome/presets/`.
- **Motion, Liquid Optics & Aura**: Configure all **7 motion profiles**, Liquid Optics switches (notches, metaball pours, ripples, ambient flow, liquid intensity), shader vs. CSS icon aura, resize-seam snapping, OKLCH dock/grid/Alt-Tab aura controls, accent/theme-mode controls, Cairo bevel fallback, and ceremonial lock clock.
- **Cursors, Icons & Wallpapers**: Instant switching across all 5 cursor collections and 5 icon packs with live SVG previews, plus lazy-decoded wallpaper cards (**Drape 4K & 1080p**, **Cannocchiale**, **Scarpa**, and the **24-Hour Living Slideshow**).
- **Sound, Ecosystem, RAM & Doctor**: Non-blocking soundscape preview (`pw-play` / `canberra-gtk-play`), cross-app installer (all 15 targets), Flatpak GTK override toggle, `pkexec` Boot/GDM trigger, live `/proc/<pid>/smaps_rollup` memory probe, and system diagnostics.
- **`bordeaux-ctl` CLI**: Supports `--json` machine-readable output (`status`, `preset list`, `preset show`, `apps status`, `ram`, `doctor`), `preset show <name>` and `preset delete <name>`, `switch`, `motion`, `icons`, `cursor`, `wallpaper`, and `apps install`.

### 3. PyCairo Precision Cursors & Architectural Icons
- **5 Cursor Themes** (`24`, `32`, `48`, `64` px multi-size Xcursor binaries; `34` cursor shapes and `81` X11/Wayland/GTK4 symlink aliases per theme; `12`-frame animated dial for `watch` / `left_ptr_watch`):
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

### 5. Cross-App Ecosystem, Flatpak/Snap, Audio & Focus Keys
- **Expanded Cross-App Suite (`--apps`)**: Generated from `tokens/tokens.toml` (`52` files) across **15** targets:
  - **Terminals & Shell:** Ptyxis, Ghostty, Kitty, Alacritty, **Tmux**, **Starship**, **Bat**, **Fzf**
  - **Editors & Toolkits:** **Neovim**, GtkSourceView 5, VS Code, qt6ct, Kvantum
  - **Browsers:** **Firefox** (`userChrome.css` + `user.js`, snapshotted by profile id across native, Flatpak, and Snap profiles) and **Chromium** (staged unpacked theme at `~/.local/share/bordeaux-gnome/chromium/Bordeaux-Atelier`)
- **Flatpak & Snap Workflow**: `install.sh --flatpak` configures user-level read-only overrides (`xdg-config/gtk-3.0:ro`, `xdg-config/gtk-4.0:ro`, `xdg-data/themes:ro`, `xdg-data/icons:ro`) plus `GTK_THEME` set to the detected base GTK theme (`Yaru-dark`/`Adwaita-dark` or `Yaru`/`Adwaita`), while [`packaging/flatpak/apply-overrides.sh`](packaging/flatpak/apply-overrides.sh) `--enable` omits `GTK_THEME` by default so Libadwaita GTK 4 apps keep native Dark Style syncing via `xdg-config/gtk-4.0:ro` (pass an optional base theme name if desired). See [`packaging/flatpak/README.md`](packaging/flatpak/README.md) for Snap notes.
- **Bordeaux Soundscape**: 21 stereo `.oga` clips (`sounds/bordeaux/stereo/*.oga`) with `index.theme`, restoring prior sound theme and `event-sounds` cleanly on uninstall/disable.
- **Dynamic Lock Screen & Focus Keys**: Safe `unlock-dialog` styling with optional `--ceremonial-font`, plus Wayland-native raise-or-launch shortcuts and animated **Show Desktop** (`focus-keys`).

## Quick Start

Requirements: GNOME 46–49, **User Themes** extension (`gnome-shell-extensions`), `python3-gi`, `python3-cairo`, `python3-pil`, plus `libgtk-4-dev` / `libadwaita-1-dev` and Rust toolchain when compiling Studio from source.

### From Source (Recommended)

```bash
git clone https://github.com/hamza-gouda1/bordeaux-gnome.git
cd bordeaux-gnome

# Preview planned changes without writing to ~/.local or ~/.config:
./install.sh --dry-run

# Full Atelier v3 install (compiles native bordeaux-studio & bordeaux-ctl):
./install.sh --build-studio --wallpaper --icons --cursor --sounds --apps --ceremonial-font

# Or enable the 24-hour living slideshow instead of a static wallpaper:
./install.sh --dynamic-wallpaper --icons --cursor --sounds --apps --ceremonial-font
```

### Controlling Desktop State & Rollback

```bash
# Launch the native GTK4 Control Center (or open "Bordeaux Atelier Studio" from App Grid):
bordeaux-studio

# Scriptable CLI control:
bordeaux-ctl status --json
bordeaux-ctl motion liquid     # liquid | silk | spring | cinema | atelier | velvet | crisp | off
bordeaux-ctl cursor Bordeaux-Cursor-Alabaster
bordeaux-ctl icons Bordeaux-Minimal
bordeaux-ctl preset list
bordeaux-ctl preset show "Atelier v3"
bordeaux-ctl ram
bordeaux-ctl doctor

# Restore prior GNOME settings, app configs, and Flatpak overrides cleanly:
./uninstall.sh
```

> Log out and back in once after first install on Wayland so GNOME Shell discovers `bordeaux-aura` and `focus-keys`.

### Release Tarball Verification

Download from [Releases](https://github.com/hamza-gouda1/bordeaux-gnome/releases/latest) and verify SHA-256 checksums (plus optional GitHub Artifact Attestations via `gh attestation verify`):

```bash
sha256sum -c SHA256SUMS
tar -xzf bordeaux-gnome-0.4.0.tar.gz && cd bordeaux-gnome-0.4.0
```

## Packaging & Distribution

| Platform | Manifest / Guide | Notes |
|---|---|---|
| **Ubuntu / Debian** | [`packaging/deb/`](packaging/deb/control) | `dpkg-buildpackage -us -uc`; installs themes, cursors, icons, sounds, boot assets, `bordeaux-studio`, `bordeaux-ctl`, and both Shell extensions under `/usr` |
| **Fedora / RHEL** | [`packaging/rpm/bordeaux-gnome.spec`](packaging/rpm/bordeaux-gnome.spec) | `rpmbuild -ba packaging/rpm/bordeaux-gnome.spec`; validates AppStream metadata via `appstreamcli` |
| **Arch Linux** | [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD) | `makepkg -si`; full parity package matching upstream release archive checksums |
| **NixOS / Home Manager** | [`flake.nix`](flake.nix) | `nix build` / `nix develop` / `homeManagerModules.default` (`programs.bordeaux-gnome.enable = true`) with wrapped `BORDEAUX_REPO` runtime paths and native extensions |
| **Flatpak & Snap** | [`packaging/flatpak/README.md`](packaging/flatpak/README.md) | User-scoped `:ro` CSS/icon/theme overrides via `apply-overrides.sh` |
| **AppStream** | [`io.github.hamzagouda.BordeauxStudio.metainfo.xml`](studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml) | Desktop metadata for software centers |

## Boot & GDM Safety

[`install-boot.sh`](install-boot.sh) is the only privileged script in the repository (invoked via `sudo` or Studio's Polkit `pkexec` prompt). Before any change to GRUB, Plymouth, or GDM:

1. **Always preview first:** `sudo ./install-boot.sh --with-gdm --dry-run`
2. Originals are snapshotted to root-only `/var/lib/bordeaux-gnome/boot-backup` (`0700`); failed Plymouth initramfs rebuilds or GDM builds automatically restore the previous state.
3. Temporary root invocations pin a clean `PATH`, unset `PYTHON*` environment variables, run `python3 -I`, and refuse partial/unpaired backup restoration.

```bash
# Dry-run, then apply reversible GRUB + Plymouth + GDM login theme:
sudo ./install-boot.sh --with-gdm --dry-run
sudo ./install-boot.sh --with-gdm

# Full one-command restoration of original GRUB, Plymouth, and GDM:
sudo ./install-boot.sh --remove
```

## Troubleshooting & Compatibility

| Topic | Behavior & Resolution |
|---|---|
| **GNOME 46 / 47 / 48 / 49** | Automated headless QA renders cleanly on GNOME Shell 46; GNOME 47–49 APIs (`NotificationMessageGroup` / `_messageView`, `Main.brightnessManager`, optional `_proxy`, Libadwaita `:root` avoidance for GTK 4.14) are guarded defensively. |
| **Wayland vs. X11** | New GNOME Shell extensions require a logout/login once on Wayland to load. `focus-keys` raises existing windows natively without `"App is ready"` activation-token notifications. |
| **Fractional Scaling (125%–200%)** | `bordeaux-aura` multiplies GLSL ripple radii and offsets by `St.ThemeContext.scale_factor` (`_margin * sf`) and matches quantized slab extents cleanly. |
| **Flatpak GTK 4 Dark/Light Sync** | `packaging/flatpak/apply-overrides.sh --enable` omits `GTK_THEME` by default so Flatpak Libadwaita apps follow system Dark/Light mode via `~/.config/gtk-4.0:ro`. Unset stale `GTK_THEME` overrides with `./packaging/flatpak/apply-overrides.sh --enable`. |
| **Hippocrene Top-Bar Menu** | When Hippocrene occupies the center panel notch, `bordeaux-aura` detects it automatically, leaves `#panelCenter` liquid chrome clear, and keeps the Hippocrene menu untouched. |
| **GNOME Shell Package Upgrades (`gdm-direct`)** | If a distro upgrade overwrites `/usr/share/gnome-shell/gnome-shell-theme.gresource`, re-running `sudo ./install-boot.sh --with-gdm` detects `installed.sha256` skew and asks cleanly before overwriting, preserving original backups. |

## Documentation & Verification

- [`CHANGELOG.md`](CHANGELOG.md) — Release history and unreleased fixes since `v0.4.0`.
- [`docs/RELEASE_CHECKS.md`](docs/RELEASE_CHECKS.md) — Detailed test, contrast, binary size, and headless QA verification record.
- [`docs/BRAND_PALETTE.md`](docs/BRAND_PALETTE.md) — Shared palette synchronization contract (`tokens/tokens.toml` & `sync_tuf_palette.py`).
- [`extensions/bordeaux-aura@hamza-gouda/README.md`](extensions/bordeaux-aura@hamza-gouda/README.md) & [`extensions/focus-keys@hamza-gouda/README.md`](extensions/focus-keys@hamza-gouda/README.md) — Extension architecture, GSettings keys, and session-mode privacy boundaries.
- [`SECURITY.md`](SECURITY.md) — Supported versions, vulnerability reporting, and privilege boundaries.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Token-first workflow and local test instructions (`tools/check.sh`, `tools/shell_qa.py --variant all`).

```bash
bash tools/check.sh               # 31 checks: shellcheck, 7 generators, contrast, CSS, GJS, Python, Rust, packaging
python3 tools/shell_qa.py --variant all   # Headless GNOME Shell 46 visual & pixel verification
```

---

Designed and maintained by **Hamza Gouda** · Licensed under [**GPL-3.0-or-later**](LICENSE).

*Preset and material names nod to cars, fabrics, and architects. Any trademarks belong to their owners; this project is independent and unaffiliated.*
