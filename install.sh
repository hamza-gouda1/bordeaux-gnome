#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Install a Bordeaux variant for the current user. No root needed.
# The first run saves your current settings; uninstall.sh puts them back.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
CONF=${XDG_CONFIG_HOME:-$HOME/.config}
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/bordeaux-gnome
_TMPDIRS=()
cleanup() {
    [ "${#_TMPDIRS[@]}" -eq 0 ] || rm -rf -- "${_TMPDIRS[@]}"
}
trap cleanup EXIT
LEGACY_BACKUP=0
if [ -d "$STATE/backup" ] && [ ! -d "$STATE/backup/assets" ]; then
    LEGACY_BACKUP=1
fi
USER_THEME_EXT=user-theme@gnome-shell-extensions.gcampax.github.com

VARIANT=bordeaux
DRY=0
WALLPAPER=0
PRESET=1
ICONS=0
CURSOR=0
TERM_DEFAULT=0
SHORTCUTS=1
FLATPAK=auto
SOUNDS=0
DYN_WALLPAPER=0
APPS=0
CEREMONIAL=0
BUILD_STUDIO=0
THEMES=1
FOCUS_UUID=focus-keys@hamza-gouda
FOCUS_SCHEMA=org.gnome.shell.extensions.focus-keys
# App shortcuts the Focus Keys extension gets by default (ACCELERATOR=desktop id).
FOCUS_DEFAULTS=("<Control>F9=spotify.desktop")
FOLLOW=1
AURA_UUID=bordeaux-aura@hamza-gouda
AURA_SCHEMA=org.gnome.shell.extensions.bordeaux-aura
LIGHT_THEME=Merlot-Day

usage() {
    cat <<EOF
usage: $(basename "$0") [--variant NAME] [--wallpaper] [--dynamic-wallpaper] [--dry-run]
       [--no-preset] [--icons] [--cursor] [--sounds] [--apps] [--ceremonial-font]
       [--build-studio] [--terminal-default] [--no-shortcuts] [--static]
       [--themes] [--flatpak|--no-flatpak] [--yes]

  -v, --variant NAME   bordeaux (default), oxblood-noir, merlot-day: the one shown
                       now. The desktop then follows the Dark Style switch: Merlot
                       Day when it is off, the dark variant (bordeaux unless you
                       chose oxblood-noir) when it is on
      --static         one variant only, no following (no Bordeaux Aura extension)
      --wallpaper      also set the wallpapers: Merlot Day for light, the dark
                       variant's for dark (with --static, the variant's for both)
      --dynamic-wallpaper  install 24-hour living slideshow wallpaper XML
  -n, --dry-run        print what would change, change nothing
      --no-preset      skip the desktop preset (fonts, Ubuntu Dock, Blur my Shell,
                       Just Perfection) and the GNOME Terminal profile
      --icons          install & apply Bordeaux-Folders{,-Light} + Minimal/Classic sets
      --cursor         install & apply Bordeaux-Cursor{,-Light,-Alabaster,-Vintage}
      --sounds         install & apply synthesized Bordeaux acoustic sound theme
      --apps           install Atelier themes for Ptyxis, Ghostty, Kitty, Alacritty,
                       GtkSourceView 5, qt6ct, Kvantum, VS Code, Neovim, Tmux,
                       Starship, Bat, Fzf, Firefox, and Chromium
      --ceremonial-font  show the lock-screen clock in Georgia (or your system serif)
      --build-studio   compile native Rust bordeaux-studio & bordeaux-ctl before installing
      --terminal-default  make the Bordeaux Terminal profile the default one
      --no-shortcuts   skip the Focus Keys extension (app shortcuts that bring an
                       open window to the front instead of an "is ready"
                       notification) and its default Control+F9 = Spotify
      --themes         explicitly install shell & GTK themes (default)
      --flatpak        grant user Flatpak apps GTK/theme/icon overrides (auto when flatpak exists)
      --no-flatpak     skip Flatpak user overrides
  -y, --yes            non-interactive mode (default)
EOF
}

while [ $# -gt 0 ]; do
    case $1 in
        -v|--variant) VARIANT=${2:?missing variant name}; shift 2 ;;
        --wallpaper) WALLPAPER=1; shift ;;
        --dynamic-wallpaper) DYN_WALLPAPER=1; shift ;;
        -n|--dry-run) DRY=1; shift ;;
        --no-preset) PRESET=0; shift ;;
        --with-preset) PRESET=1; shift ;;
        --icons) ICONS=1; shift ;;
        --cursor) CURSOR=1; shift ;;
        --sounds) SOUNDS=1; shift ;;
        --apps) APPS=1; shift ;;
        --ceremonial-font) CEREMONIAL=1; shift ;;
        --build-studio) BUILD_STUDIO=1; shift ;;
        --terminal-default) TERM_DEFAULT=1; shift ;;
        --no-shortcuts) SHORTCUTS=0; shift ;;
        --static) FOLLOW=0; shift ;;
        --themes) THEMES=1; shift ;;
        --flatpak) FLATPAK=1; shift ;;
        --no-flatpak) FLATPAK=0; shift ;;
        -y|--yes|--non-interactive) shift ;;
        -h|--help) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done

if ! command -v python3 >/dev/null 2>&1 || ! python3 -c 'from gi.repository import Gio, GLib' >/dev/null 2>&1; then
    echo "error: python3 and PyGObject (python3-gi) are required (Ubuntu: sudo apt install python3-gi)" >&2
    exit 1
fi

detect_gtk_theme() {
    local scheme=$1 d c
    local -a candidates
    if [ "$scheme" = dark ]; then
        candidates=(Yaru-dark adw-gtk3-dark Adwaita-dark)
    else
        candidates=(Yaru adw-gtk3 Adwaita)
    fi
    for c in "${candidates[@]}"; do
        for d in "$DATA/themes" "$HOME/.themes" /usr/local/share/themes /usr/share/themes; do
            if [ -d "$d/$c" ]; then
                printf '%s\n' "$c"
                return 0
            fi
        done
    done
    # Adwaita / Adwaita-dark are built into libgtk-3.so on Fedora/Arch where Yaru is absent.
    if [ "$scheme" = dark ]; then
        printf 'Adwaita-dark\n'
    else
        printf 'Adwaita\n'
    fi
}

VARIANT_NORM=$(printf '%s' "$VARIANT" | tr '[:upper:]_' '[:lower:]-')
case $VARIANT_NORM in
    bordeaux) VARIANT=bordeaux; THEME=Bordeaux; GTK_THEME=$(detect_gtk_theme dark); SCHEME=prefer-dark ;;
    oxblood-noir|noir) VARIANT=oxblood-noir; THEME=Oxblood-Noir; GTK_THEME=$(detect_gtk_theme dark); SCHEME=prefer-dark ;;
    merlot-day|merlot) VARIANT=merlot-day; THEME=Merlot-Day; GTK_THEME=$(detect_gtk_theme light); SCHEME=prefer-light ;;
    *) echo "unknown variant: $VARIANT" >&2; usage >&2; exit 2 ;;
