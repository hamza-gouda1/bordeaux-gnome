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

# Full end-to-end BORDEAUX_BOOT_ROOT CLI tests (mock Fedora/Ubuntu/initramfs rollback, GDM direct re-run & upgrade skew)
T3=$(mktemp -d)
trap 'rm -rf "${T:-}" "${T2:-}" "${T3:-}"' EXIT
mkdir -p "$T3/root/boot/grub" "$T3/root/etc/default/grub.d" "$T3/root/usr/lib/plymouth" \
         "$T3/root/usr/share/gnome-shell" "$T3/root/usr/share/plymouth/themes" "$T3/stub" "$T3/gdm-src"
: > "$T3/root/usr/lib/plymouth/script.so"
printf "GRUB_DEFAULT=0\nGRUB_TERMINAL_OUTPUT='console'\n" > "$T3/root/etc/default/grub"
echo 'stage { color: blue; }' > "$T3/gdm-src/gdm.css"
echo '<gresources><gresource prefix="/org/gnome/shell/theme"><file>gdm.css</file></gresource></gresources>' > "$T3/gdm-src/base.xml"
glib-compile-resources --sourcedir="$T3/gdm-src" --target="$T3/root/usr/share/gnome-shell/gnome-shell-theme.gresource" "$T3/gdm-src/base.xml"

cat > "$T3/stub/update-grub" <<'SH'
#!/usr/bin/env bash
touch "${BORDEAUX_BOOT_ROOT}/boot/grub/grub.cfg"
SH
cat > "$T3/stub/update-initramfs" <<'SH'
#!/usr/bin/env bash
[ "${MOCK_FAIL_INITRAMFS:-0}" = 1 ] && exit 1
exit 0
SH
cat > "$T3/stub/update-alternatives" <<'SH'
#!/usr/bin/env bash
# Simulate Fedora update-alternatives: knows default.plymouth, NOT gdm-theme.gresource
if [ "${1:-}" = "--query" ]; then
    if [ "${2:-}" = "default.plymouth" ]; then
        printf 'Name: default.plymouth\nLink: %s/usr/share/plymouth/themes/default.plymouth\nValue: /usr/share/plymouth/themes/spinner/spinner.plymouth\nStatus: auto\n' "${BORDEAUX_BOOT_ROOT}"
        exit 0
    fi
    exit 2
fi
printf '%s\n' "$*" >> "${BORDEAUX_BOOT_ROOT}/ua.log"
exit 0
SH
chmod +x "$T3/stub/update-grub" "$T3/stub/update-initramfs" "$T3/stub/update-alternatives"

# 1. End-to-end install with --with-gdm (Fedora-like update-alternatives without gdm-theme.gresource)
BORDEAUX_BOOT_ROOT="$T3/root" PATH="$T3/stub:$PATH" "$ROOT/install-boot.sh" --with-gdm --variant bordeaux >/dev/null
[ -f "$T3/root/boot/grub/themes/bordeaux/theme.txt" ]
[ -f "$T3/root/etc/default/grub.d/90-bordeaux-gnome.cfg" ]
grep -q "^# GRUB_TERMINAL_OUTPUT='console'" "$T3/root/etc/default/grub"
[ -f "$T3/root/var/lib/bordeaux-gnome/boot-backup/gdm-direct/recorded" ]
[ -f "$T3/root/var/lib/bordeaux-gnome/boot-backup/gdm-direct/installed.sha256" ]

# 2. Re-run variant switch: extracts from original (no duplicate GDM override stacking)
BORDEAUX_BOOT_ROOT="$T3/root" PATH="$T3/stub:$PATH" "$ROOT/install-boot.sh" --only gdm --variant oxblood-noir >/dev/null
gresource extract "$T3/root/usr/share/gnome-shell/gnome-shell-theme.gresource" /org/gnome/shell/theme/gdm.css > "$T3/gdm-rerun.css"
[ "$(grep -c 'Bordeaux Atelier GDM overrides' "$T3/gdm-rerun.css")" -eq 1 ]

# 3. Full --remove restores gdm-direct too (regression check for line 72)
BORDEAUX_BOOT_ROOT="$T3/root" PATH="$T3/stub:$PATH" "$ROOT/install-boot.sh" --remove >/dev/null
gresource extract "$T3/root/usr/share/gnome-shell/gnome-shell-theme.gresource" /org/gnome/shell/theme/gdm.css > "$T3/gdm-restored.css"
! grep -q 'Bordeaux Atelier GDM overrides' "$T3/gdm-restored.css"
[ ! -e "$T3/root/etc/default/grub.d/90-bordeaux-gnome.cfg" ]
grep -q "^GRUB_TERMINAL_OUTPUT='console'" "$T3/root/etc/default/grub"

# 4. Plymouth initramfs failure reverts update-alternatives selection instead of leaving dangling pointer
rm -f "$T3/root/ua.log"
if BORDEAUX_BOOT_ROOT="$T3/root" MOCK_FAIL_INITRAMFS=1 PATH="$T3/stub:$PATH" "$ROOT/install-boot.sh" --only plymouth >/dev/null 2>&1; then
    echo "FAIL: initramfs failure was not propagated" >&2
    exit 1
fi
grep -q -- '--remove default.plymouth' "$T3/root/ua.log"
grep -q -- '--auto default.plymouth' "$T3/root/ua.log"

# 5. gdm-direct upgrade skew guard skips overwriting newer system gresource on --remove
BORDEAUX_BOOT_ROOT="$T3/root" PATH="$T3/stub:$PATH" "$ROOT/install-boot.sh" --only gdm >/dev/null
printf 'upstream-upgraded-gresource' > "$T3/root/usr/share/gnome-shell/gnome-shell-theme.gresource"
BORDEAUX_BOOT_ROOT="$T3/root" PATH="$T3/stub:$PATH" "$ROOT/install-boot.sh" --only gdm --remove >/dev/null
[ "$(cat "$T3/root/usr/share/gnome-shell/gnome-shell-theme.gresource")" = "upstream-upgraded-gresource" ]
echo "End-to-end BORDEAUX_BOOT_ROOT CLI & rollback tests passed"
