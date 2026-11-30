#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Optional: install (or remove) the Bordeaux GRUB menu, Plymouth boot splash, and GDM theme.
# Needs root. Supports Ubuntu/Debian, Fedora, Arch, and openSUSE. Try --dry-run first.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
GRUB_DEFAULT_FILE=/etc/default/grub
GRUB_CFG=/etc/default/grub.d/90-bordeaux-gnome.cfg
PLY_DIR=/usr/share/plymouth/themes/bordeaux
PLY_FILE=$PLY_DIR/bordeaux.plymouth
PLY_LINK=/usr/share/plymouth/themes/default.plymouth
GDM_DIR=/usr/share/gnome-shell/theme/Bordeaux
GDM_FILE=$GDM_DIR/gdm-theme.gresource
GDM_LINK=/usr/share/gnome-shell/gdm-theme.gresource
BACKUP_DIR=/var/lib/bordeaux-gnome/boot-backup

if [ -d /boot/grub2 ] && command -v grub2-mkconfig >/dev/null 2>&1; then
    GRUB_DIR=/boot/grub2/themes/bordeaux
    GRUB_OUT=/boot/grub2/grub.cfg
else
    GRUB_DIR=/boot/grub/themes/bordeaux
    GRUB_OUT=/boot/grub/grub.cfg
fi

DRY=0
REMOVE=0
ONLY=all
WITH_GDM=0
VARIANT=Bordeaux

usage() {
    cat <<EOF
usage: sudo $(basename "$0") [--only grub|plymouth|gdm|all] [--with-gdm] [--remove] [--dry-run]
       [--variant bordeaux|oxblood-noir|merlot-day]
EOF
}

while [ $# -gt 0 ]; do
    case $1 in
        --only) ONLY=${2:?missing target (grub, plymouth, gdm, or all)}; shift 2 ;;
        --with-gdm) WITH_GDM=1; shift ;;
        -v|--variant) VARIANT=${2:?missing variant name}; shift 2 ;;
        --remove) REMOVE=1; shift ;;
        -n|--dry-run) DRY=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) usage >&2; exit 2 ;;
    esac
done
case $VARIANT in
    bordeaux|Bordeaux) VARIANT=Bordeaux ;;
    oxblood-noir|noir|Oxblood-Noir) VARIANT=Oxblood-Noir ;;
    merlot-day|merlot|Merlot-Day) VARIANT=Merlot-Day ;;
    *) echo "unknown variant: $VARIANT" >&2; usage >&2; exit 2 ;;
esac
case $ONLY in all|grub|plymouth|gdm) ;; *) usage >&2; exit 2 ;; esac

DO_GRUB=0 DO_PLY=0 DO_GDM=0
case $ONLY in
    grub) DO_GRUB=1 ;;
    plymouth) DO_PLY=1 ;;
    gdm) DO_GDM=1 ;;
    all)
        DO_GRUB=1 DO_PLY=1
        if [ "$WITH_GDM" = 1 ] || { [ "$REMOVE" = 1 ] && [ -f "$BACKUP_DIR/gdm-selection" ]; }; then
            DO_GDM=1
        fi
        ;;
esac

if [ "$DRY" = 0 ] && [ "$(id -u)" != 0 ]; then
    echo "run as root (sudo), or add --dry-run to preview" >&2
    exit 1
fi

plymouth_script_installed() {
    compgen -G "/usr/lib/*/plymouth/script.so" >/dev/null && return 0
    [ -e /usr/lib64/plymouth/script.so ] && return 0
    [ -e /usr/lib/plymouth/script.so ] && return 0
    return 1
}

if [ "$DRY" = 0 ]; then
    if [ "$DO_GRUB" = 1 ]; then
        if ! command -v update-grub >/dev/null 2>&1 && ! command -v grub2-mkconfig >/dev/null 2>&1 && ! command -v grub-mkconfig >/dev/null 2>&1; then
            echo "missing GRUB config generator (update-grub, grub2-mkconfig, or grub-mkconfig)" >&2
            exit 1
        fi
    fi
    if [ "$DO_PLY" = 1 ]; then
        if ! command -v update-initramfs >/dev/null 2>&1 && ! command -v dracut >/dev/null 2>&1 && ! command -v mkinitcpio >/dev/null 2>&1; then
            echo "missing initramfs tool (update-initramfs, dracut, or mkinitcpio)" >&2
            exit 1
        fi
        if [ "$REMOVE" = 0 ] && ! plymouth_script_installed; then
            echo "missing Plymouth script plugin (Ubuntu: sudo apt install plymouth-label)" >&2
            exit 1
        fi
    fi
    if [ "$DO_GDM" = 1 ]; then
        for cmd in update-alternatives gresource glib-compile-resources; do
            command -v "$cmd" >/dev/null 2>&1 || { echo "missing command: $cmd" >&2; exit 1; }
        done
    fi