esac
if [ "$SCHEME" = prefer-dark ]; then DARK_THEME=$THEME; else DARK_THEME=Bordeaux; fi

say() { printf '%s\n' "$*"; }
warn() { printf 'note: %s\n' "$*" >&2; }
run() {
    if [ "$DRY" = 1 ]; then
        printf '  would run:'; printf ' %q' "$@"; printf '\n'
    else
        "$@"
    fi
}
sanitize_perms() {
    local target=$1
    [ "$DRY" = 0 ] || return 0
    [ -e "$target" ] || return 0
    chmod -R u+rwX,go+rX,go-w -- "$target"
}
has_key() { gsettings writable "$1" "$2" >/dev/null 2>&1; }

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
has_pkey() { gs writable "$1" "$2" >/dev/null 2>&1; }
set_key() {
    if has_key "$1" "$2"; then
        run gsettings set "$1" "$2" "$3"
    else
        warn "skipping $1 $2 (schema not installed)"
    fi
}

BACKUP_KEYS=(
    "org.gnome.desktop.interface gtk-theme"
    "org.gnome.desktop.interface color-scheme"
    "org.gnome.shell.extensions.user-theme name"
    "org.gnome.desktop.background picture-uri"
    "org.gnome.desktop.background picture-uri-dark"
    "org.gnome.desktop.screensaver picture-uri"
)

backup() {
    if [ -d "$STATE/backup" ]; then
        say "Keeping the backup from your first install ($STATE/backup)."
        return
    fi
    say "Saving your current settings to $STATE/backup"
    [ "$DRY" = 1 ] && return
    mkdir -p "$STATE/backup"
    chmod 0700 "$STATE" "$STATE/backup"
    : > "$STATE/backup/gsettings.txt"
    local entry schema key
    for entry in "${BACKUP_KEYS[@]}"; do
        read -r schema key <<<"$entry"
        if has_pkey "$schema" "$key"; then
            printf '%s %s %s\n' "$schema" "$key" "$(gs get "$schema" "$key")" >> "$STATE/backup/gsettings.txt"
        fi
    done
    local v
    for v in 3 4; do
        if [ -f "$CONF/gtk-$v.0/gtk.css" ]; then
            cp "$CONF/gtk-$v.0/gtk.css" "$STATE/backup/gtk-$v.0.css"
        fi
    done
}

# Preserve the first state of every destination we own, including symlinks.
# A marker also records absence, so reinstalling never backs up our own copy.
snapshot_asset() {
    local key=$1 dest=$2 saved="$STATE/backup/assets/$1"
    [ ! -f "$saved.recorded" ] || return 0
    if [ "$DRY" = 1 ]; then
        say "  would preserve $dest for uninstall"
        return
    fi
    mkdir -p "$STATE/backup/assets"
    chmod 0700 "$STATE/backup/assets"
    if [ "$LEGACY_BACKUP" = 1 ]; then
        case "$key" in
            gtk-*.css)
                local version=${key#gtk-}
                version=${version%.css}
                if [ -e "$STATE/backup/gtk-$version.0.css" ]; then
                    cp -a -- "$STATE/backup/gtk-$version.0.css" "$saved"
                fi
                : > "$saved.recorded"
                return
                ;;
            theme-*)
                if grep -q 'Bordeaux Design System' "$dest/gnome-shell/gnome-shell.css" 2>/dev/null; then
                    : > "$saved.recorded"
                    return
                fi
                ;;
        esac
    fi
    if [ -L "$dest" ] && [ -d "$dest" ]; then
        mkdir -p "$saved"
        cp -aL -- "$dest/." "$saved/"
    elif [ -e "$dest" ] || [ -L "$dest" ]; then
        cp -a -- "$dest" "$saved"
    fi
    : > "$saved.recorded"
}

# ---- preset: every key changed here is backed up first (first value wins) ----
PBACK=$STATE/backup/preset.txt

# Prints U when the key has a user value, D when it is at its default.
key_state_python() {
    python3 - "$1" "$2" 2>/dev/null <<'PY'
import sys
from gi.repository import Gio
schema, _, path = sys.argv[1].partition(":")
s = Gio.Settings.new_with_path(schema, path) if path else Gio.Settings.new(schema)
print("D" if s.get_user_value(sys.argv[2]) is None else "U")
PY
}

key_state() {
    local d
    d=$(schema_dir "$1")
    if [ -n "$d" ]; then
        GSETTINGS_SCHEMA_DIR="$d${GSETTINGS_SCHEMA_DIR:+:$GSETTINGS_SCHEMA_DIR}" \
            key_state_python "$1" "$2" || echo U
    else
        key_state_python "$1" "$2" || echo U
    fi
}

preset_backup() {
    local schema=$1 key=$2 st
    if [ -f "$PBACK" ] && awk -v s="$schema" -v k="$key" '$1==s && $2==k {f=1} END{exit !f}' "$PBACK"; then
        return
    fi
    st=$(key_state "$schema" "$key")
    if [ "$DRY" = 1 ]; then
        say "  would back up $schema $key ($st)"
        return
    fi
    mkdir -p "$STATE/backup"
    if [ "$st" = D ]; then
        printf '%s %s D\n' "$schema" "$key" >> "$PBACK"
    else
        printf '%s %s U %s\n' "$schema" "$key" "$(gs get "$schema" "$key")" >> "$PBACK"
    fi
}

preset_merge_python() {
    python3 - "$@" <<'PY'
import os
import sys

from gi.repository import Gio, GLib

schema_id = sys.argv[1].partition(":")[0]
key_name, cur_text, inc_text = sys.argv[2], sys.argv[3], sys.argv[4]
dirs = [d for d in os.environ.get("GSETTINGS_SCHEMA_DIR", "").split(":") if d]
src = Gio.SettingsSchemaSource.get_default()
for d in reversed(dirs):
    src = Gio.SettingsSchemaSource.new_from_directory(d, src, False)
schema = src.lookup(schema_id, True)
vtype = schema.get_key(key_name).get_value_type()
cur_v = GLib.Variant.parse(vtype, cur_text, None, None)
inc_v = GLib.Variant.parse(vtype, inc_text, None, None)
items = {}
for src_v in (cur_v, inc_v):
    for i in range(src_v.n_children()):
        entry = src_v.get_child_value(i)
        items[entry.get_child_value(0).get_string()] = entry.get_child_value(1)
if not items:
    print(cur_text)
    sys.exit(0)
entry_type = (cur_v.get_child_value(0) if cur_v.n_children() else inc_v.get_child_value(0)).get_type()
merged = GLib.Variant.new_array(
    entry_type,
    [GLib.Variant.new_dict_entry(GLib.Variant.new_string(k), v) for k, v in items.items()],
)
print("SAME" if cur_v.equal(merged) else merged.print_(True))
PY
}

