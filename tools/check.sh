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
js_syntax() {
    local f rc=0
    for f in extensions/*/*.js tests/*.js; do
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

check "shellcheck" shellcheck -S warning install.sh uninstall.sh install-boot.sh bin/bordeaux-ctl tools/*.sh tests/*.sh
check "generated themes" python3 tools/build.py --check
check "generated app themes" python3 tools/make_apps.py --check
check "contrast" python3 tools/check_contrast.py
check "shell and GTK css" python3 tests/test_shell_css.py
check "follow data" python3 tests/test_follow_json.py
check "python tests" python3 -m unittest discover -s tests
check "javascript syntax" js_syntax
for f in tests/*.js; do
    check "$(basename "$f")" gjs -m "$f"
done
check "extension schemas" schemas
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
