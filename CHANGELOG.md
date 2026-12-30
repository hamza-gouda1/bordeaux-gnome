# Changelog

## [Unreleased]

## [0.4.9] - 2026-12-30

### Added
- **Dock z-order & brightness slider QA (`tools/qa/harness/extension.js`, `tools/shell_qa.py`, `tests/test_shell_qa.py`, `tests/test_liquid_logic.js`)**: Added `left-menu-dock` QA coverage verifying left poured menus occlude Ubuntu Dock, brightness slider drag/scroll/hardware readout regression tests, a `srgbIntensityRatio > 1.0` white-wash guard, and full uninstall reset assertions for all 5 Blur my Shell v81 keys.

### Changed
- **Taste v2.1 Studio polish & `Bitstream Charter` display serif (`tokens/tokens.toml`, `templates/`, `studio/`, `extensions/bordeaux-aura@hamza-gouda/prefs.js`, `screenshots/`)**: Aligned ceremonial lock-clock display serif to `Bitstream Charter`, added `inset 0 1px 0` specular card rims, `0px`-jump brass hover stitching, `Merlot Day` light-mode parity, `tabular-nums` alignment, and `220ms` disclosures/crossfades across `bordeaux-studio`, and refreshed all 42 gallery screenshots and 3 Studio previews.
- **Release metadata (`README.md`, `CHANGELOG.md`, `docs/RELEASE_CHECKS.md`, manifests)**: Bumped `bordeaux-aura` to version `15` (`0.4.9`), `focus-keys` to version `13` (`0.4.9`), and Studio/packaging manifests to `0.4.9`.

### Fixed
- **Liquid menu pour z-order above Ubuntu Dock (`bordeaux-aura` `liquidLogic.js`, `liquidNotch.js`)**: Added `resolvePourPanelStacking()` so active liquid menu pours raise `panelBox` above `#dashtodockContainer` without triggering on unrelated closed-notch ripples, restoring the saved sibling on close/disable.
- **Quick Settings brightness slider snap-back & readout flick (`bordeaux-aura` `chrome.js`, `chromeLogic.js`)**: Guarded GObject `notify::value` arguments and scoped user-input echo handling so dragging or scrolling the brightness slider does not snap back or flicker.
- **Blur my Shell v81 white-wash regression (`tools/build.py`, `presets/*.preset`)**: Disabled `pipeline-auto-mode`, `override-overview-component-style`, and `override-background` (5 keys, safely skipped when absent on older schemas) so Blur my Shell v81 no longer bypasses Bordeaux pipelines or white-washes `Merlot Day`.

## [0.4.8] - 2026-12-27

### Added
- **Edge-clearance headless QA (`tools/qa/harness/extension.js`, `tools/shell_qa.py`, `tests/test_shell_qa.py`)**: Added `dock-hover-bottom` and `panel-edge-hover` captures, recorded `haloPx` and top-bar island bounds in `metrics.json`, and added `check_edge_clearance` verifying dock margins (`>= 14px`), painted aura clearance (`>= 8px`), and top-bar outer button gaps (`>= 11px`).

### Changed
- **Concentric edge clearance & cylindrical dock pill (`tokens/tokens.toml`, `templates/gnome-shell.css.tmpl`, `themes/*/gnome-shell/gnome-shell.css`, `extensions/bordeaux-aura@hamza-gouda/liquidNotch.js`, `tests/test_shell_css.py`)**: Widened the dock to `78px` with `15px` margins on all four sides (`padding: 0 12px` / `12px 0` plus `7px` `#dashtodockDashContainer` end padding across all orientations and `.shrink`), changed `r-dock` to `9999px` (fallback `999` in `_syncDockSlabs`) for exact semicircular endcaps matching edge `48×48` icon centers, restored soft `r-xl` (`22px`) dock hover pills while removing the duplicate outer `.overview-tile:hover` fill, widened top-bar island padding to `0 10px` (`clock-display` `0 12px`) for `13px` outer button clearance, and bumped `.switcher-list` padding to `16px` with `r-md` item boxes.
- **Release metadata (`README.md`, `CHANGELOG.md`, `docs/RELEASE_CHECKS.md`, manifests)**: Bumped `bordeaux-aura` to version `14` (`0.4.8`), `focus-keys` to version `12` (`0.4.8`), and Studio/packaging manifests to `0.4.8`.

### Fixed
- **Centered, rim-safe icon aura sizing (`bordeaux-aura` `liquidLogic.js`, `extension.js`, `surfaces.js`, `tests/test_liquid_logic.js`)**: Added `computeIconAuraMetrics` to center dock and switcher radial SDF auras (`translationY: 0`, removing `+2px` downward drift) and tighten total glow diameter (`37px` + `11px` halo inside the `78px` dock; `0.80×` / `0.22×` on Alt-Tab switchers).

## [0.4.7] - 2026-12-27

### Added
- **Scrollable notifications & joined-notch calendar QA (`tools/qa/harness/extension.js`, `tools/shell_qa.py`, `tests/test_shell_qa.py`)**: Expanded the headless calendar scene to 10 notifications so the vertical scrollbar is always exercised, added `calLayout` and `calJoinedLayout` checks verifying popover centering relative to `_centerBox`, scrollbar/card non-overlap, controls separation, 14×14 px indicator sizing, and anchor restoration on unjoin, and renamed a mock notification title (`Updates ready` → `Updates queued`) to avoid false-positive `focus-keys` matches.