preset_set() {
    local val=$3 cur d merged
    if has_pkey "$1" "$2"; then
        if [ "${val#merge:}" != "$val" ]; then
            val=${val#merge:}
            cur=$(gs get "$1" "$2")
            d=$(schema_dir "$1")
            if [ -n "$d" ]; then
                merged=$(GSETTINGS_SCHEMA_DIR="$d${GSETTINGS_SCHEMA_DIR:+:$GSETTINGS_SCHEMA_DIR}" \
                    preset_merge_python "$1" "$2" "$cur" "$val")
            else
                merged=$(preset_merge_python "$1" "$2" "$cur" "$val")
            fi
            preset_backup "$1" "$2"
            if [ "$merged" = SAME ]; then
                return
            fi
            val=$merged
        else
            preset_backup "$1" "$2"
        fi
        gs_run set "$1" "$2" "$val"
    else
        warn "skipping $1 $2 (schema not installed)"
    fi
}

theme_installed() {
    local d
    [ -d "$ROOT/icons/$1" ] && return 0
    for d in "$DATA/icons" "$HOME/.icons" /usr/local/share/icons /usr/share/icons; do
        [ -d "$d/$1" ] && return 0
    done
    return 1
}

apply_preset() {
    local file="$ROOT/presets/$THEME.preset" group schema key value name
    [ -f "$file" ] || { warn "no preset at $file; skipping"; return; }
    while read -r group schema key value; do
        case $group in ""|"#"*) continue ;; esac
        case $group in
            core|corners|tiling) [ "$PRESET" = 1 ] || continue ;;
            icons) [ "$ICONS" = 1 ] || continue ;;
            cursor) [ "$CURSOR" = 1 ] || continue ;;
            *) continue ;;
        esac
        if [ "$group" = corners ] || [ "$group" = tiling ]; then
            has_pkey "$schema" "$key" || continue
        elif [ "$group" != core ]; then
            name=${value//\'/}
            theme_installed "$name" || { warn "$group theme $name is not installed; skipping (nothing is downloaded)"; continue; }
        fi
        preset_set "$schema" "$key" "$value"
    done < "$file"
}

apply_terminal() {
    local theme=${1:-$THEME} file uuid base list def new line key value
    file="$ROOT/terminal/$theme.dconf"
    [ -f "$file" ] || return
    uuid=$(sed -n 's/^\[:\(.*\)\]$/\1/p' "$file")
    base="org.gnome.Terminal.Legacy.Profile:/org/gnome/terminal/legacy/profiles:/:$uuid/"
    if ! has_key org.gnome.Terminal.ProfilesList list; then
        warn "GNOME Terminal schemas not installed; skipping the Terminal profile"
        return
    fi
    list=$(gsettings get org.gnome.Terminal.ProfilesList list)
    if [ "$list" = "@as []" ] || [ "$list" = "[]" ]; then
        warn "GNOME Terminal has no profile list yet; open Terminal once, then run this again to add the profile"
        return
    fi
    say "Adding the $theme GNOME Terminal profile"
    while IFS= read -r line; do
        case $line in ""|"#"*|"["*) continue ;; esac
        key=${line%%=*}; value=${line#*=}
        preset_set "$base" "$key" "$value"
    done < "$file"
    case $list in
        *"'$uuid'"*) ;;
        *)
            preset_backup org.gnome.Terminal.ProfilesList list
            new="${list%]}, '$uuid']"
            gs_run set org.gnome.Terminal.ProfilesList list "$new" ;;
    esac
    if [ "$TERM_DEFAULT" = 1 ] && [ "$theme" = "$THEME" ]; then
        def=default
        preset_backup org.gnome.Terminal.ProfilesList "$def"
        gs_run set org.gnome.Terminal.ProfilesList "$def" "'$uuid'"
    fi
}

# ---- Focus Keys: app shortcuts handled by the shell ----
FSTATE=$STATE/focus-keys

# focus_merge CURRENT ENTRY...: CURRENT is the bindings value (GVariant text).
# Prints the merged list on the first line, then "add<TAB>entry" or
# "skip<TAB>entry<TAB>why" per entry. A key that already has an entry (the
# user's own choice) or is used by a GNOME custom shortcut is skipped.
focus_merge() {
    python3 - "$@" <<'PY'
import re
import sys

from gi.repository import Gio, GLib

ALIAS = {"ctrl": "control", "ctl": "control", "primary": "control", "mod1": "alt", "mod4": "super"}


def norm(a):
    mods, rest = set(), a.strip()
    while (m := re.match(r"<([^>]+)>", rest)):
        n = m.group(1).lower()
        mods.add(ALIAS.get(n, n))
        rest = rest[m.end():]
    k = rest.strip().lower()
    return "".join(f"<{x}>" for x in sorted(mods)) + (k[4:] if k.startswith("xf86") else k)


def custom():
    mk = "org.gnome.settings-daemon.plugins.media-keys"
    if not Gio.SettingsSchemaSource.get_default().lookup(mk, True):
        return {}
    out = {}
    for p in Gio.Settings.new(mk).get_strv("custom-keybindings"):
        c = Gio.Settings.new_with_path(mk + ".custom-keybinding", p)
        if c.get_string("binding"):
            out[norm(c.get_string("binding"))] = c.get_string("name")
    return out


cur = list(GLib.Variant.parse(GLib.VariantType("as"), sys.argv[1]).unpack())
have = {norm(e.rpartition("=")[0]) for e in cur if "=" in e}
taken = custom()
lines = []
for e in sys.argv[2:]:
    k = norm(e.rpartition("=")[0])
    if e in cur:
        lines.append(f"have\t{e}")
    elif k in have:
        lines.append(f"skip\t{e}\tthat key already has a Focus Keys shortcut")
    elif k in taken:
        lines.append(f"skip\t{e}\tthe GNOME custom shortcut \"{taken[k]}\" uses that key")
    else:
        cur.append(e)
        have.add(k)
        lines.append(f"add\t{e}")
print(GLib.Variant("as", cur).print_(False))
print("\n".join(lines))
PY
}

copy_ext() {
    run python3 - "$1" "$2" <<'PY'
import shutil
import sys

shutil.copytree(
    sys.argv[1],
    sys.argv[2],
    dirs_exist_ok=True,
    ignore=shutil.ignore_patterns(".*", "README.md", "gschemas.compiled"),
)
PY
}

