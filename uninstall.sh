#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Remove Bordeaux GNOME and restore the settings saved by install.sh.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
CONF=${XDG_CONFIG_HOME:-$HOME/.config}
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/bordeaux-gnome
DRY=0
_TMPDIRS=()
cleanup() {
    [ "${#_TMPDIRS[@]}" -eq 0 ] || rm -rf -- "${_TMPDIRS[@]}"
}
trap cleanup EXIT

case ${1:-} in
    -n|--dry-run) DRY=1 ;;
    -h|--help) echo "usage: $(basename "$0") [--dry-run]"; exit 0 ;;
    "") ;;
    *) echo "usage: $(basename "$0") [--dry-run]" >&2; exit 2 ;;
esac

say() { printf '%s\n' "$*"; }
warn() { printf 'note: %s\n' "$*" >&2; }
run() {
    if [ "$DRY" = 1 ]; then
        printf '  would run:'; printf ' %q' "$@"; printf '\n'
    else
        "$@"
    fi
}


if [ ! -d "$STATE/backup" ]; then
    say "No Bordeaux installation backup found; leaving settings and files unchanged."
    exit 0
fi

restore_asset() {
    local key=$1 dest=$2 saved="$STATE/backup/assets/$1"
    [ -f "$saved.recorded" ] || return 1
    if [[ "$key" == gtk-*.css ]] && [ ! -e "$saved" ] && [ ! -L "$saved" ] &&
       { [ -e "$dest" ] || [ -L "$dest" ]; }; then
        local version=${key#gtk-}
        version=${version%.css}
        if ! is_ours "$dest" "$version"; then
            warn "$dest was changed after install; leaving it"
            return 0
        fi
    fi
    run rm -rf -- "$dest"
    if [ -e "$saved" ] || [ -L "$saved" ]; then
        run mkdir -p "$(dirname "$dest")"
        run cp -a -- "$saved" "$dest"
    fi
}

# restore_files KEY SRC DEST: undo our copy of SRC's files inside DEST, a folder the
# user shares with us (~/.config/Kvantum, kitty/themes, ...). Only paths we ship are
# touched, so anything added there since the install survives. The first-install
# snapshot of DEST supplies the originals of files we replaced.
restore_files() {
    local src=$2 dest=$3 saved="$STATE/backup/assets/$1" f rel recorded=0
    [ -d "$src" ] || return 0
    if [ -f "$saved.recorded" ]; then
        recorded=1
    elif [ ! -d "$dest" ]; then
        return 0
    fi
    while IFS= read -r -d '' f; do
        rel=${f#"$src"/}
        if [ "$recorded" = 1 ]; then
            if [ ! -L "$saved" ] && [ -f "$saved/$rel" ]; then
                run mkdir -p "$(dirname "$dest/$rel")"
                run cp -a -- "$saved/$rel" "$dest/$rel"
            elif [ -e "$dest/$rel" ] || [ -L "$dest/$rel" ]; then
                run rm -f -- "$dest/$rel"
            fi
        elif [ -f "$dest/$rel" ] && cmp -s "$f" "$dest/$rel"; then
            run rm -f -- "$dest/$rel"
        fi
    done < <(find "$src" -type f -print0)
    # Drop the folders we leave empty; DEST itself only if it was not there before.
    while IFS= read -r -d '' f; do
        rel=${f#"$src"}
        if [ -z "$rel" ] && [ "$recorded" = 1 ] && { [ -e "$saved" ] || [ -L "$saved" ]; }; then continue; fi
        if [ -d "$dest$rel" ] && [ ! -L "$dest$rel" ]; then
            run rmdir --ignore-fail-on-non-empty -- "$dest$rel"
        fi
    done < <(find "$src" -depth -type d -print0)
}

# reset_if_gone SCHEMA KEY DIR...: reset a key still naming one of our themes once
# no DIR has it (bordeaux-studio and bordeaux-ctl set these without a backup).
reset_if_gone() {
    local schema=$1 key=$2 cur d
    shift 2
    cur=$(gsettings get "$schema" "$key" 2>/dev/null) || return 0
    cur=${cur//\'/}
    case $cur in Bordeaux-*|bordeaux) ;; *) return 0 ;; esac
    for d in "$@"; do
        [ ! -e "$d/$cur" ] || return 0
    done
    run gsettings reset "$schema" "$key"
}

# GNOME extensions ship their schemas inside the extension, not in the system
# schema dir. Find the dir that defines a schema (user dir first).
schema_dir() {
    local base=${1%%:*} d
    gsettings list-schemas 2>/dev/null | grep -xF "$base" >/dev/null && return 0
    gsettings list-relocatable-schemas 2>/dev/null | grep -xF "$base" >/dev/null && return 0
    for d in "$DATA"/gnome-shell/extensions/*/schemas /usr/local/share/gnome-shell/extensions/*/schemas /usr/share/gnome-shell/extensions/*/schemas; do
        if grep -qsF "id=\"$base\"" "$d"/*.gschema.xml 2>/dev/null; then
            printf '%s\n' "$d"; return 0
        fi
    done
}
# gs SUBCOMMAND SCHEMA ARGS...: gsettings with the extension's schema dir when needed.
gs() {
    local d
    d=$(schema_dir "$2")
    if [ -n "$d" ]; then
        GSETTINGS_SCHEMA_DIR="$d${GSETTINGS_SCHEMA_DIR:+:$GSETTINGS_SCHEMA_DIR}" gsettings "$@"
    else
        gsettings "$@"
    fi
}
gs_run() {
    if [ "$DRY" = 1 ]; then
        printf '  would run: gsettings'; printf ' %q' "$@"; printf '\n'
    else
        gs "$@"
    fi
}

# True if the file is one of the gtk.css files this repo ships.
is_ours() {
    local f=$1 v=$2 t
    for t in "$ROOT"/themes/*/; do
        cmp -s "$f" "$t/gtk-$v.0/gtk.css" && return 0
    done
    return 1
}

if [ -f "$STATE/backup/gsettings.txt" ]; then
    say "Restoring your saved GNOME settings"
    while read -r schema key value; do
        if gs writable "$schema" "$key" >/dev/null 2>&1; then
            gs_run set "$schema" "$key" "$value"
        fi
    done < "$STATE/backup/gsettings.txt"
else
    warn "no saved settings found in $STATE; leaving GNOME settings as they are"
fi

if [ -f "$STATE/backup/preset.txt" ]; then
    say "Restoring the preset keys (fonts, dock, extensions, Terminal profile)"
    while read -r schema key state value; do
        gs writable "$schema" "$key" >/dev/null 2>&1 || continue
        if [ "$state" = D ]; then
            gs_run reset "$schema" "$key"
        else
            gs_run set "$schema" "$key" "$value"
        fi
    done < "$STATE/backup/preset.txt"
fi

# remove_enabled UUID STATEDIR: drop UUID from enabled-extensions if install.sh added it.
remove_enabled() {
    local exts
    [ -f "$2/enabled-by-us" ] || return 0
    gsettings writable org.gnome.shell enabled-extensions >/dev/null 2>&1 || return 0
    exts=$(python3 - "$(gsettings get org.gnome.shell enabled-extensions)" "$1" <<'PY'
import sys

from gi.repository import GLib

cur = GLib.Variant.parse(GLib.VariantType("as"), sys.argv[1]).unpack()
print(GLib.Variant("as", [e for e in cur if e != sys.argv[2]]).print_(False))
PY
)
    if [ "$exts" != "$(gsettings get org.gnome.shell enabled-extensions)" ]; then
        run gsettings set org.gnome.shell enabled-extensions "$exts"
    fi
}

remove_enabled "user-theme@gnome-shell-extensions.gcampax.github.com" "$STATE/user-theme"

if [ -f "$STATE/flatpak" ] && command -v flatpak >/dev/null 2>&1; then
    while IFS= read -r fs; do
        [ -n "$fs" ] || continue
        run flatpak override --user --nofilesystem="$fs"
    done < "$STATE/flatpak"
fi
if [ -f "$STATE/flatpak-env" ] && command -v flatpak >/dev/null 2>&1; then
    while IFS= read -r ev; do
        [ -n "$ev" ] || continue
        run flatpak override --user --unset-env="$ev"
    done < "$STATE/flatpak-env"
fi

# Focus Keys: take out only the shortcuts and the enable that install.sh added
# (other tools, e.g. tuf-control, may have added their own entries).
FOCUS_UUID=focus-keys@hamza-gouda
FOCUS_SCHEMA=org.gnome.shell.extensions.focus-keys
FSTATE=$STATE/focus-keys
if [ -d "$FSTATE" ]; then
    say "Removing the Focus Keys shortcuts added by install.sh"
    if [ -s "$FSTATE/bindings-added" ] && gs writable "$FOCUS_SCHEMA" bindings >/dev/null 2>&1; then
        left=$(python3 - "$(gs get "$FOCUS_SCHEMA" bindings)" "$FSTATE/bindings-added" <<'PY'
import sys

from gi.repository import GLib

cur = GLib.Variant.parse(GLib.VariantType("as"), sys.argv[1]).unpack()
ours = set(open(sys.argv[2]).read().splitlines())
left = [e for e in cur if e not in ours]
print(GLib.Variant("as", left).print_(False) if left else "RESET")
PY
)
        if [ "$left" = RESET ]; then
            gs_run reset "$FOCUS_SCHEMA" bindings
        else
            gs_run set "$FOCUS_SCHEMA" bindings "$left"
        fi
    fi
    remove_enabled "$FOCUS_UUID" "$FSTATE"
    if ! restore_asset "extension-$FOCUS_UUID" "$DATA/gnome-shell/extensions/$FOCUS_UUID"; then
        run rm -rf "${DATA:?}/gnome-shell/extensions/$FOCUS_UUID"
    fi
fi

# Bordeaux Aura (light/dark following): its keys came back with preset.txt above.
AURA_UUID=bordeaux-aura@hamza-gouda
ASTATE=$STATE/aura
if [ -d "$ASTATE" ]; then
    remove_enabled "$AURA_UUID" "$ASTATE"
    if restore_asset "extension-$AURA_UUID" "$DATA/gnome-shell/extensions/$AURA_UUID"; then
        :
    elif [ -f "$ASTATE/installed-by-us" ] && [ ! -f "$ASTATE/preexisting" ]; then
        say "Removing the Bordeaux Aura extension"
        run rm -rf "${DATA:?}/gnome-shell/extensions/$AURA_UUID"
    fi
fi

say "Restoring GTK 3 and GTK 4 styles"
for v in 3 4; do
    css="$CONF/gtk-$v.0/gtk.css"
    if restore_asset "gtk-$v.css" "$css"; then
        :
    elif [ -f "$STATE/backup/gtk-$v.0.css" ]; then
        run cp "$STATE/backup/gtk-$v.0.css" "$css"
    elif [ -f "$css" ] && is_ours "$css" "$v"; then
        run rm -f "$css"
    elif [ -f "$css" ]; then
        warn "$css was changed after install; leaving it"
    fi
done

say "Removing installed files"
for dir in "$ROOT"/themes/*/; do
    name=$(basename "$dir")
    if ! restore_asset "theme-$name" "$DATA/themes/$name"; then
        run rm -rf "${DATA:?}/themes/$name"
    fi
done
# Put back any older ~/.themes copies that install.sh moved aside.
if [ -d "$STATE/backup/legacy-themes" ]; then
    for dir in "$STATE"/backup/legacy-themes/*/; do
        [ -d "$dir" ] || continue
        name=$(basename "$dir")
        case $name in *.[0-9]*) continue ;; esac
        if [ ! -e "$HOME/.themes/$name" ]; then
            run mkdir -p "$HOME/.themes"
            run cp -a -- "${dir%/}" "$HOME/.themes/$name"
        fi
    done
fi
# The sounds dir came from an older version that shipped a sound theme.
if ! restore_asset wallpapers "$DATA/backgrounds/bordeaux-gnome"; then
    run rm -rf -- "${DATA:?}/backgrounds/bordeaux-gnome"
fi
if ! restore_asset bg-props-bordeaux "$DATA/gnome-background-properties/bordeaux-24h.xml"; then
    run rm -f -- "$DATA/gnome-background-properties/bordeaux-24h.xml"
fi
for ic in \
    Bordeaux-Folders Bordeaux-Folders-Light Bordeaux-Minimal Bordeaux-Folders-Classic Bordeaux-Folders-Classic-Light \
    Bordeaux-Cursor Bordeaux-Cursor-Light Bordeaux-Cursor-Alabaster Bordeaux-Cursor-Vintage Bordeaux-Cursor-Vintage-Light; do
    if ! restore_asset "icons-$ic" "$DATA/icons/$ic" &&
       cmp -s "$ROOT/icons/$ic/index.theme" "$DATA/icons/$ic/index.theme"; then
        run rm -rf -- "${DATA:?}/icons/$ic"    # copied by bordeaux-studio or bordeaux-ctl
    fi
done
if ! restore_asset sound-bordeaux "$DATA/sounds/bordeaux"; then
    if [ -f "$DATA/sounds/bordeaux/index.theme" ] && cmp -s "$ROOT/sounds/bordeaux/index.theme" "$DATA/sounds/bordeaux/index.theme"; then
        run rm -rf -- "${DATA:?}/sounds/bordeaux"
    fi
fi
restore_files app-ptyxis "$ROOT/apps/ptyxis" "$DATA/org.gnome.Ptyxis/palettes"
restore_files app-ghostty "$ROOT/apps/ghostty" "$CONF/ghostty/themes"
restore_files app-kitty "$ROOT/apps/kitty" "$CONF/kitty/themes"
restore_files app-alacritty "$ROOT/apps/alacritty" "$CONF/alacritty/themes"
restore_files app-gtksourceview "$ROOT/apps/gtksourceview-5" "$DATA/gtksourceview-5/styles"
restore_files app-qt6ct "$ROOT/apps/qt6ct" "$CONF/qt6ct/colors"
restore_files app-kvantum "$ROOT/apps/kvantum" "$CONF/Kvantum"
restore_files app-neovim "$ROOT/apps/neovim" "$CONF/nvim/colors"
restore_files app-tmux "$ROOT/apps/tmux" "$CONF/tmux/themes"
restore_files app-starship "$ROOT/apps/starship" "$CONF/starship/themes"
restore_files app-bat "$ROOT/apps/bat" "$CONF/bat/themes"
restore_files app-fzf "$ROOT/apps/fzf" "$CONF/fzf/themes"
if ! restore_asset app-chromium "$DATA/bordeaux-gnome/chromium/Bordeaux-Atelier"; then
    run rm -rf -- "${DATA:?}/bordeaux-gnome/chromium/Bordeaux-Atelier"
fi
if ! restore_asset app-firefox "$DATA/bordeaux-gnome/firefox"; then
    run rm -rf -- "${DATA:?}/bordeaux-gnome/firefox"
fi
if [ -f "$STATE/firefox-profiles" ]; then
    ff_idx=0
    while IFS= read -r ff_prof; do
        [ -n "$ff_prof" ] || continue
        ff_idx=$((ff_idx + 1))
        ff_clean=${ff_prof%/}
        ff_key=$(printf '%s' "$ff_clean" | python3 -c "import hashlib, pathlib, re, sys; p = sys.stdin.read(); stem = re.sub(r'[^A-Za-z0-9._-]+', '-', pathlib.Path(p).name).strip('-') or 'profile'; h = hashlib.sha256(p.encode()).hexdigest()[:8]; print(f'{stem}-{h}')")
        if ! restore_asset "firefox-chrome-$ff_key" "$ff_clean/chrome/userChrome.css"; then
            restore_asset "firefox-chrome-$ff_idx" "$ff_clean/chrome/userChrome.css" || true
        fi
        if ! restore_asset "firefox-userjs-$ff_key" "$ff_clean/user.js"; then
            restore_asset "firefox-userjs-$ff_idx" "$ff_clean/user.js" || true
        fi
        if [ -d "$ff_clean/chrome" ]; then
            run rmdir --ignore-fail-on-non-empty -- "$ff_clean/chrome"
        fi
    done < "$STATE/firefox-profiles"
fi
for d in "$DATA/bordeaux-gnome/chromium" "$DATA/bordeaux-gnome"; do
    if [ -d "$d" ] && [ ! -L "$d" ]; then
        run rmdir --ignore-fail-on-non-empty -- "$d"
    fi
done
restore_asset app-vscode "$HOME/.vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0" || true
restore_asset bordeaux-ctl "$HOME/.local/bin/bordeaux-ctl" || true
restore_asset bordeaux-studio "$HOME/.local/bin/bordeaux-studio" || true
restore_asset studio-desktop "$DATA/applications/io.github.hamzagouda.BordeauxStudio.desktop" || true
restore_asset studio-icon "$DATA/icons/hicolor/scalable/apps/io.github.hamzagouda.BordeauxStudio.svg" || true
run rm -rf -- "${DATA:?}/sounds/bordeaux-velvet"
reset_if_gone org.gnome.desktop.interface icon-theme "$DATA/icons" "$HOME/.icons" /usr/share/icons
reset_if_gone org.gnome.desktop.interface cursor-theme "$DATA/icons" "$HOME/.icons" /usr/share/icons
sound_was=$(gsettings get org.gnome.desktop.sound theme-name 2>/dev/null || true)
reset_if_gone org.gnome.desktop.sound theme-name "$DATA/sounds" /usr/share/sounds
if [ "$sound_was" = "'bordeaux'" ] && [ ! -e "$DATA/sounds/bordeaux" ]; then
    if [ ! -f "$STATE/backup/preset.txt" ] || ! grep -q '^org\.gnome\.desktop\.sound event-sounds ' "$STATE/backup/preset.txt"; then
        run gsettings reset org.gnome.desktop.sound event-sounds 2>/dev/null || true
    fi
fi
if [ -n "$(ls -A "$STATE/presets" 2>/dev/null)" ]; then
    say "Keeping your saved Studio presets in $STATE/presets"
    run find "$STATE" -mindepth 1 -maxdepth 1 ! -name presets -exec rm -rf -- {} +
else
    run rm -rf "$STATE"
fi

say "Done."