### Changed
- **Scrollbars, notification spacing & clock indicator (`tokens/tokens.toml`, `templates/gnome-shell.css.tmpl`, `themes/*/gnome-shell/gnome-shell.css`, `extensions/bordeaux-aura@hamza-gouda/stylesheet.css`, `tests/test_shell_css.py`)**: Refined scrollbars to slim 10 px wine-tinted glass with transparent troughs (`399/399` WCAG contrast pairs passing), restored a symmetrical gutter between notification cards and the vertical scrollbar plus vertical separation above `.message-list-controls`, softened the active clock pill inside joined notches (eliminating the red bordered inner capsule), and sized `StIcon.messages-indicator` to 14 px.
- **Release metadata & docs (`README.md`, `CHANGELOG.md`, `docs/RELEASE_CHECKS.md`, manifests)**: Bumped `bordeaux-aura` to version `13` (`0.4.7`), `focus-keys` to version `11` (`0.4.7`), and Studio/packaging manifests to `0.4.7`, synced stale tarball examples and changelog compare links, and updated verification counts.

### Fixed
- **Calendar popover centering under joined center notches (`bordeaux-aura` `liquidLogic.js`, `liquidNotch.js`, `stylesheet.css`, `tests/test_liquid_logic.js`)**: Re-anchored `dateMenu.menu` to `Main.panel._centerBox` (`0.5` alignment) while Hippocrene is joined, tracked `_centerBox` relayout geometry, restored the original anchor on unjoin/disable, guarded `_removeNotch` teardown and `_attachFallback`, and properly braced `_detachMenuHost` loops in `_enableSlabs` and `_clearSlabs`.
- **Oversized unread indicator dot (`bordeaux-aura` `liquidNotch.js`, `tests/test_liquid_logic.js`)**: Reset `dateMenu._indicator` icon size to `-1` via `_syncIndicatorSize()` (and restored on destroy) so theme CSS `14px` sizing applies cleanly even when extensions override `set_icon_size(22)`.

## [0.4.6] - 2026-12-25

### Added
- **Autohide dock offscreen-FBO regression test (`tools/qa/harness/extension.js`, `tools/shell_qa.py`, `tests/test_shell_qa.py`)**: Added the `dock-autohide-reveal` QA check that hides the dock off-monitor, mutates icon aura opacity and triggers a `#dash` redraw while `dash._background` is still off-monitor (`slide-x = 0.009`), slides the dock back in without forcing a redraw, and verifies the Bordeaux liquid glass pill pixels remain opaque against the fitted wallpaper.

### Changed
- **Dependencies & release metadata (`studio/Cargo.lock`, manifests)**: Refreshed yanked `serde`, `serde_core`, and `serde_derive` (`1.0.229` → `1.0.230`) in `studio/Cargo.lock`, and bumped `bordeaux-aura` to version `12` (`0.4.6`), `focus-keys` to version `10` (`0.4.6`), and Studio/packaging manifests to `0.4.6`.

### Fixed
- **Autohide dock liquid pill disappearance (`bordeaux-aura` `liquidNotch.js`)**: Removed the manual off-monitor `!anyMonitorIntersects(...)` skip in `SlabLiquidEffect.vfunc_paint_node` (and unused import) so Clutter `OffscreenRedirect.ALWAYS` FBO rebuilds for Ubuntu Dock `#dash` and sliding notification banners always paint the liquid glass slab, with zero idle FPS regression. Also guarded `SlabLiquidEffect.vfunc_modify_paint_volume` for disposed or zero-sized slabs.
- **Joined Hippocrene center-notch clock menu pour (`bordeaux-aura` `liquidLogic.js`, `liquidNotch.js`, `liquidShaders.js`)**: Poured the Calendar/DateMenu liquid slab directly beneath a joined Hippocrene center notch using `u_body_only` shader masking and source-centered `computeRetractRect` retraction (`b6cbc24`).
- **Installer repeat-install Blur my Shell idempotency (`install.sh`)**: Removed the legacy `prune_blur_pipeline()` step that deleted active `pipeline_bordeaux_slab` before preset merge on every run, bringing `tools/check.sh` to **31/31** passing.

## [0.4.5] - 2026-12-20

### Added
- **Bordeaux Studio live previews & setup diagnostics (`bordeaux-studio`, `bordeaux-core`)**: Added desktop thumbnails for all three Atelier variants, native 24 px and 32 px cursor previews for all five cursor packs (exposing `Vintage Light`), three-folder previews (`Home`, `Documents`, `Pictures`) for all five icon packs (exposing `Classic Light`), matching light/dark wallpaper pair previews with single-column narrow reflow, an on-demand motion Replay button, low-memory preset disclosure before applying, overwrite confirmation for saved presets, and a setup diagnostics banner linking missing requirements to diagnostics.
- **Refreshed screenshot baselines (`tools/shell_qa.py`, `screenshots/`)**: Standardized scene coverage, window placement, and popup crops across all three variants (42 refreshed captures in `screenshots/`).

### Changed
- **Visual & typographic polish (`tokens/tokens.toml`, `templates/`, `extensions/bordeaux-aura@hamza-gouda/`)**: Removed the redundant nested active island outline on open top-bar menus (keeping the liquid glass perimeter and keyboard focus ring), raised calendar weekday and notification source/timestamp metadata from 10.5 px to 12 px, softened resting unchecked tile highlights and slider recesses by ~20% while keeping outer sculpted glass and ruby checked tiles intact, clarified Studio/README copy around visible effects, and bumped `bordeaux-aura` to version `11` (`0.4.5`), `focus-keys` to version `9` (`0.4.5`), and Studio/packaging manifests to `0.4.5`.

