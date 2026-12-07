# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
{
  description = "Bordeaux GNOME — Atelier v3 design system, Studio control center, CLI, themes, icons, sounds, and Shell extensions";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      supportedSystems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs supportedSystems;
      version = "0.4.1";
    in
    {
      packages = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
          lib = pkgs.lib;

          bordeaux-studio = pkgs.rustPlatform.buildRustPackage {
            pname = "bordeaux-studio";
            inherit version;
            src = ./.;
            cargoRoot = "studio";
            cargoLock.lockFile = ./studio/Cargo.lock;

            nativeBuildInputs = with pkgs; [
              pkg-config
              wrapGAppsHook4
              makeWrapper
              glib
            ];

            buildInputs = with pkgs; [
              gtk4
              libadwaita
              glib
            ];

            postInstall = ''
              install -Dm0644 studio/data/io.github.hamzagouda.BordeauxStudio.desktop \
                "$out/share/applications/io.github.hamzagouda.BordeauxStudio.desktop"
              install -Dm0644 studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml \
                "$out/share/metainfo/io.github.hamzagouda.BordeauxStudio.metainfo.xml"
              install -Dm0644 studio/data/io.github.hamzagouda.BordeauxStudio.svg \
                "$out/share/icons/hicolor/scalable/apps/io.github.hamzagouda.BordeauxStudio.svg"
              mkdir -p "$out/share/bordeaux-gnome"
              cp -a tokens themes apps presets wallpapers icons sounds boot install-boot.sh "$out/share/bordeaux-gnome/"
            '';

            preFixup = ''
              gappsWrapperArgs+=(--set-default BORDEAUX_REPO "$out/share/bordeaux-gnome")
            '';

            postFixup = ''
              if [ -x "$out/bin/bordeaux-ctl" ]; then
                wrapProgram "$out/bin/bordeaux-ctl" --set-default BORDEAUX_REPO "$out/share/bordeaux-gnome"
              fi
            '';

            meta = with lib; {
              description = "Native GTK 4 / Libadwaita control center and CLI for Bordeaux GNOME";
              homepage = "https://github.com/hamza-gouda1/bordeaux-gnome";
              license = licenses.gpl3Plus;
              mainProgram = "bordeaux-studio";
              platforms = platforms.linux;
            };
          };

          bordeaux-aura = pkgs.stdenvNoCC.mkDerivation {
            pname = "gnome-shell-extension-bordeaux-aura";
            inherit version;
            src = ./extensions/bordeaux-aura@hamza-gouda;
            nativeBuildInputs = [ pkgs.glib ];
            buildPhase = ''
              glib-compile-schemas --strict schemas
            '';
            installPhase = ''
              local dest="$out/share/gnome-shell/extensions/bordeaux-aura@hamza-gouda"
              mkdir -p "$dest"
              cp -a . "$dest/"
              rm -rf "$dest/.gitignore" "$dest/variants/.mimosa"
            '';
            meta = with lib; {
              description = "GLSL liquid top-bar notches, radial icon aura, spring motion, and theme following for GNOME Shell";
              homepage = "https://github.com/hamza-gouda1/bordeaux-gnome";
              license = licenses.gpl3Plus;
              platforms = platforms.linux;
            };
          };

          focus-keys = pkgs.stdenvNoCC.mkDerivation {
            pname = "gnome-shell-extension-focus-keys";
            inherit version;
            src = ./extensions/focus-keys@hamza-gouda;
            nativeBuildInputs = [ pkgs.glib ];
            buildPhase = ''
              glib-compile-schemas --strict schemas
            '';
            installPhase = ''
              local dest="$out/share/gnome-shell/extensions/focus-keys@hamza-gouda"
              mkdir -p "$dest"
              cp -a . "$dest/"
            '';
            meta = with lib; {
              description = "Wayland-native app focus shortcuts and animated Show Desktop for GNOME Shell";
              homepage = "https://github.com/hamza-gouda1/bordeaux-gnome";
              license = licenses.gpl3Plus;
              platforms = platforms.linux;
            };
          };

          bordeaux-gnome = pkgs.symlinkJoin {
            name = "bordeaux-gnome-${version}";
            paths = [
              bordeaux-studio
              bordeaux-aura
              focus-keys
              (pkgs.stdenvNoCC.mkDerivation {
                pname = "bordeaux-gnome-assets";
                inherit version;
                src = ./.;
                nativeBuildInputs = [ pkgs.python3 ];
                installPhase = ''
                  mkdir -p "$out/share/themes" "$out/share/icons" \
                    "$out/share/sounds/bordeaux" \
                    "$out/share/backgrounds/bordeaux-gnome" \
                    "$out/share/gnome-background-properties"
                  cp -a themes/. "$out/share/themes/"
                  cp -a icons/. "$out/share/icons/"
                  cp -a sounds/bordeaux/. "$out/share/sounds/bordeaux/"
                  cp -a wallpapers/*.jpg wallpapers/dynamic/*.jpg wallpapers/collections \
                    "$out/share/backgrounds/bordeaux-gnome/"
                  python3 - wallpapers/dynamic/bordeaux-24h.xml.tmpl \
                    "$out/share/backgrounds/bordeaux-gnome/bordeaux-24h.xml" \
                    "$out/share/backgrounds/bordeaux-gnome" <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
text = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
pathlib.Path(sys.argv[2]).write_text(text.replace('${BG_DIR}', escape(sys.argv[3])), encoding='utf-8')
PY
                  python3 - wallpapers/dynamic/bordeaux-24h-properties.xml.tmpl \
                    "$out/share/gnome-background-properties/bordeaux-24h.xml" \
                    "$out/share/backgrounds/bordeaux-gnome" <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
text = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
pathlib.Path(sys.argv[2]).write_text(text.replace('${BG_DIR}', escape(sys.argv[3])), encoding='utf-8')
PY
                '';
              })
            ];
            meta = with lib; {
              description = "Complete Bordeaux GNOME Atelier v3 desktop system";
              homepage = "https://github.com/hamza-gouda1/bordeaux-gnome";
              license = licenses.gpl3Plus;
              platforms = platforms.linux;
            };
          };
        in
        {
          inherit bordeaux-gnome bordeaux-studio bordeaux-aura focus-keys;
          default = bordeaux-gnome;
        });

      homeManagerModules.default = { config, lib, pkgs, ... }:
        let
          cfg = config.programs.bordeaux-gnome;
          pkgSet = self.packages.${pkgs.stdenv.hostPlatform.system};
        in
        {
          options.programs.bordeaux-gnome = {
            enable = lib.mkEnableOption "Bordeaux GNOME Atelier desktop theme and tools";
            variant = lib.mkOption {
              type = lib.types.enum [ "Bordeaux" "Oxblood-Noir" "Merlot-Day" ];
              default = "Bordeaux";
              description = "Active Bordeaux GNOME variant.";
            };
            followColorScheme = lib.mkOption {
              type = lib.types.bool;
              default = true;
              description = "Follow GNOME Dark Style automatically via bordeaux-aura.";
            };
            motionProfile = lib.mkOption {
              type = lib.types.enum [ "liquid" "silk" "spring" "cinema" "atelier" "velvet" "crisp" ];
              default = "liquid";
              description = "Analytical spring / easing motion profile.";
            };
            liquidSurfaces = lib.mkOption {
              type = lib.types.bool;
              default = true;
              description = "Enable direct-stage GLSL liquid notches and slabs.";
            };
            enableExtensions = lib.mkOption {
              type = lib.types.bool;
              default = true;
              description = "Enable user-theme, bordeaux-aura, and focus-keys in GNOME Shell.";
            };
          };

          config = lib.mkIf cfg.enable {
            home.packages = [ pkgSet.bordeaux-gnome ];
            xdg.configFile."gtk-3.0/gtk.css".source = "${pkgSet.bordeaux-gnome}/share/themes/${cfg.variant}/gtk-3.0/gtk.css";
            xdg.configFile."gtk-4.0/gtk.css".source = "${pkgSet.bordeaux-gnome}/share/themes/${cfg.variant}/gtk-4.0/gtk.css";
            dconf.settings = {
              "org/gnome/desktop/interface" = {
                gtk-theme = if cfg.variant == "Merlot-Day" then "Adwaita" else "Adwaita-dark";
                icon-theme = if cfg.variant == "Merlot-Day" then "Bordeaux-Folders-Light" else "Bordeaux-Folders";
                cursor-theme = if cfg.variant == "Merlot-Day" then "Bordeaux-Cursor-Light" else "Bordeaux-Cursor";
                color-scheme = if cfg.variant == "Merlot-Day" then "default" else "prefer-dark";
              };
              "org/gnome/shell/extensions/user-theme" = {
                name = cfg.variant;
              };
              "org/gnome/shell/extensions/bordeaux-aura" = {
                enabled = true;
                follow-color-scheme = cfg.followColorScheme;
                animation-profile = cfg.motionProfile;
                liquid-surfaces = cfg.liquidSurfaces;
              };
            } // lib.optionalAttrs cfg.enableExtensions {
              "org/gnome/shell".enabled-extensions = lib.mkDefault [
                "user-theme@gnome-shell-extensions.gcampax.github.com"
                "bordeaux-aura@hamza-gouda"
                "focus-keys@hamza-gouda"
              ];
            };
          };
        };

      devShells = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              cargo
              rustc
              clippy
              rustfmt
              pkg-config
              gtk4
              libadwaita
              glib
              python3
              python3Packages.pygobject3
              python3Packages.pycairo
              python3Packages.pillow
              python3Packages.pyyaml
              python3Packages.numpy
              ffmpeg
              gjs
              nodejs
              shellcheck
              desktop-file-utils
              appstream
            ];
          };
        });
    };
}