install_focus_keys() {
    local src="$ROOT/extensions/$FOCUS_UUID" dest="$DATA/gnome-shell/extensions/$FOCUS_UUID"
    local cur merged new verb entry why
    say "Installing the Focus Keys extension (app shortcuts that bring an open window to the front)"
    snapshot_asset "extension-$FOCUS_UUID" "$dest"
    run rm -rf -- "$dest"
    run mkdir -p "$dest"
    copy_ext "$src" "$dest"
    sanitize_perms "$dest"
    local has_schemas=0
    if command -v glib-compile-schemas >/dev/null 2>&1; then
        if run glib-compile-schemas "$dest/schemas"; then
            has_schemas=1
        fi
    else
        warn "glib-compile-schemas is missing (Ubuntu: libglib2.0-bin); Focus Keys cannot load its settings"
    fi
    [ "$DRY" = 1 ] || mkdir -p "$FSTATE"

    add_enabled "$FOCUS_UUID" "$FSTATE"
    [ "$has_schemas" = 1 ] || [ "$DRY" = 1 ] || return 0

    # In a dry run the schema may not be installed yet: start from an empty list.
    if has_pkey "$FOCUS_SCHEMA" bindings; then
        cur=$(gs get "$FOCUS_SCHEMA" bindings)
    else
        cur="@as []"
    fi
    if [ "$DRY" = 0 ] && [ ! -f "$FSTATE/bindings.orig" ]; then
        printf '%s\n' "$cur" > "$FSTATE/bindings.orig"
    fi
    merged=$(focus_merge "$cur" "${FOCUS_DEFAULTS[@]}")
    new=$(head -1 <<<"$merged")
    while IFS=$'\t' read -r verb entry why; do
        case $verb in
            add)
                say "  shortcut ${entry%=*} -> ${entry##*=}"
                if [ "$DRY" = 0 ]; then printf '%s\n' "$entry" >> "$FSTATE/bindings-added"; fi ;;
            skip) warn "not adding the shortcut $entry: $why" ;;
        esac
    done < <(sed 1d <<<"$merged")
    if [ "$new" != "$cur" ]; then
        gs_run set "$FOCUS_SCHEMA" bindings "$new"
    fi
    say "  Focus Keys starts after you log out and back in; change its shortcuts in the Extensions app."
}

# ---- Bordeaux Aura: dock glow and light/dark following ----
ASTATE=$STATE/aura

# add_enabled UUID STATEDIR: append to enabled-extensions; STATEDIR/enabled-by-us marks it.
add_enabled() {
    local uuid=$1 st=$2 exts
    has_key org.gnome.shell enabled-extensions || return 0
    exts=$(gsettings get org.gnome.shell enabled-extensions)
    case $exts in
        *"'$uuid'"*) return 0 ;;
        "@as []"|"[]") exts="['$uuid']" ;;
        *) exts="${exts%]}, '$uuid']" ;;
    esac
    run gsettings set org.gnome.shell enabled-extensions "$exts"
    if [ "$DRY" = 0 ]; then mkdir -p "$st"; : > "$st/enabled-by-us"; fi
}

install_aura() {
    local src="$ROOT/extensions/$AURA_UUID" dest="$DATA/gnome-shell/extensions/$AURA_UUID"
    say "Installing the Bordeaux Aura extension: dock glow, and the desktop follows Dark Style ($LIGHT_THEME light, $DARK_THEME dark)"
    if [ "$DRY" = 0 ]; then
        mkdir -p "$ASTATE"
        # Remember whether a copy existed; the asset snapshot restores it exactly.
        if [ -e "$dest" ] && [ ! -e "$ASTATE/installed-by-us" ]; then : > "$ASTATE/preexisting"; fi
        : > "$ASTATE/installed-by-us"
    fi
    snapshot_asset "extension-$AURA_UUID" "$dest"
    run rm -rf -- "$dest"
    run mkdir -p "$dest"
    copy_ext "$src" "$dest"
    sanitize_perms "$dest"
    if command -v glib-compile-schemas >/dev/null 2>&1; then
        run glib-compile-schemas "$dest/schemas"
    else
        warn "glib-compile-schemas is missing (Ubuntu: libglib2.0-bin); Bordeaux Aura cannot load its settings"
    fi
    add_enabled "$AURA_UUID" "$ASTATE"
    if [ "$DRY" = 1 ]; then
        say "  would set $AURA_SCHEMA follow-color-scheme true, dark-variant '$DARK_THEME' (backed up first)"
    else
        preset_set "$AURA_SCHEMA" follow-color-scheme true
        preset_set "$AURA_SCHEMA" dark-variant "'$DARK_THEME'"
        if [ "$CEREMONIAL" = 1 ]; then
            preset_set "$AURA_SCHEMA" ceremonial-display true
        fi
    fi
}

prune_blur_pipeline() {
    python3 - "$1" "$2" <<'PY'
import os, sys
from gi.repository import Gio, GLib
schema_id = sys.argv[1].partition(":")[0]
dirs = [p for p in os.environ.get("GSETTINGS_SCHEMA_DIR", "").split(":") if p]
src = Gio.SettingsSchemaSource.get_default()
for p in reversed(dirs):
    src = Gio.SettingsSchemaSource.new_from_directory(p, src, False)
schema = src.lookup(schema_id, True)
vtype = schema.get_key("pipelines").get_value_type()
cur_v = GLib.Variant.parse(vtype, sys.argv[2], None, None)
entries = [ent for ent in (cur_v.get_child_value(i) for i in range(cur_v.n_children())) if ent.get_child_value(0).get_string() != "pipeline_bordeaux_slab"]
if not entries:
    print("@a{sa{sv}} {}")
else:
    print(GLib.Variant.new_array(cur_v.get_child_value(0).get_type(), entries).print_(True))
PY
}

migrate_legacy() {
    local blur=org.gnome.shell.extensions.blur-my-shell cur cleaned d
    if [ -d "$DATA/sounds/bordeaux-velvet" ]; then
        say "Migrating legacy sound theme ($DATA/sounds/bordeaux-velvet)"
        run rm -rf -- "${DATA:?}/sounds/bordeaux-velvet"
    fi
    if [ -d "$DATA/themes/Bordeaux-Slab" ]; then
        say "Removing legacy v0.1 theme ($DATA/themes/Bordeaux-Slab)"
        run rm -rf -- "${DATA:?}/themes/Bordeaux-Slab"
    fi
    if has_pkey "$blur" pipelines; then
        cur=$(gs get "$blur" pipelines)
        if grep -q 'pipeline_bordeaux_slab' <<<"$cur"; then
            d=$(schema_dir "$blur")
            if [ -n "$d" ]; then
                cleaned=$(GSETTINGS_SCHEMA_DIR="$d${GSETTINGS_SCHEMA_DIR:+:$GSETTINGS_SCHEMA_DIR}" prune_blur_pipeline "$blur" "$cur")
            else
                cleaned=$(prune_blur_pipeline "$blur" "$cur")
            fi
            if [ -n "$cleaned" ]; then
                gs_run set "$blur" pipelines "$cleaned"
            fi
        fi
    fi
}