### Fixed
- **Merlot Day & bright-surface contrast (`tokens/tokens.toml`, `templates/`, `tools/make_apps.py`, `apps/fzf/Merlot-Day.sh`)**: Restored checked Quick Settings icon contrast on Merlot Day, raised Merlot Day selected `fzf` match contrast to `5.34:1` (**390/390** WCAG pairs passing), protected overview labels on bright wallpapers without altering dark drapes, and separated lock-screen authentication text from status colors.
- **Liquid slab shadows, fallback & reveal sync (`bordeaux-aura` `liquidShaders.js`, `liquidNotch.js`, `motion.js`)**: Faded slab shadows within their paint bounds (Merlot Day dock edge discontinuity reduced from `26.83` to `1.07`), retained native popup backgrounds until GLSL paint is ready, and synchronized menu content opacity with the expanding pour across all seven motion profiles.

## [0.4.4] - 2026-12-08

### Added
- **Headless Overview swipe & dock rebase QA (`tools/qa/harness/extension.js`, `tools/shell_qa.py`, `tests/test_shell_qa.py`, `tests/test_atelier_modules.js`)**: Added interactive `0 -> 1 -> 2 -> 1 -> 0` Overview swipe assertions (`overviewSwipeUp`), live Ubuntu Dock disable/enable rebase recovery verification (`dockRebaseRecovery`), stricter `scan_shell_log` guards rejecting `stage views`, negative actor allocation, `clutter_paint_volume_set_*`, and disposed `Clutter.Clone` warnings, and static GNOME 49 `get_maximized` checks across shipped extensions.

### Changed
- Bumped `bordeaux-aura` extension metadata to version `10` (`0.4.4`), `focus-keys` to version `8` (`0.4.4`), and the `studio` crates and distribution manifests to `0.4.4`.

### Fixed
- **Overview three-finger swipe smoothness & clone teardown (`bordeaux-aura` `motion.js`, `motionLogic.js`, `surfaces.js`)**: Deferred Overview preview buffer rechecks during Overview transitions and animations (`shouldDeferOverviewRelayout`), preserved symmetric GTK4 CSD window shadows, tracked `actor-removed` / `destroy` signals on preview clones before accessing compositor actors, and moved App Grid aura attachment onto `shown` + idle scheduling.
- **Ubuntu Dock rebase recovery (`bordeaux-aura` `extension.js`, `liquidNotch.js`)**: Resynced dock hooks and rebuilt the liquid slab host after any extension state transition or dock box destruction so third-party extension rebases never drop dock liquid glass or icon auras.
- **GNOME 49 static check compatibility (`bordeaux-aura` `motion.js`)**: Removed redundant `Meta.Window.get_maximized()` and `Meta.MaximizeFlags` fallbacks in `_fixOverviewPreview` and `_snapSeamFor` in favor of `maximized_horizontally` / `maximized_vertically` (clearing EGO-C49-004).

## [0.4.3] - 2026-12-07

### Added
- **Headless frame-trace QA (`tools/qa/harness/trace.js`, `tools/qa/trace_metrics.py`, `tools/shell_qa.py`, `tests/test_trace_metrics.py`)**: Recorded per-frame `NotchLiquidSurface` shader/actor/spring traces across `qs-open`, `qs-close`, `qs-open-while-closing`, `qs-close-while-opening`, `cal-open`, and `cal-close`, enforcing zero actor/`u_size` mismatches, zero stale 30 fps motion frames, zero premature close resets, zero notch vertical relayout jumps, `2.0–6.5%` open overshoot (`<= 0.5 px` top-edge overshoot), `<= 3.0 px` close rebound, and mid-close reopen continuity without droplet yank.

### Changed
- **Per-axis damping & phase tuning (`bordeaux-aura` `liquidLogic.js`, `liquidNotch.js`)**: Extended `SpringRect.step()` to accept per-axis `[x, y, w, h]` damping ratios with `0.99` on top edge `y`, separated open, close (`1.45×` stiffness, `0.88`–`0.89` damping), and settle (`2.5×` stiffness, `0.92`–`0.93` damping) phases in `pourTimingsForProfile()` / `springPhaseParams()`, and pulled `FramePacer.setRate()` due deadlines forward on rate increases.
- Bumped `bordeaux-aura` extension metadata to version `9` (`0.4.3`), `focus-keys` to version `7` (`0.4.3`), and the `studio` crates and distribution manifests to `0.4.3`.

### Fixed
- **Liquid notch motion continuity (`bordeaux-aura` `liquidNotch.js`)**: Waited for `_body.settled` before resetting `_body`, lowering `CLOSED_FPS`, or hiding `u_has_body`; updated `_pacer.setRate()` before the early return in `_wake()` so active timelines never run at a stale 30 fps rate; skipped the droplet phase (`shouldSkipDrop`) on mid-close reopen when the body exceeds drop size; and zeroed negative velocities whenever clamping minimum body dimensions (`SpringRect.clampSize(8)`).

## [0.4.2] - 2026-12-07

### Changed
- Bumped `bordeaux-aura` extension metadata to version `8` (`0.4.2`), `focus-keys` to version `6` (`0.4.2`), and the `studio` crates and distribution manifests to `0.4.2`.

### Fixed
- **Overview Electron / Wayland preview bounds (`bordeaux-aura` `motion.js`, `motionLogic.js`)**: Measured `ClutterClone.get_preferred_size()`, `MetaWindowActor` bounds, visible child `wl_subsurface` extents, and maximized workarea geometry (leaving half-tiled windows untouched), watched actor/clone size signals plus one cleaned-up post-map idle recheck, and re-ran `WorkspaceLayout` whenever `WindowPreview._cachedBoundingBox` drifts.

