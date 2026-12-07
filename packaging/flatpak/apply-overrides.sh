#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Manage user-level read-only Flatpak theme and icon overrides for Bordeaux GNOME.
set -euo pipefail

usage() {
    cat <<EOF
usage: $(basename "$0") [--enable [GTK_THEME] | --disable | --status]
EOF
}

if ! command -v flatpak >/dev/null 2>&1; then
    echo "error: flatpak is not installed" >&2
    exit 1
fi

MODE=${1:---status}
GTK_THEME_NAME=${2:-}

case $MODE in
    --enable)
        for dir in xdg-config/gtk-3.0 xdg-config/gtk-4.0 xdg-data/themes xdg-data/icons; do
            flatpak override --user --filesystem="${dir}:ro"
        done
        if [ -n "$GTK_THEME_NAME" ]; then
            flatpak override --user --env="GTK_THEME=${GTK_THEME_NAME}"
            echo "Enabled read-only Flatpak overrides (GTK_THEME=${GTK_THEME_NAME})."
        else
            flatpak override --user --unset-env=GTK_THEME
            echo "Enabled read-only Flatpak CSS and icon overrides (native Libadwaita dark-style sync preserved)."
        fi
        ;;
    --disable)
        for dir in xdg-config/gtk-3.0 xdg-config/gtk-4.0 xdg-data/themes xdg-data/icons; do
            flatpak override --user --nofilesystem="${dir}"
        done
        flatpak override --user --unset-env=GTK_THEME
        echo "Disabled Flatpak overrides for Bordeaux GNOME."
        ;;
    --status)
        flatpak override --user --show
        ;;
    -h|--help)
        usage
        ;;
    *)
        usage >&2
        exit 2
        ;;
esac