fi

say() { printf '%s\n' "$*"; }
run() {
    if [ "$DRY" = 1 ]; then
        printf '  would run:'; printf ' %q' "$@"; printf '\n'
    else
        "$@"
    fi
}

# Root-owned first-install snapshots. Reinstalling keeps the original assets;
# removing without a snapshot never deletes a coincidentally named theme.
backup_asset() {
    local path=$2 slot=$BACKUP_DIR/$1
    [ ! -f "$slot/recorded" ] || return 0
    say "Saving original $path in $slot"
    [ "$DRY" = 0 ] || return 0
    install -d -m0700 "$BACKUP_DIR" "$slot"
    if [ -e "$path" ] || [ -L "$path" ]; then cp -a -- "$path" "$slot/original"; fi
    : > "$slot/recorded"
}

restore_asset() {
    local path=$2 slot=$BACKUP_DIR/$1
    if [ ! -f "$slot/recorded" ]; then
        say "No saved original for $path; leaving it unchanged"
        return 0
    fi
    run rm -rf -- "$path"
    if [ -e "$slot/original" ] || [ -L "$slot/original" ]; then
        run mkdir -p "$(dirname "$path")"
        run cp -a -- "$slot/original" "$path"
    fi
    run rm -rf -- "$slot"
}

grub_regen() {
    if command -v update-grub >/dev/null 2>&1; then
        run update-grub
    elif command -v grub2-mkconfig >/dev/null 2>&1; then
        run grub2-mkconfig -o "$GRUB_OUT"
    else
        run grub-mkconfig -o "$GRUB_OUT"
    fi
}