## [0.4.1] - 2026-12-07

### Added
- Adaptive dark/light README brand hero (`docs/hero-dark.svg`, `docs/hero-light.svg`), Open Graph social preview (`docs/social-preview.png`), Mermaid architecture overview, Release/CodeQL badges, and expanded distro/troubleshooting guides.
- Mock-root `BORDEAUX_BOOT_ROOT` isolation and end-to-end CLI rollback tests (`tests/test_boot.sh`), plus packaging manifest verification in `tools/check.sh`.
- SLSA build provenance attestation (`actions/attest-build-provenance`) and manual tag checkout support (`workflow_dispatch`) in `.github/workflows/release.yml`, alongside `.gitattributes` line-ending normalization.

### Changed
- Reduced repository asset footprint by ~6.47 MiB (`HEAD` blobs reduced from `29.87 MiB` to `23.40 MiB` prior to brand visuals) via 256-color quantization of GRUB PNG splashes, removing redundant `docs/v2-previews/*.png` static captures (preserving `.html` previews), and excluding `docs/v2-previews/` from release archives.
- Shrunk release binaries with fat LTO and trimmed CLI features (`bordeaux-studio` ~777 KiB, `bordeaux-ctl` ~846 KiB), added `XDG_DATA_DIRS` asset/schema discovery for NixOS, expanded `bordeaux-core` cross-app alignment to all 15 targets, and updated CI workflow actions to Node 24 pinned SHAs with explicit timeouts while managing dependencies manually.
- Raised unchecked Quick Toggle subtitle and scrollbar thumb alpha tokens so **378/378** WCAG 2.1 contrast pairs pass (`tools/check_contrast.py`), and added non-liquid GNOME Shell icon-button focus rings.
- Bumped `bordeaux-aura` extension metadata to version `7` (`0.4.1`), `focus-keys` to version `5` (`0.4.1`), and the `studio` crates and distribution manifests to `0.4.1`.

### Fixed
- **Extensions (`bordeaux-aura` / `focus-keys`)**: Replaced reversed GLSL `smoothstep(hi, lo, x)` calls with `1.0 - smoothstep(lo, hi, x)`, guarded gradient normalizations against zero-length saddles, normalized notch overflow geometry and `SpringValue` tolerances, bounded `BEFORE_REDRAW` allocation retries, scaled ripple radii for HiDPI, preserved manual variant choices across lock-screen cycles, added GNOME 48/49 `NotificationMessageGroup` and `Main.brightnessManager` guards, disabled Pango markup on conflict toasts, and included post-tag notch height & GTK detection fixes (`d22b003`, `cd82b9d`).
- **Studio & CLI (`studio/`)**: Enforced atomic file writes, symlink/control-char guards on presets, legacy `v0.2` non-liquid preset defaults, empty-query guards, structured JSON errors under `--json`, wallpaper slug parity for `Oxblood-Noir` / `Merlot-Day` drape assets, accessibility labels, and GTK 4.10+ `DrawingArea` rendering.
- **Installers & Boot (`install.sh`, `uninstall.sh`, `install-boot.sh`, `bin/bordeaux-ctl`)**: Fixed `--remove` skipping `gdm-direct` backups, gated GDM `update-alternatives` on Fedora `gdm-theme.gresource`, extracted `gdm-direct` updates from preserved originals with upgrade-skew guards, added automatic Plymouth rollback on initramfs failure, keyed Firefox backups by profile ID, checked `glib-compile-schemas` preflight, synced `accent` on shell CLI switches, and hardened deterministic sound builds (`tools/make_sounds.py`).
- **Packaging (`flake.nix`, `packaging/*`)**: Fixed Makefile shell escaping in `packaging/deb/rules`, aligned full `/usr/share/bordeaux-gnome/` runtime staging across Deb/RPM/Arch/Nix, switched RPM AppStream checks to `appstreamcli`, pinned real source SHA-256 in Arch `PKGBUILD`, wrapped `BORDEAUX_REPO` and fixed Home Manager GTK/extension config in `flake.nix`, and stopped forcing `GTK_THEME` in `packaging/flatpak/apply-overrides.sh --enable`.

## [0.4.0] - 2026-12-06

### Added
- Bespoke Files, SSD drive, and architectural Trash icons alongside expanded cross-app palettes, HiDPI cursors, sound cues, and wallpapers.
- Flatpak, Nix Flake, Arch, RPM, and Debian packaging manifests plus hardened CI and deterministic release archive checks.
- Headless QA guards covering active panel pill geometry and popover contrast (`0.5%` quantile sampling), pixel sanity, dock `Super + number` shortcut badges, Overview horizontal alignment with the clock notch, and gesture-recreation preview watching.

### Changed
- Liquid search entry slab in Overview and restored `.window-picker` spacing, refined top-bar active pills, expanded contrast checks (`375/375` passing), and polished GTK/Shell states.
- Bumped `bordeaux-aura` extension metadata to version `6` (`0.4.0`), `focus-keys` to version `4` (`0.4.0`), and the `studio` crates and distribution manifests to `0.4.0`.