say "Installing Bordeaux GNOME: $THEME"
backup
migrate_legacy

if [ "$THEMES" = 1 ]; then
    say "Copying the three themes to $DATA/themes"
    run mkdir -p "$DATA/themes"
    for dir in "$ROOT"/themes/*/; do
        name=$(basename "$dir")
        snapshot_asset "theme-$name" "$DATA/themes/$name"
        run rm -rf -- "${DATA:?}/themes/$name"
        run cp -a -- "$dir" "$DATA/themes/$name"
        sanitize_perms "$DATA/themes/$name"
    done
fi

# The User Themes extension searches ~/.themes BEFORE ~/.local/share/themes, so an
# older copy there silently wins and the shell keeps running the old stylesheet.
# Move such copies into the backup (uninstall.sh puts them back).
LEGACY=$STATE/backup/legacy-themes
for dir in "$ROOT"/themes/*/; do
    name=$(basename "$dir")
    old=$HOME/.themes/$name
    [ -e "$old/gnome-shell" ] || continue
    say "Moving the older $old out of the way (it would override the new theme); saved in $LEGACY"
    run mkdir -p "$LEGACY"
    if [ -e "$LEGACY/$name" ]; then
        run mv "$old" "$LEGACY/$name.$(date +%Y%m%d%H%M%S)"
    else
        run mv "$old" "$LEGACY/$name"
    fi
done

say "Applying $THEME colors to GTK 3 and GTK 4 apps"
for v in 3 4; do
    run mkdir -p "$CONF/gtk-$v.0"
    snapshot_asset "gtk-$v.css" "$CONF/gtk-$v.0/gtk.css"
    run rm -f -- "$CONF/gtk-$v.0/gtk.css"
    run install -m0644 "$ROOT/themes/$THEME/gtk-$v.0/gtk.css" "$CONF/gtk-$v.0/gtk.css"
done
set_key org.gnome.desktop.interface gtk-theme "$GTK_THEME"
set_key org.gnome.desktop.interface color-scheme "$SCHEME"

say "Setting the GNOME Shell theme"
had_user_theme=0
if has_key org.gnome.shell enabled-extensions; then
    case $(gsettings get org.gnome.shell enabled-extensions) in
        *"'$USER_THEME_EXT'"*) had_user_theme=1 ;;
    esac
fi
if command -v gnome-extensions >/dev/null 2>&1 && gnome-extensions info "$USER_THEME_EXT" >/dev/null 2>&1; then
    run gnome-extensions enable "$USER_THEME_EXT"
    if [ "$DRY" = 0 ] && [ "$had_user_theme" = 0 ]; then
        mkdir -p "$STATE/user-theme"
        : > "$STATE/user-theme/enabled-by-us"
    fi
else
    warn "the User Themes extension is not installed; install it (Ubuntu: sudo apt install gnome-shell-extensions), log out and in, then run this again"
fi
if has_pkey org.gnome.shell.extensions.user-theme name; then
    gs_run set org.gnome.shell.extensions.user-theme name "$THEME"
else
    warn "skipping org.gnome.shell.extensions.user-theme name (schema not installed)"
fi