grub_install() {
    say "Installing the GRUB theme to $GRUB_DIR"
    backup_asset grub-theme "$GRUB_DIR"
    run rm -rf -- "$GRUB_DIR"
    run mkdir -p "$GRUB_DIR"
    run cp "$ROOT"/boot/grub/bordeaux/* "$GRUB_DIR/"
    if [ -f "$ROOT/wallpapers/grub/$VARIANT.png" ]; then
        run cp "$ROOT/wallpapers/grub/$VARIANT.png" "$GRUB_DIR/background.png"
    else
        say "  no GRUB image for $VARIANT; using the plain background color"
        run sed -i '/^desktop-image:/d' "$GRUB_DIR/theme.txt"
    fi
    if [ -d /etc/default/grub.d ] && ! command -v grub2-mkconfig >/dev/null 2>&1; then
        backup_asset grub-config "$GRUB_CFG"
        run mkdir -p "$(dirname "$GRUB_CFG")"
        if [ "$DRY" = 1 ]; then
            say "  would write $GRUB_CFG"
        else
            printf 'GRUB_THEME="%s/theme.txt"\n' "$GRUB_DIR" > "$GRUB_CFG"
        fi
    else
        backup_asset grub-default "$GRUB_DEFAULT_FILE"
        if [ "$DRY" = 1 ]; then
            say "  would set GRUB_THEME in $GRUB_DEFAULT_FILE"
        else
            python3 - "$GRUB_DEFAULT_FILE" "$GRUB_DIR/theme.txt" <<'PY'
import pathlib, re, sys
p = pathlib.Path(sys.argv[1])
text = p.read_text() if p.is_file() else ""
lines = []
saw_theme = False
for line in text.splitlines():
    if line.startswith("GRUB_THEME=") or line.startswith("#GRUB_THEME="):
        lines.append(f'GRUB_THEME="{sys.argv[2]}"')
        saw_theme = True
    elif re.match(r'^GRUB_TERMINAL_OUTPUT="?console"?$', line.strip()):
        lines.append(f"# {line}")
    else:
        lines.append(line)
if not saw_theme:
    lines.append(f'GRUB_THEME="{sys.argv[2]}"')
p.write_text("\n".join(lines) + "\n")
PY
        fi
    fi
    grub_regen
}

grub_remove() {
    say "Removing the GRUB theme"
    restore_asset grub-config "$GRUB_CFG"
    restore_asset grub-default "$GRUB_DEFAULT_FILE"
    restore_asset grub-theme "$GRUB_DIR"
    grub_regen
}

plymouth_rebuild() {
    if command -v update-initramfs >/dev/null 2>&1; then
        run update-initramfs -u
    elif command -v dracut >/dev/null 2>&1; then
        run dracut --regenerate-all --force
    else
        run mkinitcpio -P
    fi
}

plymouth_install() {
    say "Installing the Plymouth splash to $PLY_DIR"
    backup_asset plymouth-theme "$PLY_DIR"
    run rm -rf -- "$PLY_DIR"
    run mkdir -p "$PLY_DIR"
    run cp "$ROOT"/boot/plymouth/bordeaux/* "$PLY_DIR/"

    if command -v update-alternatives >/dev/null 2>&1 && LC_ALL=C update-alternatives --query default.plymouth >/dev/null 2>&1; then
        if [ ! -f "$BACKUP_DIR/plymouth-selection" ]; then
            if [ "$DRY" = 1 ]; then
                say "  would save original Plymouth selection and registration"
            else
                if LC_ALL=C update-alternatives --query default.plymouth > "$BACKUP_DIR/plymouth-selection.tmp"; then
                    mv "$BACKUP_DIR/plymouth-selection.tmp" "$BACKUP_DIR/plymouth-selection"
                else
                    rm -f "$BACKUP_DIR/plymouth-selection.tmp"
                    : > "$BACKUP_DIR/plymouth-selection"
                fi
            fi
        fi
        if ! grep -qxF "Alternative: $PLY_FILE" "$BACKUP_DIR/plymouth-selection" 2>/dev/null; then
            run update-alternatives --install "$PLY_LINK" default.plymouth "$PLY_FILE" 100
        fi
        run update-alternatives --set default.plymouth "$PLY_FILE"
    elif command -v plymouth-set-default-theme >/dev/null 2>&1; then
        if [ ! -f "$BACKUP_DIR/plymouth-theme-name" ] && [ "$DRY" = 0 ]; then
            install -d -m0700 "$BACKUP_DIR"
            plymouth-set-default-theme > "$BACKUP_DIR/plymouth-theme-name" || :
        fi
        run plymouth-set-default-theme bordeaux
    fi
    plymouth_rebuild
}

plymouth_remove() {
    say "Removing the Plymouth splash"
    local selection=$BACKUP_DIR/plymouth-selection original status
    if [ -f "$selection" ]; then
        if ! grep -qxF "Alternative: $PLY_FILE" "$selection"; then
            run update-alternatives --remove default.plymouth "$PLY_FILE"
        fi
        restore_asset plymouth-theme "$PLY_DIR"
        original=$(sed -n 's/^Value: //p' "$selection")
        status=$(sed -n 's/^Status: //p' "$selection")
        if [ "$status" = auto ]; then
            run update-alternatives --auto default.plymouth
        elif [ -n "$original" ] && [ -e "$original" ]; then
            run update-alternatives --set default.plymouth "$original"
        else
            say "Original Plymouth selection unavailable; inspect update-alternatives before rebooting"
        fi
        run rm -f "$selection"
        plymouth_rebuild
    elif [ -f "$BACKUP_DIR/plymouth-theme-name" ]; then
        restore_asset plymouth-theme "$PLY_DIR"
        original=$(cat "$BACKUP_DIR/plymouth-theme-name")
        if [ -n "$original" ]; then
            run plymouth-set-default-theme "$original"
        fi
        run rm -f "$BACKUP_DIR/plymouth-theme-name"
        plymouth_rebuild
    else
        say "No saved Plymouth selection; leaving the splash unchanged"
    fi
}

gdm_base_resource() {
    local cand
    for cand in /usr/share/gnome-shell/theme/Yaru/gnome-shell-theme.gresource /usr/share/gnome-shell/gnome-shell-theme.gresource; do
        if [ -f "$cand" ]; then
            printf '%s\n' "$cand"
            return 0
        fi
    done
    return 1
}

gdm_install() {
    local base work built entry rel
    base=$(gdm_base_resource) || { echo "error: cannot locate base gnome-shell-theme.gresource" >&2; exit 1; }
    say "Installing reversible GDM theme from $base ($VARIANT)"
    backup_asset gdm-theme "$GDM_DIR"
    if [ ! -f "$BACKUP_DIR/gdm-selection" ]; then
        if [ "$DRY" = 1 ]; then
            say "  would save original gdm-theme.gresource selection"
        else
            install -d -m0700 "$BACKUP_DIR"
            if LC_ALL=C update-alternatives --query gdm-theme.gresource > "$BACKUP_DIR/gdm-selection.tmp" 2>/dev/null; then
                mv "$BACKUP_DIR/gdm-selection.tmp" "$BACKUP_DIR/gdm-selection"
            else
                rm -f "$BACKUP_DIR/gdm-selection.tmp"
                : > "$BACKUP_DIR/gdm-selection"
            fi
        fi
    fi
    if [ "$DRY" = 1 ]; then
        say "  would compile $GDM_FILE and register via update-alternatives"
        return 0
    fi
    work=$(mktemp -d)
    trap 'rm -rf "$work"' RETURN
    for entry in $(gresource list "$base"); do
        rel=${entry#/org/gnome/shell/theme/}
        mkdir -p "$work/$(dirname "$rel")"
        gresource extract "$base" "$entry" > "$work/$rel"
    done
    if [ -f "$work/gdm.css" ]; then
        printf '\n/* Bordeaux Atelier GDM overrides */\n' >> "$work/gdm.css"
        cat "$ROOT/themes/$VARIANT/gnome-shell/gdm.css" >> "$work/gdm.css"
    else
        cp "$ROOT/themes/$VARIANT/gnome-shell/gdm.css" "$work/gdm.css"
    fi
    if [ -f "$ROOT/wallpapers/$VARIANT.jpg" ]; then
        cp "$ROOT/wallpapers/$VARIANT.jpg" "$work/bordeaux-wallpaper.jpg"
    elif [ -f "$ROOT/wallpapers/Bordeaux.jpg" ]; then
        cp "$ROOT/wallpapers/Bordeaux.jpg" "$work/bordeaux-wallpaper.jpg"
    fi
    python3 - "$work" <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
root = pathlib.Path(sys.argv[1])
files = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file() and p.name != "gnome-shell-theme.gresource.xml")
xml = ['<?xml version="1.0" encoding="UTF-8"?>', "<gresources>", '  <gresource prefix="/org/gnome/shell/theme">']
for rel in files:
    xml.append(f"    <file>{escape(rel)}</file>")
