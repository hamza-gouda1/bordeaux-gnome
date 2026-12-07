#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Optional: install (or remove) the Bordeaux GRUB menu, Plymouth boot splash, and GDM theme.
# Needs root. Supports Ubuntu/Debian, Fedora, Arch, and openSUSE. Try --dry-run first.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
BOOT_ROOT=${BORDEAUX_BOOT_ROOT:-}
if [ -n "$BOOT_ROOT" ]; then
    BOOT_ROOT=${BOOT_ROOT%/}
fi
GRUB_DEFAULT_FILE=$BOOT_ROOT/etc/default/grub
GRUB_CFG=$BOOT_ROOT/etc/default/grub.d/90-bordeaux-gnome.cfg
PLY_DIR=$BOOT_ROOT/usr/share/plymouth/themes/bordeaux
PLY_FILE=$PLY_DIR/bordeaux.plymouth
PLY_LINK=$BOOT_ROOT/usr/share/plymouth/themes/default.plymouth
GDM_DIR=$BOOT_ROOT/usr/share/gnome-shell/theme/Bordeaux
GDM_FILE=$GDM_DIR/gdm-theme.gresource
GDM_LINK=$BOOT_ROOT/usr/share/gnome-shell/gdm-theme.gresource
BACKUP_DIR=$BOOT_ROOT/var/lib/bordeaux-gnome/boot-backup
_BOOT_TMPDIRS=()
cleanup() {
    [ "${#_BOOT_TMPDIRS[@]}" -eq 0 ] || rm -rf -- "${_BOOT_TMPDIRS[@]}"
}
trap cleanup EXIT

if [ -d "$BOOT_ROOT/boot/grub2" ] && command -v grub2-mkconfig >/dev/null 2>&1; then
    GRUB_DIR=$BOOT_ROOT/boot/grub2/themes/bordeaux
    GRUB_OUT=$BOOT_ROOT/boot/grub2/grub.cfg
else
    GRUB_DIR=$BOOT_ROOT/boot/grub/themes/bordeaux
    GRUB_OUT=$BOOT_ROOT/boot/grub/grub.cfg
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
VARIANT_NORM=$(printf '%s' "$VARIANT" | tr '[:upper:]_' '[:lower:]-')
case $VARIANT_NORM in
    bordeaux) VARIANT=Bordeaux ;;
    oxblood-noir|noir) VARIANT=Oxblood-Noir ;;
    merlot-day|merlot) VARIANT=Merlot-Day ;;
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
        if [ "$WITH_GDM" = 1 ] || { [ "$REMOVE" = 1 ] && { [ -f "$BACKUP_DIR/gdm-selection" ] || [ -f "$BACKUP_DIR/gdm-direct/recorded" ]; }; }; then
            DO_GDM=1
        fi
        ;;
esac

if [ "$DRY" = 0 ] && [ -z "$BOOT_ROOT" ] && [ "$(id -u)" != 0 ]; then
    echo "run as root (sudo), or add --dry-run to preview" >&2
    exit 1
fi
if [ "$DRY" = 0 ] && [ -z "$BOOT_ROOT" ] && [ "$(id -u)" = 0 ]; then
    export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    unset PYTHONPATH PYTHONHOME PYTHONSTARTUP
fi
if [ "$DRY" = 1 ] && [ "$REMOVE" = 1 ] && [ -d "$BACKUP_DIR" ] && [ ! -r "$BACKUP_DIR" ]; then
    printf 'note: %s is root-only (0700); run with sudo to inspect exact saved targets\n' "$BACKUP_DIR" >&2
fi

plymouth_script_installed() {
    compgen -G "${BOOT_ROOT:-}/usr/lib/*/plymouth/script.so" >/dev/null && return 0
    [ -e "${BOOT_ROOT:-}/usr/lib64/plymouth/script.so" ] && return 0
    [ -e "${BOOT_ROOT:-}/usr/lib/plymouth/script.so" ] && return 0
    return 1
}