### Fixed
- Hardened `bordeaux-aura` and `focus-keys` runtime and animation lifecycles, GLSL shader edge guards, and Studio Pango markup.
- Fixed RGBA alpha compositing and HiDPI scaling on GRUB/Plymouth boot splash assets.
- Fixed Overview Electron/Wayland `buffer_rect` preview scaling (including App Grid <-> Window Picker gesture rebuilds via `Workspace.prototype._addWindowClone`) and desktop login startup so sessions land cleanly on the desktop.
- Fixed stretched dock `Super + number` shortcut badges (`min-width` override on `#dashtodockContainer StLabel` / `.number-overlay`) and horizontally centered the Overview search bar and content axis under the top clock notch.

## [0.3.1] - 2026-12-04

### Added
- Every top-bar menu now pours its liquid from the icon you clicked, including menus added by other extensions, and moving between menus on the same island morphs one slab into the next. Hippocrene's own menu is left alone.
- Liquid glass cards for Quick Settings toggles, sliders, the system row and submenus, and for calendar, notification, events, world-clock and weather cards. Each card reacts to hover, checked state and clicks, and draws nothing once it has settled.
- Shell QA measures the Quick Settings layout and fails when padding is uneven, the gap below the notch drifts from 12 px, the right edge leaves the right island, or content overflows the liquid.

### Changed
- Top-bar menus float 12 px below their island instead of touching it.
- Every Quick Settings tile shares one 16 px corner radius. Tiles with an arrow used to be full pills next to rounded rectangles.
- The outer glow and drop shadow of liquid surfaces end 12 px from the edge, so an open menu looks the same width on both sides instead of wider towards the screen edge.
- The liquid shaders do much less work per pixel, the liquid motion profile pours faster, and the dock icon halo is capped at 14 px.
- Bumped `bordeaux-aura` extension metadata to version `5` and the `studio` crates to `0.3.1`.

### Fixed
- Quick Settings content no longer spills past the liquid slab, and opening a submenu resizes the slab with it.
- Menu text no longer appears ahead of the liquid, and switching menus no longer leaves a faded copy of the previous one on screen.
- Taking a screenshot right after a top-bar menu closes, for example with the Quick Settings screenshot button, no longer captures an empty liquid slab under the notch. Menus that are still open are captured as before.
- The desktop stays smooth with menus closed: the top bar goes back to its cached rendering while the islands are idle, and slabs that are off screen are skipped.

## [0.3.0] - 2026-12-02 (Bordeaux Atelier v3)

### Added
- **Direct-Stage GLSL Liquid Notches, Pours & Slabs (`bordeaux-aura`)**: Zero-FBO `Clutter.Effect` + `Cogl.PipelineNode` liquid shader surfaces behind all three top-bar islands (`#panelLeft`, `#panelCenter`, `#panelRight`) with metaball pours into Quick Settings and Calendar, ripple shockwaves on click/OSD/notification/workspace events, and unified liquid slabs for the floating Dock, OSDs, Alt-Tab switcher and Notification Banners. Rests at `0 fps` when settled (`liquid-ambient` opt-in) and yields `#panelCenter` automatically while Hippocrene owns the joined notch.
- **Dual Wine-Obsidian & Frosted-Porcelain Liquid Optics**: Per-variant `liquid-{base,deep,vein,key,rim}` tokens in `tokens/tokens.toml`, emitted to variant follow JSONs, with dark wine-obsidian and light `Merlot-Day` frosted-porcelain lighting plus text-safe luminance clamping in `liquidShaders.js`.
- **Direct-Stage Radial SDF Icon Aura (`AuraGlowEffect`)**: Shared radial shader glow across Dock, App Grid and Alt-Tab icons with `vfunc_modify_paint_volume` halo expansion so dock margins stay uniform (with CSS fallback).
- **Analytical Spring `liquid` Motion Profile & Studio Controls**: Added `SpringValue`/`SpringRect` damped springs, Quick Toggle and OSD spring reveals, runtime `.bordeaux-liquid-{notch,host,menu}` CSS hooks, 7 new GSettings keys (`liquid-{surfaces,notches,pour,ripples,ambient,intensity}`, `shader-aura`), the `Liquid Optics (v3)` preferences & Studio section, and the `Atelier v3 — Liquid` built-in preset with backwards-compatible deserialization for v2 presets.
- **Tests & Refreshed Screenshots**: Added `tests/test_liquid_logic.js` (29 assertions), extended follow-JSON and motion module tests, and published updated Atelier v3 headless GNOME Shell 46 screenshots across all three variants.

### Changed
- Shifted `Bordeaux` and `Oxblood-Noir` dark neutral surfaces toward warmer wine-obsidian tones across Shell/GTK themes, cross-app palettes, GRUB/Plymouth boot assets and `docs/palette.svg` while keeping `Merlot-Day` paper tones and 327/327 WCAG 2.1 contrast pairs intact.
- Bumped `bordeaux-aura` extension metadata to version `4` and `studio` workspace crates (`bordeaux-core`, `bordeaux-ctl`, `bordeaux-studio`) to `0.3.0`.
- Updated `MotionEngine` `BoxPointer` open/close hooks to preserve exact popup geometry from frame zero for liquid-poured menus while fading interior contents cleanly.

### Fixed
- Disabling or locking with `bordeaux-aura` no longer logs GLib/Clutter critical warnings when startup handlers are unset or when menu slabs and `SlabLiquidEffect` targets dispose before cleanup.

## [0.2.1] - 2026-12-01

### Fixed
- GTK 4 apps on GTK 4.14 no longer log `Theme parser error: gtk.css:69` at startup. The stylesheet's `:root` block is gone, because GTK before 4.16 cannot parse it. Colours do not change there. On GNOME 47 and later, Libadwaita derives the accent text colour from the accent, so in the dark variants it is a slightly different pink, with contrast of at least 5.9:1 on view, window, card, raised, tile and selection surfaces. Every GTK stylesheet is now tested with GTK's own parser.

