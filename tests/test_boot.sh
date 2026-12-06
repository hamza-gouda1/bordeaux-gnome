#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Exercise only the boot installer's filesystem snapshot functions in a temp tree.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
python3 - "$ROOT/install-boot.sh" <<'PYTHON'
from pathlib import Path
import subprocess
import sys
import tempfile
source = Path(sys.argv[1]).read_text()
functions = source[source.index("backup_asset()"):source.index("\ngrub_install()")]
with tempfile.TemporaryDirectory() as td:
    base = Path(td)
    destination = base / "theme"
    destination.mkdir()
    (destination / "original").write_text("original")
    script = ("set -euo pipefail\nDRY=0\nBACKUP_DIR=" + str(base / "backup")
              + '\nsay(){ :; }\nrun(){ "$@"; }\n' + functions)
    script += '\nbackup_asset theme "$1"\nrm -rf -- "$1"\nmkdir -p "$1"\n'
    script += 'printf changed > "$1/new"\nbackup_asset theme "$1"\n'
    script += 'restore_asset theme "$1"\nrestore_asset absent "$1"\n'
    subprocess.run(["bash", "-c", script, "test", str(destination)], check=True)
    assert (destination / "original").read_text() == "original"
    assert not (destination / "new").exists()
print("boot snapshot tests passed (no privileged commands)")
PYTHON

# gdm_install with temp paths, a tiny base resource and no update-alternatives.
if command -v glib-compile-resources >/dev/null && command -v gresource >/dev/null; then
    T=$(mktemp -d)
    trap 'rm -rf "$T"' EXIT
    mkdir -p "$T/src" "$T/bin" "$T/gdm"
    echo 'stage { color: red; }' > "$T/src/gdm.css"
    echo '<gresources><gresource prefix="/org/gnome/shell/theme"><file>gdm.css</file></gresource></gresources>' > "$T/src/base.xml"
    glib-compile-resources --sourcedir="$T/src" --target="$T/base.gresource" "$T/src/base.xml"
    printf '#!/bin/sh\nexit 0\n' > "$T/bin/update-alternatives"
    chmod +x "$T/bin/update-alternatives"
    run_gdm() {
        PATH="$1:$T/bin:$PATH" bash -c 'set -euo pipefail
            ROOT=$1 T=$2 DRY=0 VARIANT=Bordeaux
            BACKUP_DIR=$T/backup GDM_DIR=$T/gdm GDM_FILE=$T/gdm/gdm-theme.gresource GDM_LINK=$T/link
            say() { :; }
            run() { "$@"; }
            gdm_base_resource() { printf "%s\n" "$T/base.gresource"; }
            eval "$(sed -n "/^backup_asset() {$/,/^}/p; /^gdm_install() {$/,/^}/p" "$ROOT/install-boot.sh")"
            gdm_install' _ "$ROOT" "$T"
    }
    echo "working theme" > "$T/gdm/gdm-theme.gresource"
    mkdir -p "$T/broken"
    printf '#!/bin/sh\nexit 1\n' > "$T/broken/glib-compile-resources"
    chmod +x "$T/broken/glib-compile-resources"
    if run_gdm "$T/broken" 2>/dev/null; then echo "FAIL: a failed GDM build was not reported" >&2; exit 1; fi
    [ "$(cat "$T/gdm/gdm-theme.gresource")" = "working theme" ] || { echo "FAIL: a failed GDM build replaced the live theme" >&2; exit 1; }
    run_gdm "$T/bin"
    gresource extract "$T/gdm/gdm-theme.gresource" /org/gnome/shell/theme/gdm.css > "$T/out.css"
    grep "Bordeaux Atelier GDM overrides" "$T/out.css" >/dev/null || { echo "FAIL: GDM overrides missing" >&2; exit 1; }
    [ ! -e "$T/gdm/gdm-theme.gresource.new" ] || { echo "FAIL: staging file left behind" >&2; exit 1; }
    echo "GDM build and failure tests passed (no privileged commands)"
fi

"$ROOT/install-boot.sh" --dry-run --only gdm >/dev/null
"$ROOT/install-boot.sh" --dry-run --with-gdm >/dev/null
"$ROOT/install-boot.sh" --dry-run --only gdm --remove >/dev/null
echo "GDM & cross-distro dry-run checks passed"