if [ "$DYN_WALLPAPER" = 1 ]; then
    bg="$DATA/backgrounds/bordeaux-gnome"
    props_dir="$DATA/gnome-background-properties"
    if [ -f "$ROOT/wallpapers/dynamic/bordeaux-24h.xml.tmpl" ]; then
        snapshot_asset wallpapers "$bg"
        snapshot_asset bg-props-bordeaux "$props_dir/bordeaux-24h.xml"
        run mkdir -p "$bg" "$props_dir"
        for w in "$ROOT"/wallpapers/*.jpg "$ROOT"/wallpapers/dynamic/*.jpg; do
            [ -f "$w" ] || continue
            case $(basename "$w") in *-1080p.jpg) continue ;; esac
            run install -m0644 "$w" "$bg/$(basename "$w")"
        done
        if [ "$DRY" = 1 ]; then
            say "  would render $bg/bordeaux-24h.xml and $props_dir/bordeaux-24h.xml"
        else
            python3 - "$ROOT/wallpapers/dynamic/bordeaux-24h.xml.tmpl" "$bg/bordeaux-24h.xml" "$bg" <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
text = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
pathlib.Path(sys.argv[2]).write_text(text.replace("${BG_DIR}", escape(sys.argv[3])), encoding="utf-8")
PY
            python3 - "$ROOT/wallpapers/dynamic/bordeaux-24h-properties.xml.tmpl" "$props_dir/bordeaux-24h.xml" "$bg" <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
text = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
pathlib.Path(sys.argv[2]).write_text(text.replace("${BG_DIR}", escape(sys.argv[3])), encoding="utf-8")
PY
            chmod 0644 "$bg/bordeaux-24h.xml" "$props_dir/bordeaux-24h.xml"
        fi
        say "Wallpaper: 24-hour dynamic Atelier slideshow"
        set_key org.gnome.desktop.background picture-uri "file://$bg/bordeaux-24h.xml"
        set_key org.gnome.desktop.background picture-uri-dark "file://$bg/bordeaux-24h.xml"
        set_key org.gnome.desktop.screensaver picture-uri "file://$bg/bordeaux-24h.xml"
    else
        warn "dynamic wallpaper template missing; skipping"
    fi
elif [ "$WALLPAPER" = 1 ]; then
    bg="$DATA/backgrounds/bordeaux-gnome"
    if [ "$FOLLOW" = 1 ]; then
        # GNOME itself shows picture-uri in light style and picture-uri-dark in dark style.
        # All three are copied so the aura extension can follow a change of dark variant.
        light=$LIGHT_THEME dark=$DARK_THEME
    else
        light=$THEME dark=$THEME
    fi
    if [ -f "$ROOT/wallpapers/$light.jpg" ] && [ -f "$ROOT/wallpapers/$dark.jpg" ]; then
        snapshot_asset wallpapers "$bg"
        run mkdir -p "$bg"
        for w in "$ROOT"/wallpapers/*.jpg; do
            [ -f "$w" ] || continue
            bname=$(basename "$w")
            case $bname in *-1080p.jpg) continue ;; esac
            if [ "$FOLLOW" = 1 ] || [ "$bname" = "$THEME.jpg" ]; then
                run install -m0644 "$w" "$bg/$bname"
            fi
        done
        say "Wallpapers: $light (light style), $dark (dark style)"
        set_key org.gnome.desktop.background picture-uri "file://$bg/$light.jpg"
        set_key org.gnome.desktop.background picture-uri-dark "file://$bg/$dark.jpg"
        set_key org.gnome.desktop.screensaver picture-uri "file://$bg/$dark.jpg"
    else
        warn "no wallpaper in $ROOT/wallpapers; skipping"
    fi
fi

if [ "$ICONS" = 1 ] && [ -d "$ROOT/icons/Bordeaux-Folders" ]; then
    say "Installing Bordeaux folder & symbolic icon themes"
    run mkdir -p "$DATA/icons"
    for iname in Bordeaux-Folders Bordeaux-Folders-Light Bordeaux-Minimal Bordeaux-Folders-Classic Bordeaux-Folders-Classic-Light; do
        [ -d "$ROOT/icons/$iname" ] || continue
        snapshot_asset "icons-$iname" "$DATA/icons/$iname"
        run rm -rf -- "${DATA:?}/icons/$iname"
        run cp -a -- "$ROOT/icons/$iname" "$DATA/icons/$iname"
        sanitize_perms "$DATA/icons/$iname"
        if command -v gtk-update-icon-cache >/dev/null 2>&1; then
            run gtk-update-icon-cache -f -t "$DATA/icons/$iname" || true
        fi
    done
fi

if [ "$CURSOR" = 1 ] && [ -d "$ROOT/icons/Bordeaux-Cursor" ]; then
    say "Installing Bordeaux Atelier cursors"
    run mkdir -p "$DATA/icons"
    for cname in Bordeaux-Cursor Bordeaux-Cursor-Light Bordeaux-Cursor-Alabaster Bordeaux-Cursor-Vintage Bordeaux-Cursor-Vintage-Light; do
        [ -d "$ROOT/icons/$cname" ] || continue
        snapshot_asset "icons-$cname" "$DATA/icons/$cname"
        run rm -rf -- "${DATA:?}/icons/$cname"
        run cp -a -- "$ROOT/icons/$cname" "$DATA/icons/$cname"
        sanitize_perms "$DATA/icons/$cname"
    done
fi

if [ "$SOUNDS" = 1 ] && [ -d "$ROOT/sounds/bordeaux" ]; then
    say "Installing Bordeaux acoustic sound theme"
    snapshot_asset sound-bordeaux "$DATA/sounds/bordeaux"
    run rm -rf -- "${DATA:?}/sounds/bordeaux"
    run mkdir -p "$DATA/sounds"
    run cp -a -- "$ROOT/sounds/bordeaux" "$DATA/sounds/bordeaux"
    sanitize_perms "$DATA/sounds/bordeaux"
    preset_set org.gnome.desktop.sound theme-name "'bordeaux'"
    preset_set org.gnome.desktop.sound event-sounds true
fi

if [ "$APPS" = 1 ] && [ -d "$ROOT/apps" ]; then
    say "Installing cross-app Atelier themes"
    snapshot_asset app-ptyxis "$DATA/org.gnome.Ptyxis/palettes"
    snapshot_asset app-ghostty "$CONF/ghostty/themes"
    snapshot_asset app-kitty "$CONF/kitty/themes"
    snapshot_asset app-alacritty "$CONF/alacritty/themes"
    snapshot_asset app-gtksourceview "$DATA/gtksourceview-5/styles"
    snapshot_asset app-qt6ct "$CONF/qt6ct/colors"
    snapshot_asset app-kvantum "$CONF/Kvantum"
    snapshot_asset app-neovim "$CONF/nvim/colors"
    snapshot_asset app-tmux "$CONF/tmux/themes"
    snapshot_asset app-starship "$CONF/starship/themes"
    snapshot_asset app-bat "$CONF/bat/themes"
    snapshot_asset app-fzf "$CONF/fzf/themes"
    run mkdir -p "$DATA/org.gnome.Ptyxis/palettes" "$CONF/ghostty/themes" \
        "$CONF/kitty/themes" "$CONF/alacritty/themes" \
        "$DATA/gtksourceview-5/styles" "$CONF/qt6ct/colors" "$CONF/Kvantum" \
        "$CONF/nvim/colors" "$CONF/tmux/themes" "$CONF/starship/themes" \
        "$CONF/bat/themes" "$CONF/fzf/themes"
    run install -m0644 "$ROOT"/apps/ptyxis/*.palette "$DATA/org.gnome.Ptyxis/palettes/"
    run install -m0644 "$ROOT"/apps/ghostty/* "$CONF/ghostty/themes/"
    run install -m0644 "$ROOT"/apps/kitty/*.conf "$CONF/kitty/themes/"
    run install -m0644 "$ROOT"/apps/alacritty/*.toml "$CONF/alacritty/themes/"
    run install -m0644 "$ROOT"/apps/gtksourceview-5/*.xml "$DATA/gtksourceview-5/styles/"
    run install -m0644 "$ROOT"/apps/qt6ct/*.conf "$CONF/qt6ct/colors/"
    run cp -a -- "$ROOT"/apps/kvantum/* "$CONF/Kvantum/"
    sanitize_perms "$CONF/Kvantum"
    run install -m0644 "$ROOT"/apps/neovim/*.lua "$CONF/nvim/colors/"
    run install -m0644 "$ROOT"/apps/tmux/*.conf "$CONF/tmux/themes/"
    run install -m0644 "$ROOT"/apps/starship/*.toml "$CONF/starship/themes/"
    run install -m0644 "$ROOT"/apps/bat/*.tmTheme "$CONF/bat/themes/"
    run install -m0644 "$ROOT"/apps/fzf/*.sh "$CONF/fzf/themes/"
    if [ -d "$HOME/.vscode/extensions" ] || [ -d "$CONF/Code" ]; then
        snapshot_asset app-vscode "$HOME/.vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0"
        run mkdir -p "$HOME/.vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0"
        run cp -a -- "$ROOT/apps/vscode/." "$HOME/.vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0/"
        sanitize_perms "$HOME/.vscode/extensions/hamza-gouda.bordeaux-atelier-1.0.0"
    fi
    if [ -d "$ROOT/apps/chromium/$THEME" ]; then
        snapshot_asset app-chromium "$DATA/bordeaux-gnome/chromium/Bordeaux-Atelier"
        run rm -rf -- "$DATA/bordeaux-gnome/chromium/Bordeaux-Atelier"
        run mkdir -p "$DATA/bordeaux-gnome/chromium/Bordeaux-Atelier"
        run cp -a -- "$ROOT/apps/chromium/$THEME/." "$DATA/bordeaux-gnome/chromium/Bordeaux-Atelier/"
        sanitize_perms "$DATA/bordeaux-gnome/chromium/Bordeaux-Atelier"
    fi
    if [ -d "$ROOT/apps/firefox/$THEME" ]; then
        snapshot_asset app-firefox "$DATA/bordeaux-gnome/firefox"
        run mkdir -p "$DATA/bordeaux-gnome/firefox"
        run install -m0644 "$ROOT/apps/firefox/user.js" "$DATA/bordeaux-gnome/firefox/user.js"
        run install -m0644 "$ROOT/apps/firefox/$THEME/userChrome.css" "$DATA/bordeaux-gnome/firefox/userChrome.css"
        for ff_base in "$HOME/.mozilla/firefox" "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox" "$HOME/snap/firefox/common/.mozilla/firefox"; do
            [ -d "$ff_base" ] || continue
            for ff_prof in "$ff_base"/*/; do
                [ -f "$ff_prof/prefs.js" ] || continue
                ff_prof=${ff_prof%/}
                ff_key=$(printf '%s' "$ff_prof" | python3 -c "import hashlib, pathlib, re, sys; p = sys.stdin.read(); stem = re.sub(r'[^A-Za-z0-9._-]+', '-', pathlib.Path(p).name).strip('-') or 'profile'; h = hashlib.sha256(p.encode()).hexdigest()[:8]; print(f'{stem}-{h}')")
                snapshot_asset "firefox-chrome-$ff_key" "$ff_prof/chrome/userChrome.css"
                snapshot_asset "firefox-userjs-$ff_key" "$ff_prof/user.js"
                if [ "$DRY" = 0 ]; then
                    mkdir -p "$STATE"
                    if [ ! -f "$STATE/firefox-profiles" ] || ! grep -qxF "$ff_prof" "$STATE/firefox-profiles"; then
                        printf '%s\n' "$ff_prof" >> "$STATE/firefox-profiles"
                    fi
                fi
                run mkdir -p "$ff_prof/chrome"
                run install -m0644 "$ROOT/apps/firefox/$THEME/userChrome.css" "$ff_prof/chrome/userChrome.css"
                if [ "$DRY" = 1 ]; then
                    say "  would ensure toolkit.legacyUserProfileCustomizations.stylesheets in $ff_prof/user.js"
                else
                    if [ ! -f "$ff_prof/user.js" ] || ! grep -Fq 'toolkit.legacyUserProfileCustomizations.stylesheets' "$ff_prof/user.js"; then
                        cat "$ROOT/apps/firefox/user.js" >> "$ff_prof/user.js"
                        chmod 0644 "$ff_prof/user.js"
                    fi
                fi
            done
        done
    fi
