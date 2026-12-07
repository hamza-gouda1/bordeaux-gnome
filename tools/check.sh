#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Run every check CI runs (.github/workflows/check.yml), except the Studio refresh
# test, which needs a display. Keeps going after a failure and lists what failed.
# Nothing here touches the real desktop: tests use throwaway homes.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

failed=()
check() {
    local name=$1 log
    shift
    if log=$("$@" 2>&1); then
        printf '  ok    %s\n' "$name"
    else
        printf '  FAIL  %s\n%s\n' "$name" "$(tail -n 25 <<<"$log")"
        failed+=("$name")
    fi
}
shellcheck_all() {
    local scripts=(install.sh uninstall.sh install-boot.sh bin/bordeaux-ctl tools/*.sh tests/*.sh)
    local f
    for f in packaging/*/*.sh; do
        [ -f "$f" ] && scripts+=("$f")
    done
    shellcheck -S warning "${scripts[@]}"
}
js_syntax() {
    local f rc=0
    for f in extensions/*/*.js tests/*.js tools/qa/*.js tools/qa/*/*.js; do
        [ -f "$f" ] || continue
        node --input-type=module --check < "$f" || { echo "$f"; rc=1; }
    done
    return "$rc"
}
schemas() {
    local d
    for d in extensions/*/schemas; do
        glib-compile-schemas --strict --dry-run "$d" || return 1
    done
}

packaging_manifests() {
    python3 - <<'PY'
import pathlib, re, sys, xml.etree.ElementTree as ET

deb_rules = pathlib.Path("packaging/deb/rules").read_text(encoding="utf-8")
assert r"\$${BG_DIR}" not in deb_rules, "broken Make escape \\$${BG_DIR} in packaging/deb/rules"
assert "icons sounds boot install-boot.sh" in deb_rules, "deb/rules missing runtime assets in /usr/share/bordeaux-gnome"

pkgbuild = pathlib.Path("packaging/arch/PKGBUILD").read_text(encoding="utf-8")
assert "sha256sums=('SKIP')" not in pkgbuild, "PKGBUILD still uses SKIP checksum"
assert "gnome-shell-extension-user-theme" not in pkgbuild, "invalid Arch optdepend gnome-shell-extension-user-theme"
assert "icons sounds boot install-boot.sh" in pkgbuild, "PKGBUILD missing runtime assets"

spec = pathlib.Path("packaging/rpm/bordeaux-gnome.spec").read_text(encoding="utf-8")
assert "appstreamcli validate --no-net" in spec, "RPM spec should validate with appstreamcli"
assert "|| true" not in spec, "RPM spec should not mask AppStream validation errors"
assert "icons sounds boot install-boot.sh" in spec, "RPM spec missing runtime assets"

flake = pathlib.Path("flake.nix").read_text(encoding="utf-8")
assert "icons sounds boot install-boot.sh" in flake, "flake.nix missing runtime assets"
assert 'gtk-theme = if cfg.variant == "Merlot-Day" then "Adwaita" else "Adwaita-dark";' in flake, "flake.nix HM gtk-theme mismatch"

cargo_ver = re.search(r'^version\s*=\s*"([^"]+)"', pathlib.Path("studio/Cargo.toml").read_text(encoding="utf-8"), re.M).group(1)
flake_ver = re.search(r'^\s*version\s*=\s*"([^"]+)";', flake, re.M).group(1)
arch_ver = re.search(r'^pkgver=([^\s]+)', pkgbuild, re.M).group(1)
deb_ver = re.search(r'^bordeaux-gnome\s+\(([^-]+)-', pathlib.Path("packaging/deb/changelog").read_text(encoding="utf-8"), re.M).group(1)
spec_ver = re.search(r'^Version:\s*([^\s]+)', spec, re.M).group(1)
meta_root = ET.parse("studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml").getroot()
meta_ver = meta_root.find(".//release").attrib["version"]
vers = {"Cargo.toml": cargo_ver, "flake.nix": flake_ver, "PKGBUILD": arch_ver, "deb/changelog": deb_ver, "spec": spec_ver, "metainfo": meta_ver}
assert len(set(vers.values())) == 1, f"version drift across manifests: {vers}"
PY
}

check "shellcheck" shellcheck_all
check "packaging manifests" packaging_manifests
check "generated themes" python3 tools/build.py --check
check "generated app themes" python3 tools/make_apps.py --check
check "generated boot assets" python3 tools/make_boot.py --check
check "generated palette svg" python3 tools/make_palette.py --check
check "generated icons and cursors" python3 tools/make_icons.py --check
check "generated soundscape" python3 tools/make_sounds.py --check
check "generated wallpapers" python3 tools/make_wallpapers.py --check
check "contrast" python3 tools/check_contrast.py
check "shell and GTK css" python3 tests/test_shell_css.py
check "follow data" python3 tests/test_follow_json.py
if [ -f tests/test_shell_qa.py ]; then
    check "shell qa runner tests" python3 tests/test_shell_qa.py
fi
check "python tests" python3 -m unittest discover -s tests
check "python tool syntax" python3 -m py_compile tools/sync_tuf_palette.py tools/release_archive.py tools/shell_qa.py tools/qa/trace_metrics.py
check "release archive" python3 tools/release_archive.py --check
check "javascript syntax" js_syntax
for f in tests/*.js; do
    check "$(basename "$f")" gjs -m "$f"
done
check "extension schemas" schemas
if command -v desktop-file-validate >/dev/null 2>&1; then
    check "desktop file" desktop-file-validate studio/data/io.github.hamzagouda.BordeauxStudio.desktop
fi
if command -v appstreamcli >/dev/null 2>&1; then
    check "appstream metainfo" appstreamcli validate --no-net studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml
fi
check "installer" bash tests/test_install.sh
check "boot installer" bash tests/test_boot.sh
check "rustfmt" cargo fmt --all --manifest-path studio/Cargo.toml -- --check
check "rust tests" cargo test --workspace --manifest-path studio/Cargo.toml
check "clippy" cargo clippy --workspace --all-targets --manifest-path studio/Cargo.toml -- -D warnings

if [ "${#failed[@]}" -gt 0 ]; then
    printf '\n%d failed: %s\n' "${#failed[@]}" "$(IFS=,; echo "${failed[*]}")"
    exit 1
fi
printf '\nAll checks passed.\n'