## [0.2.0] - 2026-12-01 (Bordeaux Atelier v2)

### Added
- **Native Rust Control Center (`bordeaux-studio`) & CLI (`bordeaux-ctl`)**: GTK 4 + Libadwaita 1.5 GUI and CLI (each under 1 MB) sharing `bordeaux-core` direct C `libgio` GSettings orchestration, built-in/custom TOML preset snapshots, lazy-decoded wallpaper cards, SVG icon previews, non-blocking sound previews, Flatpak CSS toggle, `pkexec` boot/GDM launcher, and live `/proc` RSS/PSS telemetry.
- **Next-Gen Motion Profiles & Tiled Seam Snapper**: Added `silk` (new default), `spring`, and `cinema` profiles alongside preserved `atelier`, `velvet`, and `crisp`; synchronous non-overview map transitions; `computeSeamSnap` closing 1–12 px tiled resize seams after `grab-op-end`.
- **PyCairo Vector Precision Cursors**: Replaced polygonal cursors with 4× supersampled PyCairo vectors + soft Gaussian drop shadow + 12-frame animated `watch`/`left_ptr_watch` across `Bordeaux-Cursor` (Obsidian & Alabaster), `Bordeaux-Cursor-Light` (Porcelain & Espresso), `Bordeaux-Cursor-Alabaster`, and preserved v1 `Bordeaux-Cursor-Vintage{,-Light}` with 82 resize/edge/corner/MD5 symlinks.
- **Architectural Icon Packs & Monoline Symbolics**: Added `Bordeaux-Folders` (Smoked Alcantara), `Bordeaux-Folders-Light` (Ivory Linen), `Bordeaux-Minimal` (Monochrome Graphite), preserved `Bordeaux-Folders-Classic{,-Light}`, and 16×16 monoline `scalable/status/` and `scalable/places/` symbolics.
- **Atelier Surfaces, Audio, Dynamic Wallpapers & Cross-App Palettes**: Thin Cairo top specular bevel overlays, Geist Mono slider/OSD readouts, App Grid / Alt-Tab OKLCH halos, lock-screen dynamic styling & optional ceremonial display font, synthesized Freedesktop acoustic soundscape (`sounds/bordeaux/`), Cannocchiale/Scarpa/24h slideshow wallpapers, generated cross-app palettes, GNOME 46–49 metadata, and flush tiled window corners + variant-accent `tiling-assistant` border hint.
- `danger-text` and `success-text` tokens for readable status text, a `knob` token for switch and slider thumbs, and contrast checks for tinted surfaces.
- `tools/check.sh`, which runs every CI check locally, plus CI checks for rustfmt, icon, boot and palette drift, and a Studio refresh test.

### Changed
- Dark surfaces are architectural charcoal with Libadwaita pane elevation. The Bordeaux accent is `#9E2A47`, success is emerald `#1FA855` and danger is `#FF453A`. The cross-app themes, GRUB, Plymouth and palette card follow.
- All slabs have uniform 22px corners (the cut top-left corner is gone), and GTK keeps Libadwaita's native headerbars.
- Charging batteries are emerald and critical ones red; the top bar has tighter spacing.
- The Smoked and Graphite folders are lighter with a clear rim, so they stay visible on charcoal.
- The wallpapers use fixed pigments instead of the UI tokens. The dark Scarpa and Cannocchiale sets are graded back to wine, and Dawn to rose.
- The GRUB selection uses a full gold outline instead of a strip.
- **Extreme GNOME Shell RAM Optimization**: Clamped Cairo bevel `St.DrawingArea` height to a thin band along the top corners, halved icon color sampling buffer to 32 px (`MAX_CACHE = 96`), deferred App Grid hooking until Overview `showing`, and auto-evicted parsed variant docs/schemas 5s after theme transitions.
- **Tests & CI**: Added Rust `cargo test` + `cargo clippy -- -D warnings`, all-5 cursor/icon validation (including 12-frame Xcursor TOCs and edge/corner symlinks), and `computeSeamSnap` + v2 motion tests.

### Fixed
- Uninstalling no longer reverts or deletes your own files in shared folders (Kvantum, kitty, Ghostty, Alacritty, GtkSourceView, qt6ct, Ptyxis), and it keeps presets saved in Studio.
- A failed GDM build leaves the current login screen untouched.
- Studio no longer crashes when a preset changes the Motion page. Saved presets record the wallpaper in use, and turning Bordeaux sounds off restores the system sound theme.
- Symbolic icons recolour correctly instead of showing as grey-edged blobs, and the overamplified speaker is no longer clipped.
- GTK circular, linked and split buttons keep their native shapes. GTK 3 controls show pressed and disabled states.
- The OSD no longer vanishes or sticks when it is shown again, or the screen locks, during its fade. The level bar is hidden for OSDs without a level. Unredirection works on GNOME 48 and later.
- The highlight on Quick Settings sits on the panel's edge and opens with it. It used to float 8px above and to the right. Aura no longer adds one to the calendar, where it was never drawn and only logged layout warnings.
- The Merlot Day lock screen is readable: light text and status icons on a deeper dim, and a visible default avatar.
- Shell QA uses the Bordeaux icons and no longer leaves a mount behind.
- The Aura accent presets match the variants, and upgrades move off retired accents.
- The help cursor's question mark and the zoom cursor's handle are visible on any background.
- The documentation now describes the lock clock font that is used (Georgia, or the system serif).