fi

if [ "$FOLLOW" = 1 ]; then
    install_aura
elif [ -f "$ASTATE/installed-by-us" ]; then
    say "Switching to static mode: removing previously installed Bordeaux Aura extension"
    if [ -f "$ASTATE/enabled-by-us" ] && has_key org.gnome.shell enabled-extensions; then
        exts=$(python3 - "$(gsettings get org.gnome.shell enabled-extensions)" "$AURA_UUID" <<'PY'
import sys
from gi.repository import GLib
cur = GLib.Variant.parse(GLib.VariantType("as"), sys.argv[1]).unpack()
print(GLib.Variant("as", [e for e in cur if e != sys.argv[2]]).print_(False))
PY
)
        run gsettings set org.gnome.shell enabled-extensions "$exts"
        [ "$DRY" = 0 ] && rm -f -- "$ASTATE/enabled-by-us"
    fi
    if [ ! -f "$ASTATE/preexisting" ]; then
        run rm -rf -- "${DATA:?}/gnome-shell/extensions/$AURA_UUID"
    fi
    [ "$DRY" = 0 ] && rm -f -- "$ASTATE/installed-by-us"
fi

if [ "$PRESET" = 1 ] || [ "$ICONS" = 1 ] || [ "$CURSOR" = 1 ]; then
    say "Applying the desktop preset (backed up first)"
    apply_preset
fi
if [ "$PRESET" = 1 ]; then
    apply_terminal "$THEME"
    # Following: install all three profiles so Bordeaux Aura can switch cleanly.
    if [ "$FOLLOW" = 1 ]; then
        for t in Bordeaux Oxblood-Noir Merlot-Day; do
            if [ "$t" != "$THEME" ]; then apply_terminal "$t"; fi
        done
    fi
fi

flatpak_has_fs() {
    local show=$1 target=$2
    grep -Eq "(^|[;=])${target//./\\.}(:ro|:rw)?($|;)" <<<"$show"
}

if [ "$FLATPAK" = 1 ] || { [ "$FLATPAK" = auto ] && [ "$THEMES" = 1 ] && command -v flatpak >/dev/null 2>&1; }; then
    if command -v flatpak >/dev/null 2>&1; then
        fp_show=$(flatpak override --user --show 2>/dev/null || true)
        for fs in xdg-config/gtk-3.0:ro xdg-config/gtk-4.0:ro xdg-data/themes:ro xdg-data/icons:ro; do
            fs_base=${fs%:ro}
            if ! flatpak_has_fs "$fp_show" "$fs_base"; then
                run flatpak override --user --filesystem="$fs"
                if [ "$DRY" = 0 ]; then
                    mkdir -p "$STATE"
                    if ! grep -qxF "$fs_base" "$STATE/flatpak" 2>/dev/null; then
                        printf '%s\n' "$fs_base" >> "$STATE/flatpak"
                    fi
                fi
            fi
        done
        if ! grep -q '^GTK_THEME=' <<<"$fp_show" || { [ -f "$STATE/flatpak-env" ] && grep -qxF 'GTK_THEME' "$STATE/flatpak-env" 2>/dev/null; }; then
            run flatpak override --user --env="GTK_THEME=$GTK_THEME"
            if [ "$DRY" = 0 ]; then
                mkdir -p "$STATE"
                if ! grep -qxF "GTK_THEME" "$STATE/flatpak-env" 2>/dev/null; then
                    printf 'GTK_THEME\n' >> "$STATE/flatpak-env"
                fi
            fi
        fi
    elif [ "$FLATPAK" = 1 ]; then
        warn "flatpak is not installed; skipping --flatpak override"
    fi
fi

if [ "$SHORTCUTS" = 1 ]; then
    install_focus_keys