xml.extend(["  </gresource>", "</gresources>"])
(root / "gnome-shell-theme.gresource.xml").write_text("\n".join(xml) + "\n")
PY
    # Build and check before touching the live theme: a failed compile must not
    # leave the login screen pointing at a missing file.
    built=$work.gresource
    if ! glib-compile-resources --sourcedir="$work" --target="$built" "$work/gnome-shell-theme.gresource.xml" ||
       ! gresource list "$built" | grep -xF /org/gnome/shell/theme/gdm.css >/dev/null; then
        rm -f -- "$built"
        echo "error: could not build the GDM theme; the current login screen is unchanged" >&2
        exit 1
    fi
    run mkdir -p "$GDM_DIR"
    run install -m0644 "$built" "$GDM_FILE.new"
    run mv -f -- "$GDM_FILE.new" "$GDM_FILE"
    rm -f -- "$built"
    if ! grep -qxF "Alternative: $GDM_FILE" "$BACKUP_DIR/gdm-selection" 2>/dev/null; then
        run update-alternatives --install "$GDM_LINK" gdm-theme.gresource "$GDM_FILE" 50
    fi
    run update-alternatives --set gdm-theme.gresource "$GDM_FILE"
}

gdm_remove() {
    say "Removing the GDM theme"
    local selection=$BACKUP_DIR/gdm-selection original status
    [ -f "$selection" ] || { say "No saved GDM selection; leaving unchanged"; return 0; }
    if ! grep -qxF "Alternative: $GDM_FILE" "$selection"; then
        run update-alternatives --remove gdm-theme.gresource "$GDM_FILE"
    fi
    restore_asset gdm-theme "$GDM_DIR"
    original=$(sed -n 's/^Value: //p' "$selection")
    status=$(sed -n 's/^Status: //p' "$selection")
    if [ "$status" = auto ]; then
        run update-alternatives --auto gdm-theme.gresource
    elif [ -n "$original" ] && [ -e "$original" ]; then
        run update-alternatives --set gdm-theme.gresource "$original"
    fi
    run rm -f "$selection"
}

if [ "$REMOVE" = 1 ]; then
    [ "$DO_GRUB" = 1 ] && grub_remove
    [ "$DO_PLY" = 1 ] && plymouth_remove
    [ "$DO_GDM" = 1 ] && gdm_remove
else
    [ "$DO_GRUB" = 1 ] && grub_install
    [ "$DO_PLY" = 1 ] && plymouth_install
    [ "$DO_GDM" = 1 ] && gdm_install
fi
say "Done. The changes show on the next boot."