## [0.1.1] - 2026-11-04

- Preserve the overview wallpaper fallback and custom lockscreen pipelines; report missing
  backdrop actors and measure rendered dim separately from pipeline brightness.
- Match preset panel geometry to tokens, inherit application font choices, and keep
  accessible accent colours and unique contrast pairs traceable to the design system.
- Report unavailable Show desktop shortcuts in preferences, reject malformed variants
  individually, and name the Aura intensity control for assistive technologies.
- Harden schema discovery and inherited-key backup, document current design sources and
  release limits, and provide reproducible source archives with checksums.

## [0.1.0] - 2026-11-02

- Added an optional animated Show desktop shortcut in Focus Keys, unbound by default;
  native GNOME gestures and their easing remain unchanged.
- Bounded theme-following and invalid-binding diagnostic caches; capped Shell QA at 1500 MiB.
- Preserve pre-existing theme, extension, GTK and wallpaper assets across install/uninstall;
  boot asset snapshots preserve the previous Plymouth selection.
- Regenerated demo-only design previews and palette from current tokens; clarified GTK accent
  behavior, gesture timing and live-session limitations.


First public version.

Light and dark follow the Dark Style switch:

- Toggling Dark Style used to change nothing: one variant was applied statically. Now `install.sh` sets `picture-uri` to Merlot Day and `picture-uri-dark` to the dark variant (with `--wallpaper`), installs both the light and the dark GNOME Terminal profile, and installs and enables `bordeaux-aura@hamza-gouda` with `follow-color-scheme` on and `dark-variant` from `--variant`. `--static` keeps the old single-variant install.
- Bordeaux Aura follows `color-scheme` (250 ms debounce, applied once at enable too): User Themes name, `gtk-theme` Yaru/Yaru-dark, the preset keys that differ between variants (blur pipelines merged, lock screen pipeline, aura accent, icon/cursor themes while ours), the dark wallpaper, the Terminal default profile (when it already is a Bordeaux one) and `~/.config/gtk-{3,4}.0/gtk.css` (when unedited). Values the user chose are never overwritten. Preferences: follow switch, dark variant. Its glow's `auto` mode now uses light clamps unless Dark Style is on.
- GTK reads only `~/.config/gtk-N.0/gtk.css`, at app start (GTK 3.24, 4.14 and libadwaita 1.5 never load a `gtk-dark.css` from there): apps take the new colours when restarted.
- `tools/build.py` writes `extensions/bordeaux-aura@hamza-gouda/variants/<Variant>.json`. Tests: `tests/test_theme_follow.js`, `tests/test_follow_json.py`, install tests (dry run, wallpapers, profiles, idempotence, uninstall, a hand-installed aura kept, `--static`), and the `color-scheme` shell QA scene with dark and light screenshots.

App shortcuts that raise the open window:

- New `focus-keys@hamza-gouda` extension (GNOME Shell 46). Shortcuts from one `bindings` key (`ACCELERATOR=desktop-id`) bring the app's most recent window to the front on any workspace, cycle its windows on a second press, and start it when it is not running, so the "*App* is ready" notification a `gtk-launch` custom shortcut gets on Wayland is gone. Keys are grabbed like the shell grabs custom shortcuts (`grab_accelerator`), all released on disable. Preferences: list, add (app chooser + key capture or typed name), change, remove; cycle switch.
- `install.sh` installs, compiles and enables it and merges `<Control>F9=spotify.desktop` into its shortcuts (skipped when a GNOME custom shortcut uses the key); `--no-shortcuts` leaves it out; dry run shows each step; `uninstall.sh` removes only what was added.
- `tests/test_focus_keys.js` (parsing, window choice, lifecycle with fakes), install tests for install, idempotence, dry run, conflict, `--no-shortcuts` and uninstall.
- Shell QA: `focus-keys` scene (real Ctrl+F9/F10/F11 presses through a virtual keyboard: raise across workspaces, launch with focus, missing app, disable/enable, preferences window) and `profile-osd` scene (TUF Control profile OSD after a burst of asusd changes). `tools/qa/mockbus.js` writable properties now emit PropertiesChanged. The harness no longer restarts when an extension before it is cycled.

Top bar and app-grid folders, from a look at the real desktop:

- Top bar: status and indicator icons are 22px (was 18) with 6px padding either side; indicator text (battery %, input source, media title) is 16px. Capsules are 40px tall in a 56px panel (Just Perfection `panel-size` 56, was 52). The ubuntu-appindicators tray icons follow the same size through the `icon-size` key the preset now sets.
- Clock: proportional Geist semibold at 17px with tabular figures and wider padding, replacing the tracked Geist Mono. The shell draws date and time in one label, so they cannot take different weights from CSS alone.
- App-grid folders: all four corners round (26px tile, 28px opened folder) and light translucent glass (alpha 0.30 to 0.48 tile, per-variant tint, hairline `folder-edge`); the search pill uses the same glass. Merlot Day is frosted ivory with dark names (`folder-fg`). New contrast pairs check the names and search text on the glass over the lightest overview backdrop.
- Why the folders looked dim: blur-my-shell was painting over the theme. Its automatic overview style (`style-components` 4) repaints tiles, search pill and labels with `!important` rules, and its folder dialog blur used a dark style at 0.6 brightness. The preset now sets overview `style-components 0`, appfolder `style-dialogs 0` and a `pipeline_bordeaux_folder` (blur 28, brightness 1.0).
- `tools/shell_qa.py` gives the private session two app folders, so the folder tile and the opened dialog are rendered. `tests/test_shell_css.py` asserts uniform folder radii, folder fill alpha below 0.6, panel font and icon sizes, clock face, and the preset keys.