# GRUB rollback test on grub_regen failure + non-update-alternatives GDM fallback.
T2=$(mktemp -d)
trap 'rm -rf "${T:-}" "${T2:-}"' EXIT
mkdir -p "$T2/grub" "$T2/etc/default" "$T2/bin"
echo "old theme" > "$T2/grub/old"
printf 'GRUB_DEFAULT=0\nGRUB_TERMINAL_OUTPUT="console"\n' > "$T2/etc/default/grub"
bash -c 'set -euo pipefail
    ROOT=$1 T2=$2 DRY=0 VARIANT=Bordeaux
    BACKUP_DIR=$T2/backup GRUB_DIR=$T2/grub GRUB_CFG=$T2/etc/default/grub.d/90.cfg GRUB_DEFAULT_FILE=$T2/etc/default/grub
    _BOOT_TMPDIRS=()
    say() { :; }
    run() { "$@"; }
    grub_regen() { return 1; }
    eval "$(sed -n "/^backup_asset() {$/,/^}/p; /^restore_asset() {$/,/^}/p; /^grub_install() {$/,/^}/p" "$ROOT/install-boot.sh")"
    if grub_install 2>/dev/null; then exit 1; fi
    [ -f "$T2/grub/old" ] || exit 1
    grep -q "GRUB_DEFAULT=0" "$T2/etc/default/grub" || exit 1
    grep -q "^GRUB_TERMINAL_OUTPUT=" "$T2/etc/default/grub" || exit 1
' _ "$ROOT" "$T2"
echo "GRUB rollback test passed (no privileged commands)"

if command -v glib-compile-resources >/dev/null && command -v gresource >/dev/null; then
    mkdir -p "$T2/src" "$T2/gdm-direct"
    echo 'stage { color: blue; }' > "$T2/src/gdm.css"
    echo '<gresources><gresource prefix="/org/gnome/shell/theme"><file>gdm.css</file></gresource></gresources>' > "$T2/src/base.xml"
    glib-compile-resources --sourcedir="$T2/src" --target="$T2/gdm-direct/gnome-shell-theme.gresource" "$T2/src/base.xml"
    mkdir -p "$T2/noua-bin"
    for tool in bash glib-compile-resources gresource python3 mkdir cat cp rm mv install dirname grep mktemp sed; do
        tpath=$(command -v "$tool")
        ln -sf "$tpath" "$T2/noua-bin/$tool"
    done
    PATH="$T2/noua-bin" /bin/bash -c 'set -euo pipefail
        ROOT=$1 T2=$2 DRY=0 VARIANT=Bordeaux
        BACKUP_DIR=$T2/backup2 GDM_DIR=$T2/gdm GDM_FILE=$T2/gdm/gdm-theme.gresource GDM_LINK=$T2/link
        _BOOT_TMPDIRS=()
        say() { :; }
        run() { "$@"; }
        gdm_base_resource() { printf "%s\n" "$T2/gdm-direct/gnome-shell-theme.gresource"; }
        eval "$(sed -n "/^backup_asset() {$/,/^}/p; /^restore_asset() {$/,/^}/p; /^gdm_install() {$/,/^}/p; /^gdm_remove() {$/,/^}/p" "$ROOT/install-boot.sh")"
        gdm_install
        [ -f "$BACKUP_DIR/gdm-direct/recorded" ]
        gresource extract "$T2/gdm-direct/gnome-shell-theme.gresource" /org/gnome/shell/theme/gdm.css > "$T2/gdm-direct.css"
        grep -q "Bordeaux Atelier GDM overrides" "$T2/gdm-direct.css"
        gdm_remove
        gresource extract "$T2/gdm-direct/gnome-shell-theme.gresource" /org/gnome/shell/theme/gdm.css > "$T2/gdm-direct-restored.css"
        ! grep -q "Bordeaux Atelier GDM overrides" "$T2/gdm-direct-restored.css"
    ' _ "$ROOT" "$T2"
    echo "GDM non-update-alternatives fallback & remove test passed"
fi