elif [ -d "$FSTATE" ]; then
    say "Removing previously installed Focus Keys shortcuts (--no-shortcuts)"
    if [ -f "$FSTATE/enabled-by-us" ] && has_key org.gnome.shell enabled-extensions; then
        exts=$(python3 - "$(gsettings get org.gnome.shell enabled-extensions)" "$FOCUS_UUID" <<'PY'
import sys
from gi.repository import GLib
cur = GLib.Variant.parse(GLib.VariantType("as"), sys.argv[1]).unpack()
print(GLib.Variant("as", [e for e in cur if e != sys.argv[2]]).print_(False))
PY
)
        run gsettings set org.gnome.shell enabled-extensions "$exts"
        [ "$DRY" = 0 ] && rm -f -- "$FSTATE/enabled-by-us"
    fi
    run rm -rf -- "${DATA:?}/gnome-shell/extensions/$FOCUS_UUID"
fi

if [ "$BUILD_STUDIO" = 1 ] && [ -f "$ROOT/studio/Cargo.toml" ]; then
    if command -v cargo >/dev/null 2>&1; then
        say "Building native Rust Bordeaux Atelier Studio & CLI"
        run cargo build --release --manifest-path "$ROOT/studio/Cargo.toml"
    else
        warn "cargo not found; skipping --build-studio"
    fi
fi

studio_ver=""
if [ -f "$ROOT/studio/Cargo.toml" ]; then
    studio_ver=$(sed -n 's/^version[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/studio/Cargo.toml" | head -n 1 || true)
fi
use_rust_ctl=0
if [ -x "$ROOT/studio/target/release/bordeaux-ctl" ]; then
    bin_ver=$("$ROOT/studio/target/release/bordeaux-ctl" --version 2>/dev/null | awk '{print $NF}' || true)
    if [ -n "$studio_ver" ] && [ -n "$bin_ver" ] && [ "$bin_ver" != "$studio_ver" ]; then
        warn "prebuilt target/release/bordeaux-ctl ($bin_ver) is older than repo ($studio_ver); using bin/bordeaux-ctl (pass --build-studio to rebuild)"
    else
        use_rust_ctl=1
    fi
fi

if [ "$use_rust_ctl" = 1 ]; then
    snapshot_asset bordeaux-ctl "$HOME/.local/bin/bordeaux-ctl"
    run mkdir -p "$HOME/.local/bin"
    run install -m0755 "$ROOT/studio/target/release/bordeaux-ctl" "$HOME/.local/bin/bordeaux-ctl"
elif [ -f "$ROOT/bin/bordeaux-ctl" ]; then
    snapshot_asset bordeaux-ctl "$HOME/.local/bin/bordeaux-ctl"
    run mkdir -p "$HOME/.local/bin"
    run install -m0755 "$ROOT/bin/bordeaux-ctl" "$HOME/.local/bin/bordeaux-ctl"
fi

use_rust_studio=0
if [ -x "$ROOT/studio/target/release/bordeaux-studio" ]; then
    if [ -n "$studio_ver" ] && [ -f "$ROOT/studio/Cargo.toml" ] && [ "$ROOT/studio/Cargo.toml" -nt "$ROOT/studio/target/release/bordeaux-studio" ] && [ "$BUILD_STUDIO" = 0 ]; then
        warn "prebuilt target/release/bordeaux-studio is older than studio/Cargo.toml; pass --build-studio to rebuild"
    else
        use_rust_studio=1
    fi
fi
if [ "$use_rust_studio" = 1 ]; then
    say "Installing Bordeaux Atelier Studio desktop application"
    snapshot_asset bordeaux-studio "$HOME/.local/bin/bordeaux-studio"
    run mkdir -p "$HOME/.local/bin"
    run install -m0755 "$ROOT/studio/target/release/bordeaux-studio" "$HOME/.local/bin/bordeaux-studio"
    if [ -f "$ROOT/studio/data/io.github.hamzagouda.BordeauxStudio.desktop" ]; then
        snapshot_asset studio-desktop "$DATA/applications/io.github.hamzagouda.BordeauxStudio.desktop"
        run mkdir -p "$DATA/applications"
        if [ "$DRY" = 1 ]; then
            say "  would install $DATA/applications/io.github.hamzagouda.BordeauxStudio.desktop (Exec=$HOME/.local/bin/bordeaux-studio)"
        else
            python3 - "$ROOT/studio/data/io.github.hamzagouda.BordeauxStudio.desktop" \
                "$DATA/applications/io.github.hamzagouda.BordeauxStudio.desktop" \
                "$HOME/.local/bin/bordeaux-studio" <<'PY'
import pathlib, sys
src, dst, exe = sys.argv[1], sys.argv[2], sys.argv[3]
quoted = f'"{exe}"' if any(c in exe for c in ' \t"$`\\') else exe
lines = []
for line in pathlib.Path(src).read_text(encoding="utf-8").splitlines():
    if line.startswith("Exec="):
        lines.append(f"Exec={quoted}")
    else:
        lines.append(line)
pathlib.Path(dst).write_text("\n".join(lines) + "\n", encoding="utf-8")
PY
            chmod 0644 "$DATA/applications/io.github.hamzagouda.BordeauxStudio.desktop"
        fi
        if command -v update-desktop-database >/dev/null 2>&1; then
            run update-desktop-database "$DATA/applications" || true
        fi
    fi
    if [ -f "$ROOT/studio/data/io.github.hamzagouda.BordeauxStudio.svg" ]; then
        snapshot_asset studio-icon "$DATA/icons/hicolor/scalable/apps/io.github.hamzagouda.BordeauxStudio.svg"
        run mkdir -p "$DATA/icons/hicolor/scalable/apps"
        run install -m0644 "$ROOT/studio/data/io.github.hamzagouda.BordeauxStudio.svg" \
            "$DATA/icons/hicolor/scalable/apps/io.github.hamzagouda.BordeauxStudio.svg"
        if command -v gtk-update-icon-cache >/dev/null 2>&1; then
            run gtk-update-icon-cache -f -t -i "$DATA/icons/hicolor" || true
        fi
    fi
fi

if [ "$DRY" = 0 ]; then
    mkdir -p "$STATE"
    printf '%s\n' "$VARIANT" > "$STATE/variant"
    printf '%s\n' "$ROOT" > "$STATE/repo"
fi

# Capture first: `fc-list | grep -q` under pipefail fails with SIGPIPE as soon as grep
# exits on its first match, which made an installed Geist look missing.
if command -v fc-list >/dev/null 2>&1; then
    families=$(fc-list : family 2>/dev/null || true)
    if ! grep -qE '^Geist(,|$)' <<<"$families" || ! grep -qE '^Geist Mono(,|$)' <<<"$families"; then
        warn "Geist / Geist Mono fonts are not installed; the theme falls back to your system fonts. Get them from https://vercel.com/font"
    fi
fi

say "Done. Restart open apps to see the GTK colors. Undo everything with ./uninstall.sh"