Headless visual QA (`tools/shell_qa.py`) and the fixes it found:

- New `tools/shell_qa.py`: renders all three variants in a real `gnome-shell --headless` (private HOME, session and system bus, fake services from `tools/qa/mockbus.js`, memory-capped scope) and checks top-bar font size, dock margins and cut-off labels. Screenshots in `screenshots/` are now these renders; the old photo of a real desktop is gone.
- Quick Settings: toggles 192px wide (em sizing cut every title and subtitle), sans subtitles, split toggles joined into one pill, system buttons round 40px instead of tall pills.
- Popups keep 8px from the screen edge and the top bar; Quick Settings lines up with the right capsule. Slabs 0.96 opaque so windows no longer show through the calendar.
- Dock slab: equal 11px gap on all four sides (was 3px sides, 27px ends).
- Notification source and calendar weekday labels lost their last letter to letter-spacing; tracking removed there.
- Merlot Day: dark show-apps glyph, light app names on the dimmed overview, darker lock-screen dim for a readable clock.
- Preset sets the Bordeaux Aura accent per variant (it was Bordeaux's on all three).

Popup box and overview wallpaper fixes:

- The dim, square-cornered rectangle around every panel popup (calendar, Quick Settings) was the slab's `0 18px 40px` drop shadow: a BoxPointer clips its child's blurred shadow to a hard-edged box. `.popup-menu-content`, `.quick-settings` and `.candidate-popup-content` now carry no shadow (rendered in a headless gnome-shell before and after; any blur radius reproduced it). `tests/test_shell_css.py` guards the wrapper selectors.
- Overview: stock Yaru paints `#overviewGroup` flat `#222222`, so the wallpaper only showed inside the rounded workspace box. The preset turns blur-my-shell's overview component back on with a new `pipeline_bordeaux_overview` (radius 0, brightness 0.8 dark / 0.92 light): a dimmed full-screen wallpaper, no blur passes. `#overviewGroup` falls back to `bg-0`.

Gold strip removal:

- Every asymmetric gold border (top edge on the dock, top-bar capsules, Quick Settings, menus, notifications, app folders, OSD, Alt-Tab, dialogs, tooltips, lock screen widgets) is now a uniform 1px `border` hairline; the dark `lip` bottom edge is gone too, so rounded corners no longer taper.
- Removed the gold left rule on active menu items, the gold bar on GTK4 sidebar rows, gold separator in the dock, gold-bordered calendar today, and the gold workspace-switcher bar (now round dots). Alt-Tab selection is a thin gold full outline instead of an underline tick.
- Dock running indicator style DASHES to DEFAULT (round dots; focused app gold). The Activities workspace indicator is neutral light, since the shell stretches the active dot into a pill.
- blur-my-shell popup blur turned off in the preset: its rectangular blur surface showed as a larger dark box around Quick Settings.

Dock and performance pass:

- Dock aura: new optional `bordeaux-aura@hamza-gouda` extension, a faint glow in each app's own colour behind the dock icons (icons untouched), with tests for its colour maths.

- Dock slab: equal 12px left/right margins (was 12/8), so the icons are centred in the slab.

- Dock: `dock-fixed` false, `autohide` and `intellihide` true (mode ALL_WINDOWS),
  pressure barrier (`require-pressure-to-show` true, threshold 30, because dwell mode did not reliably reveal the hidden dock), 0.25 s show window / 0.2 s hide delay, 0.15 s animation, so it hides only
  when a window overlaps it and apps get the full width.
- Dock icons: `dash-max-icon-size` 44 to 48.
- Blur my Shell: dock and overview blur off, it re-blurs every frame while windows animate (lock screen blur kept).
- Dock slab: opaque gradient (no longer relies on blur) and no drop shadow.
- Overview: no box-shadow on app folders and the folder dialog, opaque matte fill instead of translucent layers.
- Just Perfection `animation` 3 to 4 (range 0-8, 1 is stock, higher is faster).
- Activities capsule: workspace indicator is a round 6px gold dot instead of a 6x3 strip
  (inactive dots are dimmed and shrunk by the Shell itself; the Shell still widens the active one).
- Wallpapers and GRUB images: removed the diagonal gold hairline from all variants.

- Three variants: Bordeaux and Oxblood Noir (dark), Merlot Day (light),
  each with a GNOME Shell theme and GTK 3 / GTK 4 colors.
- `install.sh` / `uninstall.sh`: per-user install with a saved backup,
  variant switching and `--dry-run`.
- `install-boot.sh`: optional GRUB menu theme (per-variant image, `--variant`)
  and Plymouth boot splash.
- Original wallpapers and GRUB images, generated by `tools/make_wallpapers.py`;
  `install.sh --wallpaper` sets them. No sound theme ships.
- `tools/check_contrast.py`: WCAG check of every color pair, read from the
  CSS; runs in CI with shellcheck and an install/uninstall test.

[Unreleased]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.9...HEAD
[0.4.9]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.8...v0.4.9
[0.4.8]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.7...v0.4.8
[0.4.7]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.6...v0.4.7
[0.4.6]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.5...v0.4.6
[0.4.5]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/hamza-gouda1/bordeaux-gnome/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/hamza-gouda1/bordeaux-gnome/releases/tag/v0.2.0