if [ "$DRY" = 0 ]; then
    if [ "$DO_GRUB" = 1 ]; then
        command -v python3 >/dev/null 2>&1 || { echo "missing command: python3" >&2; exit 1; }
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
        for cmd in gresource glib-compile-resources python3; do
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
    local path=$2 slot=$BACKUP_DIR/$1 keep=${3:-0}
    if [ ! -f "$slot/recorded" ]; then
        say "No saved original for $path; leaving it unchanged"
        return 0
    fi
    run rm -rf -- "$path"
    if [ -e "$slot/original" ] || [ -L "$slot/original" ]; then
        run mkdir -p "$(dirname "$path")"
        run cp -a -- "$slot/original" "$path"
    fi
    [ "$keep" = 1 ] || run rm -rf -- "$slot"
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
    local rollback_stage=""
    if [ "$DRY" = 0 ]; then
        rollback_stage=$(mktemp -d)
        _BOOT_TMPDIRS+=("$rollback_stage")
        [ -e "$GRUB_DIR" ] && cp -a -- "$GRUB_DIR" "$rollback_stage/grub-dir" || true
        [ -e "$GRUB_CFG" ] && cp -a -- "$GRUB_CFG" "$rollback_stage/grub-cfg" || true
        [ -e "$GRUB_DEFAULT_FILE" ] && cp -a -- "$GRUB_DEFAULT_FILE" "$rollback_stage/grub-default" || true
    fi
    grub_rollback() {
        [ -n "$rollback_stage" ] || return 0
        echo "error: GRUB install failed; rolling back changes" >&2
        rm -rf -- "$GRUB_DIR"
        [ -e "$rollback_stage/grub-dir" ] && cp -a -- "$rollback_stage/grub-dir" "$GRUB_DIR" || true
        rm -f -- "$GRUB_CFG"
        [ -e "$rollback_stage/grub-cfg" ] && cp -a -- "$rollback_stage/grub-cfg" "$GRUB_CFG" || true
        if [ -e "$rollback_stage/grub-default" ]; then
            cp -a -- "$rollback_stage/grub-default" "$GRUB_DEFAULT_FILE"
        fi
    }
    say "Installing the GRUB theme to $GRUB_DIR"
    backup_asset grub-theme "$GRUB_DIR"
    run rm -rf -- "$GRUB_DIR"
    run install -d -m0755 "$GRUB_DIR"
    run install -m0644 "$ROOT"/boot/grub/bordeaux/* "$GRUB_DIR/"
    if [ -f "$ROOT/wallpapers/grub/$VARIANT.png" ]; then
        run install -m0644 "$ROOT/wallpapers/grub/$VARIANT.png" "$GRUB_DIR/background.png"
    else
        say "  no GRUB image for $VARIANT; using the plain background color"
        run sed -i '/^desktop-image:/d' "$GRUB_DIR/theme.txt"
    fi
    if [ -d "${BOOT_ROOT:-}/etc/default/grub.d" ] && ! command -v grub2-mkconfig >/dev/null 2>&1; then
        backup_asset grub-config "$GRUB_CFG"
        run install -d -m0755 "$(dirname "$GRUB_CFG")"
        if [ "$DRY" = 1 ]; then
            say "  would write $GRUB_CFG"
        else
            local cfg_tmp
            cfg_tmp=$(mktemp "$(dirname "$GRUB_CFG")/.90-bordeaux-gnome.XXXXXX")
            _BOOT_TMPDIRS+=("$cfg_tmp")
            printf 'GRUB_THEME="%s/theme.txt"\n' "$GRUB_DIR" > "$cfg_tmp"
            chmod 0644 "$cfg_tmp"
            mv -f -- "$cfg_tmp" "$GRUB_CFG"
        fi
        if [ -f "$GRUB_DEFAULT_FILE" ] && grep -Eq "^[[:space:]]*GRUB_TERMINAL_OUTPUT=['\"]?console['\"]?[[:space:]]*$" "$GRUB_DEFAULT_FILE"; then
            backup_asset grub-default "$GRUB_DEFAULT_FILE"
            if [ "$DRY" = 1 ]; then
                say "  would comment out GRUB_TERMINAL_OUTPUT=console in $GRUB_DEFAULT_FILE"
            else
                python3 -I - "$GRUB_DEFAULT_FILE" <<'PY'
import os, pathlib, re, tempfile, sys
p = pathlib.Path(sys.argv[1])
mode = p.stat().st_mode & 0o777
lines = [
    f"# {line}" if re.match(r'^GRUB_TERMINAL_OUTPUT=[\'"]?console[\'"]?$', line.strip()) else line
    for line in p.read_text().splitlines()
]
fd, tmp = tempfile.mkstemp(dir=str(p.parent), prefix=".grub.")
try:
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.chmod(tmp, mode)
    os.replace(tmp, p)
except Exception:
    os.unlink(tmp)
    raise
PY
            fi
        fi
    else
        backup_asset grub-default "$GRUB_DEFAULT_FILE"
        if [ "$DRY" = 1 ]; then
            say "  would set GRUB_THEME in $GRUB_DEFAULT_FILE"
        else
            python3 -I - "$GRUB_DEFAULT_FILE" "$GRUB_DIR/theme.txt" <<'PY'
import os, pathlib, re, tempfile, sys
p = pathlib.Path(sys.argv[1])
text = p.read_text() if p.is_file() else ""
mode = (p.stat().st_mode & 0o777) if p.exists() else 0o644
lines = []
saw_theme = False
for line in text.splitlines():
    if line.startswith("GRUB_THEME=") or line.startswith("#GRUB_THEME="):
        lines.append(f'GRUB_THEME="{sys.argv[2]}"')
        saw_theme = True
    elif re.match(r'^GRUB_TERMINAL_OUTPUT=[\'"]?console[\'"]?$', line.strip()):
        lines.append(f"# {line}")
    else:
        lines.append(line)
if not saw_theme:
    lines.append(f'GRUB_THEME="{sys.argv[2]}"')
fd, tmp = tempfile.mkstemp(dir=str(p.parent), prefix=".grub.")
try:
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.chmod(tmp, mode)
    os.replace(tmp, p)
except Exception:
    os.unlink(tmp)
    raise
PY
        fi
    fi
    if ! grub_regen; then
        grub_rollback
        return 1
    fi
}

grub_remove() {
    say "Removing the GRUB theme"
    restore_asset grub-config "$GRUB_CFG" 1
    restore_asset grub-default "$GRUB_DEFAULT_FILE" 1
    restore_asset grub-theme "$GRUB_DIR" 1
    grub_regen
    run rm -rf -- "$BACKUP_DIR/grub-config" "$BACKUP_DIR/grub-default" "$BACKUP_DIR/grub-theme"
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
    local rollback_stage="" ply_mode="" original="" status=""
    if [ "$DRY" = 0 ]; then
        rollback_stage=$(mktemp -d)
        _BOOT_TMPDIRS+=("$rollback_stage")
        [ -e "$PLY_DIR" ] && cp -a -- "$PLY_DIR" "$rollback_stage/ply-dir" || true
    fi
    say "Installing the Plymouth splash to $PLY_DIR"
    backup_asset plymouth-theme "$PLY_DIR"
    run rm -rf -- "$PLY_DIR"
    run install -d -m0755 "$PLY_DIR"
    run install -m0644 "$ROOT"/boot/plymouth/bordeaux/* "$PLY_DIR/"

    if command -v update-alternatives >/dev/null 2>&1 && LC_ALL=C update-alternatives --query default.plymouth >/dev/null 2>&1; then
        ply_mode=ua
        if [ ! -f "$BACKUP_DIR/plymouth-selection" ]; then
            if [ "$DRY" = 1 ]; then
                say "  would save original Plymouth selection and registration"
            else
                if LC_ALL=C update-alternatives --query default.plymouth > "$BACKUP_DIR/plymouth-selection.tmp"; then
                    mv -f -- "$BACKUP_DIR/plymouth-selection.tmp" "$BACKUP_DIR/plymouth-selection"
                else
                    rm -f -- "$BACKUP_DIR/plymouth-selection.tmp"
                    : > "$BACKUP_DIR/plymouth-selection"
                fi
            fi
        fi
        if ! grep -qxF "Alternative: $PLY_FILE" "$BACKUP_DIR/plymouth-selection" 2>/dev/null; then
            run update-alternatives --install "$PLY_LINK" default.plymouth "$PLY_FILE" 100
        fi
        run update-alternatives --set default.plymouth "$PLY_FILE"
    elif command -v plymouth-set-default-theme >/dev/null 2>&1; then
        ply_mode=settheme
        if [ ! -f "$BACKUP_DIR/plymouth-theme-name" ] && [ "$DRY" = 0 ]; then
            install -d -m0700 "$BACKUP_DIR"
            plymouth-set-default-theme > "$BACKUP_DIR/plymouth-theme-name.tmp" || :
            mv -f -- "$BACKUP_DIR/plymouth-theme-name.tmp" "$BACKUP_DIR/plymouth-theme-name"
        fi
        run plymouth-set-default-theme bordeaux
    fi
    if ! plymouth_rebuild; then
        echo "error: initramfs rebuild failed; rolling back Plymouth theme" >&2
        if [ "$ply_mode" = ua ] && [ -f "$BACKUP_DIR/plymouth-selection" ]; then
            if ! grep -qxF "Alternative: $PLY_FILE" "$BACKUP_DIR/plymouth-selection"; then
                update-alternatives --remove default.plymouth "$PLY_FILE" || true
            fi
            original=$(sed -n 's/^Value: //p' "$BACKUP_DIR/plymouth-selection")
            status=$(sed -n 's/^Status: //p' "$BACKUP_DIR/plymouth-selection")
            if [ "$status" = auto ]; then
                update-alternatives --auto default.plymouth || true
            elif [ -n "$original" ] && [ -e "$original" ]; then
                update-alternatives --set default.plymouth "$original" || true
            fi
        elif [ "$ply_mode" = settheme ] && [ -f "$BACKUP_DIR/plymouth-theme-name" ]; then
            original=$(tr -d '\r\n' < "$BACKUP_DIR/plymouth-theme-name")
            if [ -n "$original" ]; then
                plymouth-set-default-theme "$original" || true
            fi
        fi
        if [ -n "$rollback_stage" ]; then
            rm -rf -- "$PLY_DIR"
            [ -e "$rollback_stage/ply-dir" ] && cp -a -- "$rollback_stage/ply-dir" "$PLY_DIR" || true
        fi
        return 1
    fi
}

plymouth_remove() {
    say "Removing the Plymouth splash"
    local selection=$BACKUP_DIR/plymouth-selection original status
    if [ -f "$selection" ]; then
        if ! grep -qxF "Alternative: $PLY_FILE" "$selection"; then
            run update-alternatives --remove default.plymouth "$PLY_FILE"
        fi
        restore_asset plymouth-theme "$PLY_DIR" 1
        original=$(sed -n 's/^Value: //p' "$selection")
        status=$(sed -n 's/^Status: //p' "$selection")
        if [ "$status" = auto ]; then
            run update-alternatives --auto default.plymouth
        elif [ -n "$original" ] && [ -e "$original" ]; then
            run update-alternatives --set default.plymouth "$original"
        else
            say "Original Plymouth selection unavailable; inspect update-alternatives before rebooting"
        fi
        plymouth_rebuild
        run rm -f -- "$selection"
        run rm -rf -- "$BACKUP_DIR/plymouth-theme"
    elif [ -f "$BACKUP_DIR/plymouth-theme-name" ]; then
        restore_asset plymouth-theme "$PLY_DIR" 1
        original=$(tr -d '\r\n' < "$BACKUP_DIR/plymouth-theme-name")
        if [ -n "$original" ]; then
            run plymouth-set-default-theme "$original" || true
        fi
        plymouth_rebuild
        run rm -f -- "$BACKUP_DIR/plymouth-theme-name"
        run rm -rf -- "$BACKUP_DIR/plymouth-theme"
    else
        say "No saved Plymouth selection; leaving the splash unchanged"
    fi
}

gdm_base_resource() {
    local cand
    for cand in \
        "${BOOT_ROOT:-}/usr/share/gnome-shell/theme/Yaru/gnome-shell-theme.gresource" \
        "${BOOT_ROOT:-}/usr/share/gnome-shell/gnome-shell-theme.gresource" \
        "${BOOT_ROOT:-}/usr/share/gnome-shell/theme/gnome-shell-theme.gresource"; do
        if [ -f "$cand" ]; then
            printf '%s\n' "$cand"
            return 0
        fi
    done
    return 1
}

gdm_install() {
    local base extract_src work built entry rel has_ua=0 registered_here=0
    base=$(gdm_base_resource) || { echo "error: cannot locate base gnome-shell-theme.gresource" >&2; exit 1; }
    if command -v update-alternatives >/dev/null 2>&1 && LC_ALL=C update-alternatives --query gdm-theme.gresource >/dev/null 2>&1; then
        has_ua=1
    fi
    say "Installing reversible GDM theme from $base ($VARIANT)"
    if [ "$has_ua" = 1 ]; then
        backup_asset gdm-theme "$GDM_DIR"
        if [ ! -f "$BACKUP_DIR/gdm-selection" ]; then
            if [ "$DRY" = 1 ]; then
                say "  would save original gdm-theme.gresource selection"
            else
                install -d -m0700 "$BACKUP_DIR"
                if LC_ALL=C update-alternatives --query gdm-theme.gresource > "$BACKUP_DIR/gdm-selection.tmp" 2>/dev/null; then
                    mv -f -- "$BACKUP_DIR/gdm-selection.tmp" "$BACKUP_DIR/gdm-selection"
                else
                    rm -f -- "$BACKUP_DIR/gdm-selection.tmp"
                    : > "$BACKUP_DIR/gdm-selection"
                fi
            fi
        fi
    else
        backup_asset gdm-direct "$base"
    fi
    if [ "$DRY" = 1 ]; then
        if [ "$has_ua" = 1 ]; then
            say "  would compile $GDM_FILE and register via update-alternatives"
        else
            say "  would compile and replace $base (backed up to $BACKUP_DIR/gdm-direct)"
        fi
        return 0
    fi
    extract_src=$base
    if [ "$has_ua" = 0 ] && [ -f "$BACKUP_DIR/gdm-direct/original" ]; then
        extract_src=$BACKUP_DIR/gdm-direct/original
    fi
    work=$(mktemp -d)
    if declare -p _BOOT_TMPDIRS >/dev/null 2>&1; then
        _BOOT_TMPDIRS+=("$work")
    fi
    while IFS= read -r entry; do
        [ -n "$entry" ] || continue
        rel=${entry#/org/gnome/shell/theme/}
        mkdir -p "$work/$(dirname "$rel")"
        gresource extract "$extract_src" "$entry" > "$work/$rel"
    done < <(gresource list "$extract_src")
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
    python3 -I - "$work" <<'PY'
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
    # Build and check inside $work before touching the live theme: a failed compile
    # must not leave the login screen pointing at a missing file.
    built=$work/gdm-theme.gresource
    if ! glib-compile-resources --sourcedir="$work" --target="$built" "$work/gnome-shell-theme.gresource.xml" ||
       ! gresource list "$built" | grep -xF /org/gnome/shell/theme/gdm.css >/dev/null; then
        rm -rf -- "$work"
        echo "error: could not build the GDM theme; the current login screen is unchanged" >&2
        return 1
    fi
    if [ "$has_ua" = 1 ]; then
        run install -d -m0755 "$GDM_DIR"
        if ! run install -m0644 "$built" "$GDM_FILE.new" || ! run mv -f -- "$GDM_FILE.new" "$GDM_FILE"; then
            rm -f -- "$GDM_FILE.new"
            rm -rf -- "$work"
            return 1
        fi
        rm -rf -- "$work"
        if ! grep -qxF "Alternative: $GDM_FILE" "$BACKUP_DIR/gdm-selection" 2>/dev/null; then
            if ! run update-alternatives --install "$GDM_LINK" gdm-theme.gresource "$GDM_FILE" 50; then
                restore_asset gdm-theme "$GDM_DIR"
                return 1
            fi
            registered_here=1
        fi
        if ! run update-alternatives --set gdm-theme.gresource "$GDM_FILE"; then
            if [ "$registered_here" = 1 ]; then
                run update-alternatives --remove gdm-theme.gresource "$GDM_FILE" || true
            fi
            restore_asset gdm-theme "$GDM_DIR"
            return 1
        fi
    else
        if ! run install -m0644 "$built" "$base.new" || ! run mv -f -- "$base.new" "$base"; then
            rm -f -- "$base.new"
            rm -rf -- "$work"
            restore_asset gdm-direct "$base"
            return 1
        fi
        rm -rf -- "$work"
        if [ -d "$BACKUP_DIR/gdm-direct" ]; then
            python3 -I - "$base" "$BACKUP_DIR/gdm-direct/installed.sha256" <<'PY'
import hashlib, pathlib, sys
digest = hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest()
pathlib.Path(sys.argv[2]).write_text(digest + "\n", encoding="utf-8")
PY
        fi
    fi
}

gdm_remove() {
    say "Removing the GDM theme"
    local selection=$BACKUP_DIR/gdm-selection original status base
    if [ -f "$BACKUP_DIR/gdm-direct/recorded" ]; then
        base=$(gdm_base_resource) || base=${BOOT_ROOT:-}/usr/share/gnome-shell/gnome-shell-theme.gresource
        if [ -f "$BACKUP_DIR/gdm-direct/installed.sha256" ] && [ -f "$base" ]; then
            if ! python3 -I - "$base" "$BACKUP_DIR/gdm-direct/installed.sha256" <<'PY'
import hashlib, pathlib, sys
cur = hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest()
saved = pathlib.Path(sys.argv[2]).read_text(encoding="utf-8").strip()
sys.exit(1 if saved and cur != saved else 0)
PY
            then
                say "Note: $base changed since install (likely a gnome-shell package upgrade); keeping the newer system file"
                run rm -rf -- "$BACKUP_DIR/gdm-direct"
                return 0
            fi
        fi
        restore_asset gdm-direct "$base"
        return 0
    fi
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
    run rm -f -- "$selection"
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
