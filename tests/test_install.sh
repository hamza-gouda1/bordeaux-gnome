#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
# Install, switch variant and uninstall inside a throwaway home folder.
# GSETTINGS_BACKEND=memory keeps the real desktop settings untouched.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
export HOME=$T/home XDG_DATA_HOME=$T/home/.local/share XDG_CONFIG_HOME=$T/home/.config
export XDG_STATE_HOME=$T/home/.local/state GSETTINGS_BACKEND=memory
# Keep gnome-extensions away from the running desktop session.
unset DBUS_SESSION_BUS_ADDRESS
# Unsetting the address alone still permits GDBus X11 autolaunch. A stub keeps
# CLI extension queries away from the real Shell and avoids starting GTK helpers.
mkdir -p "$T/bin"
printf '#!/bin/sh\nexit 1\n' > "$T/bin/gnome-extensions"
chmod +x "$T/bin/gnome-extensions"
export PATH="$T/bin:$PATH"
mkdir -p "$XDG_CONFIG_HOME/gtk-4.0"
echo "/* my own css */" > "$XDG_CONFIG_HOME/gtk-4.0/gtk.css"

fail() { echo "FAIL: $*" >&2; exit 1; }

# Exercise schema_dir with a large fake gsettings producer: the old grep -q
# exited after the first match, causing the producer's SIGPIPE to mask it under
# pipefail. Extract the real helper so this stays a focused, display-free test.
FAKE_SCHEMA=org.example.StreamingSchema
mkdir -p "$T/stubbin"
cat > "$T/stubbin/gsettings" <<'SH'
#!/usr/bin/env bash
case $1 in
    list-schemas)
        printf '%s\n' "$FAKE_SCHEMA"
        for ((i = 0; i < 20000; i++)); do printf 'org.example.Unused%d\n' "$i"; done
        ;;
    list-relocatable-schemas) printf '%s\n' org.example.Unrelated ;;
    *) exit 1 ;;
esac
SH
chmod +x "$T/stubbin/gsettings"
export DATA=$XDG_DATA_HOME
eval "$(sed -n '/^schema_dir() {$/,/^}/p' "$ROOT/install.sh")"
PATH="$T/stubbin:$PATH"
export PATH FAKE_SCHEMA
if gsettings list-schemas 2>/dev/null | grep -qxF "$FAKE_SCHEMA" >/dev/null; then
    fail "streaming fake did not reproduce early grep -q failure under pipefail"
fi
if ! schema_dir "$FAKE_SCHEMA" >"$T/schema-dir.out"; then
    fail "schema_dir missed a matching schema in a long listing"
fi
[ ! -s "$T/schema-dir.out" ] || fail "system schema unexpectedly returned an extension directory"
PATH=${PATH#"$T/stubbin:"}
export PATH
if grep -Eq 'list-(schemas|relocatable-schemas)[^|]*\|[[:space:]]*grep[^|]*-q' "$ROOT/install.sh" "$ROOT/uninstall.sh"; then
    fail "schema discovery still uses early-exit grep -q"
fi

# A system schema can be visible through the caller's inherited schema dir,
# making schema_dir return an empty directory. key_state must then keep using
# that inherited directory instead of assigning an empty GSETTINGS_SCHEMA_DIR.
INHERITED_SCHEMAS=$T/inherited-schemas
mkdir -p "$INHERITED_SCHEMAS"
cat > "$INHERITED_SCHEMAS/org.example.Inherited.gschema.xml" <<'XML'
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Copyright (C) Hamza Gouda -->
<schemalist>
  <schema id="org.example.Inherited" path="/org/example/inherited/">
    <key name="enabled" type="b"><default>false</default></key>
  </schema>
</schemalist>
XML
glib-compile-schemas --strict "$INHERITED_SCHEMAS"
GSETTINGS_SCHEMA_DIR=$INHERITED_SCHEMAS
export GSETTINGS_SCHEMA_DIR GSETTINGS_BACKEND=keyfile
eval "$(sed -n '/^schema_dir() {$/,/^}/p' "$ROOT/install.sh")
$(sed -n '/^key_state_python() {$/,/^}/p' "$ROOT/install.sh")
$(sed -n '/^key_state() {$/,/^}/p' "$ROOT/install.sh")"
[ "$(key_state org.example.Inherited enabled)" = D ] || \
    fail "key_state discarded the caller's inherited schema directory"
unset GSETTINGS_SCHEMA_DIR

python3 "$ROOT/tests/test_shell_css.py" || fail "generated shell css regression"

# An older copy in ~/.themes would shadow the new theme (User Themes looks there first).
mkdir -p "$HOME/.themes/Bordeaux/gnome-shell"
echo "/* legacy */" > "$HOME/.themes/Bordeaux/gnome-shell/gnome-shell.css"

# A dry run changes nothing.
"$ROOT/install.sh" --dry-run --variant merlot-day >/dev/null 2>&1
[ ! -e "$XDG_DATA_HOME/themes" ] || fail "dry run created files"
[ -f "$HOME/.themes/Bordeaux/gnome-shell/gnome-shell.css" ] || fail "dry run moved the legacy theme"

"$ROOT/install.sh" --variant merlot-day >/dev/null 2>&1
[ ! -e "$HOME/.themes/Bordeaux" ] || fail "legacy ~/.themes copy still shadows the theme"
grep -q legacy "$XDG_STATE_HOME/bordeaux-gnome/backup/legacy-themes/Bordeaux/gnome-shell/gnome-shell.css" || fail "legacy theme not backed up"
for t in Bordeaux Oxblood-Noir Merlot-Day; do
    [ -f "$XDG_DATA_HOME/themes/$t/gnome-shell/gnome-shell.css" ] || fail "$t shell theme missing"
done
cmp -s "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" "$ROOT/themes/Merlot-Day/gtk-4.0/gtk.css" || fail "gtk4 css not applied"
cmp -s "$XDG_CONFIG_HOME/gtk-3.0/gtk.css" "$ROOT/themes/Merlot-Day/gtk-3.0/gtk.css" || fail "gtk3 css not applied"

# Switching variants keeps the first backup.
"$ROOT/install.sh" --variant noir >/dev/null 2>&1
cmp -s "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" "$ROOT/themes/Oxblood-Noir/gtk-4.0/gtk.css" || fail "variant switch"
grep -q "my own css" "$XDG_STATE_HOME/bordeaux-gnome/backup/gtk-4.0.css" || fail "backup overwritten"

"$ROOT/uninstall.sh" >/dev/null 2>&1
grep -q "my own css" "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" || fail "gtk4 css not restored"
[ ! -e "$XDG_CONFIG_HOME/gtk-3.0/gtk.css" ] || fail "gtk3 css left behind"
[ ! -e "$XDG_DATA_HOME/themes/Bordeaux" ] || fail "theme left behind"
grep -q legacy "$HOME/.themes/Bordeaux/gnome-shell/gnome-shell.css" || fail "legacy theme not restored"
[ ! -e "$XDG_STATE_HOME/bordeaux-gnome" ] || fail "state left behind"

# ---- preset + Terminal profile ----
# memory backend does not persist between gsettings processes, so this part uses
# the keyfile backend inside the throwaway XDG_CONFIG_HOME (still never dconf).
export GSETTINGS_BACKEND=keyfile
DOCK=org.gnome.shell.extensions.dash-to-dock
PROF=org.gnome.Terminal.Legacy.Profile:/org/gnome/terminal/legacy/profiles:/:9b0d3a10-0b0e-4d11-9a01-000000000001/
OLD_LIST="['aaaaaaaa-0000-4000-8000-000000000000']"
gsettings set org.gnome.desktop.interface font-name "'My Font 10'"
gsettings set $DOCK dock-position "'BOTTOM'"
gsettings set org.gnome.Terminal.ProfilesList list "$OLD_LIST"
gsettings set org.gnome.Terminal.ProfilesList default "'aaaaaaaa-0000-4000-8000-000000000000'"
mkdir -p "$XDG_DATA_HOME/icons/Papirus-Dark"
# Extension schemas live inside the extension. Copy the real ones (read only)
# into the throwaway home when present, so those keys are exercised too.
BLUR=org.gnome.shell.extensions.blur-my-shell
REAL_HOME=$(getent passwd "$(id -u)" | cut -d: -f6)
SRC=$(find "$REAL_HOME/.local/share/gnome-shell/extensions" -maxdepth 2 -type d -path "*/blur-my-shell@*/schemas" 2>/dev/null | head -1 || true)
HAVE_BLUR=0
if [ -n "$SRC" ] && command -v glib-compile-schemas >/dev/null; then
    EXT=$XDG_DATA_HOME/gnome-shell/extensions/blur-my-shell@test/schemas
    mkdir -p "$EXT"; cp "$SRC"/*.gschema.xml "$EXT/"; glib-compile-schemas "$EXT"
    HAVE_BLUR=1
fi
blurget() { GSETTINGS_SCHEMA_DIR=$EXT gsettings get "$@"; }
# Minimal deterministic Just Perfection schema: custom and default geometry must
# both survive installation, variant switching and uninstall in the private keyfile.
JP=org.gnome.shell.extensions.just-perfection
JPDIR=$XDG_DATA_HOME/gnome-shell/extensions/just-perfection@test/schemas
mkdir -p "$JPDIR"
cat > "$JPDIR/$JP.gschema.xml" <<'XML'
<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Copyright (C) Hamza Gouda -->
<schemalist>
  <schema id="org.gnome.shell.extensions.just-perfection" path="/org/gnome/shell/extensions/just-perfection/">
    <key name="panel-size" type="i"><default>0</default></key>
    <key name="panel-icon-size" type="i"><default>0</default></key>
    <key name="panel-button-padding-size" type="i"><default>0</default></key>
    <key name="animation" type="i"><default>0</default></key>
    <key name="workspace-peek" type="b"><default>true</default></key>
  </schema>
</schemalist>
XML
glib-compile-schemas --strict "$JPDIR"
jpget() { GSETTINGS_SCHEMA_DIR=$JPDIR gsettings get "$JP" "$1"; }
GSETTINGS_SCHEMA_DIR=$JPDIR gsettings set $JP panel-icon-size 18
GSETTINGS_SCHEMA_DIR=$JPDIR gsettings reset $JP panel-button-padding-size
KF=$XDG_CONFIG_HOME/glib-2.0/settings/keyfile
before=$(cat "$KF")

out=$("$ROOT/install.sh" --dry-run --icons 2>&1)
[ "$(cat "$KF")" = "$before" ] || fail "preset dry run changed settings"
[ ! -e "$XDG_STATE_HOME/bordeaux-gnome" ] || fail "preset dry run wrote state"
grep -q "would run: gsettings set org.gnome.desktop.interface font-name" <<<"$out" || fail "dry run lacks font change"
grep -q "would run: gsettings set $DOCK dock-position" <<<"$out" || fail "dry run lacks dock change"

PB=$XDG_STATE_HOME/bordeaux-gnome/backup/preset.txt
"$ROOT/install.sh" --icons --cursor >/dev/null 2>&1
[ "$(gsettings get org.gnome.desktop.interface font-name)" = "'Geist 11'" ] || fail "font not set"
[ "$(gsettings get $DOCK dock-position)" = "'LEFT'" ] || fail "dock position not set"
[ "$(jpget panel-icon-size)" = 22 ] || fail "panel icon size not set from token"
[ "$(jpget panel-button-padding-size)" = 8 ] || fail "panel button padding not set from token"
grep -q "$JP panel-icon-size U 18" "$PB" || fail "old panel icon size not backed up"
grep -q "$JP panel-button-padding-size D" "$PB" || fail "panel padding default not backed up"
[ "$(gsettings get $DOCK extend-height)" = "false" ] || fail "dock extend-height not set"
[ "$(gsettings get $DOCK dock-fixed)" = "false" ] || fail "dock-fixed not cleared (intellihide)"
[ "$(gsettings get $DOCK require-pressure-to-show)" = "true" ] || fail "pressure barrier not enabled"
[ "$(gsettings get $DOCK pressure-threshold)" = "30.0" ] || fail "pressure threshold not 30"
[ "$(gsettings get $DOCK intellihide)" = "true" ] || fail "intellihide not set"
[ "$(gsettings get $DOCK autohide)" = "true" ] || fail "autohide not set"
[ "$(gsettings get $DOCK intellihide-mode)" = "'ALL_WINDOWS'" ] || fail "intellihide-mode not set"
[ "$(gsettings get $DOCK dash-max-icon-size)" = "48" ] || fail "icon size not 48"
[ "$(gsettings get $DOCK running-indicator-style)" = "'DEFAULT'" ] || fail "running indicator style not set"
[ "$(gsettings get $DOCK custom-background-color)" = "false" ] || fail "dock custom background not cleared"
[ "$(gsettings get org.gnome.desktop.interface icon-theme)" = "'Bordeaux-Folders'" ] || fail "bundled icon theme not set"
[ -f "$XDG_DATA_HOME/icons/Bordeaux-Folders/index.theme" ] || fail "Bordeaux-Folders not copied"
[ "$(gsettings get org.gnome.desktop.interface cursor-theme)" = "'Bordeaux-Cursor'" ] || fail "bundled cursor theme not set"
[ -f "$XDG_DATA_HOME/icons/Bordeaux-Cursor/cursors/left_ptr" ] || fail "Bordeaux-Cursor not copied"
if [ "$HAVE_BLUR" = 1 ]; then
    [ "$(blurget $BLUR.lockscreen pipeline)" = "'pipeline_bordeaux_lockscreen'" ] || fail "blur-my-shell key not set via extension schema dir"
    blurget $BLUR pipelines | grep -q pipeline_bordeaux_island || fail "pipelines not merged"
    [ "$(blurget $BLUR.dash-to-dock blur)" = "false" ] || fail "dock blur not turned off"
    [ "$(blurget $BLUR.overview blur)" = "true" ] || fail "overview wallpaper (blur component) not turned on"
    [ "$(blurget $BLUR.overview pipeline)" = "'pipeline_bordeaux_overview'" ] || fail "overview pipeline not set"
    blurget $BLUR pipelines | grep -q pipeline_bordeaux_overview || fail "overview pipeline not merged"
    [ "$(blurget $BLUR.popup blur)" = "false" ] || fail "popup blur not turned off"
    if GSETTINGS_SCHEMA_DIR=$EXT gsettings writable "$BLUR.overview" pipeline-auto-mode >/dev/null 2>&1; then
        [ "$(blurget $BLUR.overview pipeline-auto-mode)" = "false" ] || fail "overview pipeline-auto-mode not turned off"
        [ "$(blurget $BLUR.overview override-overview-component-style)" = "false" ] || fail "overview style override not turned off"
        [ "$(blurget $BLUR.appfolder pipeline-auto-mode)" = "false" ] || fail "appfolder pipeline-auto-mode not turned off"
        [ "$(blurget $BLUR.appfolder override-background)" = "false" ] || fail "appfolder override-background not turned off"
        [ "$(blurget $BLUR.lockscreen pipeline-auto-mode)" = "false" ] || fail "lockscreen pipeline-auto-mode not turned off"
    fi
    grep -qF "$BLUR.lockscreen pipeline D" "$PB" || fail "backup lacks blur-my-shell default marker"
fi
[ "$(gsettings get $PROF visible-name)" = "'Bordeaux'" ] || fail "terminal profile missing or misnamed"
gsettings get org.gnome.Terminal.ProfilesList list | grep -q 9b0d3a10-0b0e-4d11-9a01-000000000001 || fail "profile not listed"
[ "$(gsettings get org.gnome.Terminal.ProfilesList default)" = "'aaaaaaaa-0000-4000-8000-000000000000'" ] || fail "terminal default changed without flag"
grep -q "org.gnome.desktop.interface font-name U 'My Font 10'" "$PB" || fail "backup lacks old font"
grep -q "$DOCK dock-position U 'BOTTOM'" "$PB" || fail "backup lacks old dock position"
grep -q "$DOCK extend-height D" "$PB" || fail "backup lacks default marker"
grep -qF "org.gnome.Terminal.ProfilesList list U $OLD_LIST" "$PB" || fail "backup lacks old profile list"

# Re-installing is idempotent and keeps the first backup.
cp "$PB" "$T/pb.1"; cp "$KF" "$T/kf.1"
"$ROOT/install.sh" --icons --cursor >/dev/null 2>&1
cmp -s "$PB" "$T/pb.1" || fail "re-install changed the preset backup"
cmp -s "$KF" "$T/kf.1" || fail "re-install changed settings"

# --terminal-default is opt-in.
"$ROOT/install.sh" --terminal-default >/dev/null 2>&1
[ "$(gsettings get org.gnome.Terminal.ProfilesList default)" = "'9b0d3a10-0b0e-4d11-9a01-000000000001'" ] || fail "--terminal-default ignored"

"$ROOT/uninstall.sh" >/dev/null 2>&1
[ "$(gsettings get org.gnome.desktop.interface font-name)" = "'My Font 10'" ] || fail "font not restored"
[ "$(gsettings get $DOCK dock-position)" = "'BOTTOM'" ] || fail "dock position not restored"
[ "$(jpget panel-icon-size)" = 18 ] || fail "custom panel icon size not restored"
[ "$(jpget panel-button-padding-size)" = 0 ] || fail "panel padding not reset"
[ "$(gsettings get org.gnome.Terminal.ProfilesList list)" = "$OLD_LIST" ] || fail "profile list not restored"
[ "$(gsettings get org.gnome.Terminal.ProfilesList default)" = "'aaaaaaaa-0000-4000-8000-000000000000'" ] || fail "terminal default not restored"
GSETTINGS_SCHEMA_DIR=$JPDIR python3 - <<'PY' || fail "default-valued keys were left set"
from gi.repository import Gio
d = Gio.Settings.new("org.gnome.shell.extensions.dash-to-dock")
assert d.get_user_value("extend-height") is None
assert d.get_user_value("intellihide") is None
assert d.get_user_value("transparency-mode") is None
assert Gio.Settings.new("org.gnome.shell.extensions.just-perfection").get_user_value("panel-button-padding-size") is None
p = Gio.Settings.new_with_path("org.gnome.Terminal.Legacy.Profile", "/org/gnome/terminal/legacy/profiles:/:9b0d3a10-0b0e-4d11-9a01-000000000001/")
assert p.get_user_value("visible-name") is None
assert Gio.Settings.new("org.gnome.desktop.interface").get_user_value("icon-theme") is None
PY
if [ "$HAVE_BLUR" = 1 ]; then
    [ "$(blurget $BLUR.lockscreen pipeline)" = "'pipeline_default'" ] || fail "blur-my-shell key not reset"
    if GSETTINGS_SCHEMA_DIR=$EXT gsettings writable "$BLUR.overview" pipeline-auto-mode >/dev/null 2>&1; then
        [ "$(blurget $BLUR.overview pipeline-auto-mode)" = "true" ] || fail "overview pipeline-auto-mode not reset"
        [ "$(blurget $BLUR.overview override-overview-component-style)" = "true" ] || fail "overview style override not reset"
        [ "$(blurget $BLUR.appfolder pipeline-auto-mode)" = "true" ] || fail "appfolder pipeline-auto-mode not reset"
        [ "$(blurget $BLUR.appfolder override-background)" = "true" ] || fail "appfolder override-background not reset"
        [ "$(blurget $BLUR.lockscreen pipeline-auto-mode)" = "true" ] || fail "lockscreen pipeline-auto-mode not reset"
    fi
    blurget $BLUR pipelines | grep -q bordeaux && fail "pipelines not reset"
fi

# --no-preset leaves the desktop keys alone.
"$ROOT/install.sh" --no-preset >/dev/null 2>&1
[ "$(gsettings get org.gnome.desktop.interface font-name)" = "'My Font 10'" ] || fail "--no-preset set the font"
"$ROOT/uninstall.sh" >/dev/null 2>&1

# --wallpaper installs the generated jpg; uninstall restores the old keys.
BG=org.gnome.desktop.background
gsettings set $BG picture-uri "'file:///old.jpg'"
"$ROOT/install.sh" --no-preset --wallpaper --variant oxblood-noir >/dev/null 2>&1
cmp -s "$XDG_DATA_HOME/backgrounds/bordeaux-gnome/Oxblood-Noir.jpg" "$ROOT/wallpapers/Oxblood-Noir.jpg" || fail "wallpaper not installed"
[ "$(gsettings get $BG picture-uri-dark)" = "'file://$XDG_DATA_HOME/backgrounds/bordeaux-gnome/Oxblood-Noir.jpg'" ] || fail "picture-uri-dark not set"
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ "$(gsettings get $BG picture-uri)" = "'file:///old.jpg'" ] || fail "picture-uri not restored"
[ ! -e "$XDG_DATA_HOME/backgrounds/bordeaux-gnome" ] || fail "wallpaper left behind"
# --sounds, --dynamic-wallpaper, --apps, --ceremonial-font and bordeaux-ctl install/restore cleanly.
# The app folders are shared with the user: what was there, and what they add or change
# after the install, must survive an uninstall.
mkdir -p "$XDG_CONFIG_HOME/Kvantum/Mine" "$XDG_CONFIG_HOME/kitty/themes" "$T/dotfiles"
echo "theme=Mine" > "$XDG_CONFIG_HOME/Kvantum/kvantum.kvconfig"
echo "original" > "$XDG_CONFIG_HOME/kitty/themes/Bordeaux.conf"
mkdir -p "$XDG_CONFIG_HOME/alacritty"
ln -s "$T/dotfiles" "$XDG_CONFIG_HOME/alacritty/themes"
"$ROOT/install.sh" --no-preset --sounds --dynamic-wallpaper --apps --ceremonial-font >/dev/null 2>&1
[ -f "$XDG_DATA_HOME/sounds/bordeaux/index.theme" ] || fail "sound theme not copied"
[ "$(gsettings get org.gnome.desktop.sound theme-name)" = "'bordeaux'" ] || fail "sound theme not activated"
[ -f "$XDG_DATA_HOME/backgrounds/bordeaux-gnome/bordeaux-24h.xml" ] || fail "dynamic wallpaper XML missing"
[ -f "$XDG_DATA_HOME/gnome-background-properties/bordeaux-24h.xml" ] || fail "dynamic background properties missing"
[ "$(gsettings get $BG picture-uri-dark)" = "'file://$XDG_DATA_HOME/backgrounds/bordeaux-gnome/bordeaux-24h.xml'" ] || fail "dynamic picture-uri-dark not set"
[ -f "$XDG_DATA_HOME/org.gnome.Ptyxis/palettes/Bordeaux-Adaptive.palette" ] || fail "ptyxis palette missing"
[ -f "$XDG_CONFIG_HOME/ghostty/themes/Bordeaux" ] || fail "ghostty theme missing"
[ -x "$HOME/.local/bin/bordeaux-ctl" ] || fail "bordeaux-ctl not installed"
[ -f "$T/dotfiles/Bordeaux.toml" ] || fail "alacritty theme not written through the user's symlink"
echo "theme=Later" > "$XDG_CONFIG_HOME/Kvantum/kvantum.kvconfig"
echo "mine" > "$XDG_CONFIG_HOME/Kvantum/Mine/Mine.kvconfig"
echo "mine" > "$XDG_CONFIG_HOME/ghostty/themes/MyTheme"
echo "mine" > "$T/dotfiles/mine.toml"
# Saved from Bordeaux Studio, and a cursor it copied without a backup.
mkdir -p "$XDG_STATE_HOME/bordeaux-gnome/presets" "$XDG_DATA_HOME/icons"
echo 'name = "Mine"' > "$XDG_STATE_HOME/bordeaux-gnome/presets/mine.toml"
cp -a "$ROOT/icons/Bordeaux-Cursor-Alabaster" "$XDG_DATA_HOME/icons/"
gsettings set org.gnome.desktop.interface cursor-theme "'Bordeaux-Cursor-Alabaster'"
"$ROOT/uninstall.sh" --dry-run >/dev/null 2>&1
[ -f "$XDG_CONFIG_HOME/ghostty/themes/Bordeaux" ] || fail "uninstall dry run removed app themes"
"$ROOT/uninstall.sh" >/dev/null 2>&1
grep -q Later "$XDG_CONFIG_HOME/Kvantum/kvantum.kvconfig" || fail "uninstall reverted the user's Kvantum settings"
[ -f "$XDG_CONFIG_HOME/Kvantum/Mine/Mine.kvconfig" ] || fail "uninstall deleted the user's Kvantum theme"
[ ! -e "$XDG_CONFIG_HOME/Kvantum/Bordeaux-Bordeaux" ] || fail "our Kvantum theme left behind"
[ "$(cat "$XDG_CONFIG_HOME/kitty/themes/Bordeaux.conf")" = original ] || fail "the user's kitty theme was not restored"
[ "$(ls "$XDG_CONFIG_HOME/ghostty/themes")" = MyTheme ] || fail "ghostty themes: ours left behind or the user's deleted"
[ -L "$XDG_CONFIG_HOME/alacritty/themes" ] && [ "$(ls "$T/dotfiles")" = mine.toml ] || fail "symlinked themes folder not cleaned up"
[ ! -e "$XDG_DATA_HOME/org.gnome.Ptyxis/palettes" ] || fail "empty Ptyxis folder left behind"
[ "$(ls -A "$XDG_STATE_HOME/bordeaux-gnome")" = presets ] || fail "Studio presets deleted, or other state left behind"
[ ! -e "$XDG_DATA_HOME/icons/Bordeaux-Cursor-Alabaster" ] || fail "cursor copied by Studio left behind"
case $(gsettings get org.gnome.desktop.interface cursor-theme) in *Bordeaux*) fail "cursor-theme names a removed theme" ;; esac
rm -rf "$XDG_STATE_HOME/bordeaux-gnome"
[ ! -e "$XDG_DATA_HOME/sounds/bordeaux" ] || fail "sound theme left behind"
[ ! -e "$XDG_DATA_HOME/gnome-background-properties/bordeaux-24h.xml" ] || fail "background properties left behind"
[ ! -e "$HOME/.local/bin/bordeaux-ctl" ] || fail "bordeaux-ctl left behind"
[ "$(gsettings get org.gnome.desktop.sound theme-name)" != "'bordeaux'" ] || fail "sound theme not restored"

# Boot installer previews without root; GRUB image per variant, none for Merlot-Day.
"$ROOT/install-boot.sh" --dry-run >/dev/null
"$ROOT/install-boot.sh" --dry-run --remove >/dev/null
out=$("$ROOT/install-boot.sh" --dry-run --only grub --variant noir)
grep -q "wallpapers/grub/Oxblood-Noir.png" <<<"$out" || fail "grub image not chosen"
out=$("$ROOT/install-boot.sh" --dry-run --only grub --variant merlot-day)
grep -q "no GRUB image" <<<"$out" || fail "merlot-day not skipped gracefully"

# The Geist check must not misfire under pipefail when fc-list prints a lot.
mkdir -p "$T/bin"
cat > "$T/bin/fc-list" <<'SH'
#!/bin/sh
for i in $(seq 1 3000); do echo "Geist,Geist Medium"; done
SH
chmod +x "$T/bin/fc-list"
out=$(PATH="$T/bin:$PATH" "$ROOT/install.sh" --no-preset 2>&1)
grep -q "Geist font is not installed" <<<"$out" && fail "installed Geist reported missing"
"$ROOT/uninstall.sh" >/dev/null 2>&1

# ---- Focus Keys extension: copied, enabled, default shortcut merged; undone exactly ----
FK=org.gnome.shell.extensions.focus-keys
FKDIR=$XDG_DATA_HOME/gnome-shell/extensions/focus-keys@hamza-gouda
MK=org.gnome.settings-daemon.plugins.media-keys
MKP=/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings
fkget() { GSETTINGS_SCHEMA_DIR=$FKDIR/schemas gsettings get $FK "$@"; }
fkset() { GSETTINGS_SCHEMA_DIR=$FKDIR/schemas gsettings set $FK "$@"; }
# The keyfile line for the bindings key (readable after the extension is gone).
kfbind() { awk '/^\[/{s=($0=="[org/gnome/shell/extensions/focus-keys]")} s&&/^bindings=/{sub(/^bindings=/,"");print}' "$KF"; }
gsettings set org.gnome.shell enabled-extensions "['mine@example.org']"
[ ! -e "$FKDIR" ] || fail "focus-keys left over from the earlier runs"
before=$(cat "$KF")
out=$("$ROOT/install.sh" --dry-run --no-preset --static 2>&1)
[ "$(cat "$KF")" = "$before" ] || fail "focus-keys dry run changed settings"
[ ! -e "$FKDIR" ] || fail "focus-keys dry run copied the extension"
grep -q "would run: gsettings set org.gnome.shell enabled-extensions" <<<"$out" || fail "dry run lacks the enable"
grep -q "shortcut <Control>F9 -> spotify.desktop" <<<"$out" || fail "dry run lacks the default shortcut"
grep -q "would run: gsettings set $FK bindings" <<<"$out" || fail "dry run lacks the bindings write"

"$ROOT/install.sh" --no-preset --static >/dev/null 2>&1
[ -f "$FKDIR/extension.js" ] && [ -f "$FKDIR/schemas/gschemas.compiled" ] || fail "focus-keys not installed with compiled schema"
[ "$(fkget bindings)" = "['<Control>F9=spotify.desktop']" ] || fail "default shortcut not written: $(fkget bindings)"
[ "$(gsettings get org.gnome.shell enabled-extensions)" = "['mine@example.org', 'focus-keys@hamza-gouda']" ] \
    || fail "focus-keys not appended to enabled-extensions"
# The user's own shortcut is kept on re-install, which changes nothing.
fkset bindings "['<Control>F9=spotify.desktop', 'F12=org.gnome.Calculator.desktop']"
cp "$KF" "$T/kf.fk"
"$ROOT/install.sh" --no-preset --static >/dev/null 2>&1
cmp -s "$KF" "$T/kf.fk" || fail "focus-keys re-install changed settings"
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ ! -e "$FKDIR" ] || fail "focus-keys extension left behind"
[ "$(kfbind)" = "['F12=org.gnome.Calculator.desktop']" ] || fail "uninstall did not keep only the user's shortcut: $(kfbind)"
[ "$(gsettings get org.gnome.shell enabled-extensions)" = "['mine@example.org']" ] || fail "enabled-extensions not restored"

# Nothing left of ours -> the key is reset, not left as an empty list.
mkdir -p "$FKDIR/schemas"; cp "$ROOT"/extensions/focus-keys@hamza-gouda/schemas/*.xml "$FKDIR/schemas/"
glib-compile-schemas "$FKDIR/schemas"; GSETTINGS_SCHEMA_DIR=$FKDIR/schemas gsettings reset $FK bindings; rm -rf "$FKDIR"
"$ROOT/install.sh" --no-preset --static >/dev/null 2>&1
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ -z "$(kfbind)" ] || fail "bindings key not reset: $(kfbind)"

# A GNOME custom shortcut on the same key wins: ours is skipped with a note.
gsettings set $MK custom-keybindings "['$MKP/custom9/']"
gsettings set $MK.custom-keybinding:$MKP/custom9/ name 'My player'
gsettings set $MK.custom-keybinding:$MKP/custom9/ binding '<Ctrl>F9'
out=$("$ROOT/install.sh" --no-preset --static 2>&1)
grep -q 'custom shortcut "My player" uses that key' <<<"$out" || fail "custom shortcut conflict not reported"
[ "$(fkget bindings)" = "@as []" ] || fail "conflicting shortcut still added: $(fkget bindings)"
"$ROOT/uninstall.sh" >/dev/null 2>&1
gsettings reset $MK custom-keybindings

# --no-shortcuts leaves the extension out entirely.
"$ROOT/install.sh" --no-preset --no-shortcuts --static >/dev/null 2>&1
[ ! -e "$FKDIR" ] || fail "--no-shortcuts installed focus-keys"
[ "$(gsettings get org.gnome.shell enabled-extensions)" = "['mine@example.org']" ] || fail "--no-shortcuts enabled focus-keys"
"$ROOT/uninstall.sh" >/dev/null 2>&1

# ---- Light/dark following (default): Bordeaux Aura installed and told to follow ----
AU=org.gnome.shell.extensions.bordeaux-aura
AUDIR=$XDG_DATA_HOME/gnome-shell/extensions/bordeaux-aura@hamza-gouda
auget() { GSETTINGS_SCHEMA_DIR=$AUDIR/schemas gsettings get $AU "$@"; }
TL=org.gnome.Terminal.ProfilesList
U_B=9b0d3a10-0b0e-4d11-9a01-000000000001 U_O=9b0d3a10-0b0e-4d11-9a01-000000000002 U_M=9b0d3a10-0b0e-4d11-9a01-000000000003
BGD=$XDG_DATA_HOME/backgrounds/bordeaux-gnome
[ ! -e "$AUDIR" ] || fail "aura left over from the earlier runs"
before=$(cat "$KF")
out=$("$ROOT/install.sh" --dry-run --wallpaper 2>&1)
[ "$(cat "$KF")" = "$before" ] || fail "follow dry run changed settings"
[ ! -e "$AUDIR" ] || fail "follow dry run copied the aura extension"
grep -q "would set $AU follow-color-scheme true, dark-variant 'Bordeaux'" <<<"$out" || fail "dry run lacks following"
grep -q "Wallpapers: Merlot-Day (light style), Bordeaux (dark style)" <<<"$out" || fail "dry run lacks light/dark wallpapers"

"$ROOT/install.sh" --wallpaper >/dev/null 2>&1
for v in Bordeaux Oxblood-Noir Merlot-Day; do
    [ -f "$AUDIR/variants/$v.json" ] || fail "variant data $v.json not installed"
    [ -f "$BGD/$v.jpg" ] || fail "wallpaper $v not copied"
done
[ -f "$AUDIR/schemas/gschemas.compiled" ] || fail "aura schema not compiled"
[ ! -e "$AUDIR/README.md" ] && [ ! -e "$FKDIR/README.md" ] || fail "README.md copied into extension dir"
gsettings get org.gnome.shell enabled-extensions | grep -q "'bordeaux-aura@hamza-gouda'" || fail "aura not enabled"
[ "$(auget follow-color-scheme)" = "true" ] || fail "following not turned on"
[ "$(auget dark-variant)" = "'Bordeaux'" ] || fail "dark variant not Bordeaux"
want_accent=$(awk '$2 == "org.gnome.shell.extensions.bordeaux-aura" && $3 == "accent" {print $4}' "$ROOT/presets/Bordeaux.preset")
[ -n "$want_accent" ] || fail "the Bordeaux preset has no aura accent"
[ "$(auget accent)" = "$want_accent" ] || fail "aura accent from the preset not set"
[ "$(gsettings get org.gnome.desktop.background picture-uri)" = "'file://$BGD/Merlot-Day.jpg'" ] || fail "light wallpaper"
[ "$(gsettings get org.gnome.desktop.background picture-uri-dark)" = "'file://$BGD/Bordeaux.jpg'" ] || fail "dark wallpaper"
tl=$(gsettings get $TL list)
if ! grep -q "$U_B" <<<"$tl" || ! grep -q "$U_O" <<<"$tl" || ! grep -q "$U_M" <<<"$tl"; then
    fail "all 3 Terminal profiles not added in follow mode: $tl"
fi
[ "$(gsettings get $TL default)" = "'aaaaaaaa-0000-4000-8000-000000000000'" ] || fail "terminal default changed without flag"
# Extension enabled by user after install must survive uninstall.
gsettings set org.gnome.shell enabled-extensions "['mine@example.org', 'bordeaux-aura@hamza-gouda', 'added-later@example.org', 'focus-keys@hamza-gouda']"
cp "$KF" "$T/kf.follow"
"$ROOT/install.sh" --wallpaper >/dev/null 2>&1
cmp -s "$KF" "$T/kf.follow" || fail "follow re-install changed settings"
"$ROOT/install.sh" --wallpaper --variant oxblood-noir >/dev/null 2>&1
[ "$(auget dark-variant)" = "'Oxblood-Noir'" ] || fail "oxblood-noir not the dark variant"
[ "$(gsettings get org.gnome.desktop.background picture-uri-dark)" = "'file://$BGD/Oxblood-Noir.jpg'" ] || fail "dark wallpaper not Oxblood"
"$ROOT/install.sh" --variant merlot-day >/dev/null 2>&1
[ "$(auget dark-variant)" = "'Bordeaux'" ] || fail "merlot-day: dark variant should be Bordeaux"
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ ! -e "$AUDIR" ] || fail "aura extension left behind"
[ ! -e "$BGD" ] || fail "wallpapers left behind"
gsettings get org.gnome.shell enabled-extensions | grep -q bordeaux-aura && fail "aura still enabled"
gsettings get org.gnome.shell enabled-extensions | grep -q "'added-later@example.org'" || fail "user extension added after install was lost"
gsettings set org.gnome.shell enabled-extensions "['mine@example.org']"
[ "$(gsettings get $TL list)" = "$OLD_LIST" ] || fail "profile list not restored after following"
grep -q "\[org/gnome/shell/extensions/bordeaux-aura\]" "$KF" && \
    awk '/^\[org\/gnome\/shell\/extensions\/bordeaux-aura\]/{s=1;next} /^\[/{s=0} s&&/=/{f=1} END{exit !f}' "$KF" && \
    fail "aura keys not reset: $(grep -A4 'bordeaux-aura]' "$KF")"
# A preexisting aura copy is restored byte-for-byte on uninstall.
mkdir -p "$AUDIR"; cp -r "$ROOT/extensions/bordeaux-aura@hamza-gouda/." "$AUDIR/"
echo "// original aura copy" >> "$AUDIR/extension.js"
"$ROOT/install.sh" --no-preset >/dev/null 2>&1
"$ROOT/uninstall.sh" >/dev/null 2>&1
grep -q "original aura copy" "$AUDIR/extension.js" || fail "pre-existing aura copy not restored"
rm -rf "$AUDIR"
# --static: one variant, no following, single Terminal profile only.
"$ROOT/install.sh" --static --wallpaper >/dev/null 2>&1
[ ! -e "$AUDIR" ] || fail "--static installed the aura extension"
[ "$(gsettings get org.gnome.desktop.background picture-uri)" = "'file://$BGD/Bordeaux.jpg'" ] || fail "--static light wallpaper"
tl_static=$(gsettings get $TL list)
grep -q $U_B <<<"$tl_static" || fail "--static missing variant Terminal profile"
grep -q $U_O <<<"$tl_static" && fail "--static added unrelated Oxblood profile"
grep -q $U_M <<<"$tl_static" && fail "--static added unrelated Merlot profile"
"$ROOT/uninstall.sh" >/dev/null 2>&1

# Existing themes, shortcuts, wallpaper files and a linked GTK stylesheet survive.
mkdir -p "$XDG_DATA_HOME/themes/Bordeaux" "$FKDIR" "$BGD"
printf 'original theme\n' > "$XDG_DATA_HOME/themes/Bordeaux/original"
printf 'original shortcut extension\n' > "$FKDIR/original"
printf 'original wallpaper\n' > "$BGD/original"
printf 'linked css\n' > "$T/linked.css"
rm -f "$XDG_CONFIG_HOME/gtk-4.0/gtk.css"
ln -s "$T/linked.css" "$XDG_CONFIG_HOME/gtk-4.0/gtk.css"
"$ROOT/install.sh" --wallpaper >/dev/null 2>&1
"$ROOT/install.sh" --wallpaper >/dev/null 2>&1
[ "$(cat "$T/linked.css")" = 'linked css' ] || fail "install followed the GTK symlink"
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ -f "$XDG_DATA_HOME/themes/Bordeaux/original" ] || fail "original theme not restored"
[ -f "$FKDIR/original" ] || fail "original Focus Keys not restored"
[ -f "$BGD/original" ] || fail "original wallpaper not restored"
[ -L "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" ] || fail "original GTK symlink not restored"
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ -f "$XDG_DATA_HOME/themes/Bordeaux/original" ] || fail "no-state uninstall deleted a theme"
[ -f "$FKDIR/original" ] || fail "no-state uninstall deleted an extension"

# An older installer already kept the original GTK backup. Migrating must not
# replace it with the currently installed Bordeaux copy.
rm -rf "$XDG_DATA_HOME/themes/Bordeaux" "$FKDIR" "$BGD"
rm -f "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" "$XDG_CONFIG_HOME/gtk-3.0/gtk.css"
mkdir -p "$XDG_STATE_HOME/bordeaux-gnome/backup"
printf '/* original before old installer */\n' > "$XDG_STATE_HOME/bordeaux-gnome/backup/gtk-4.0.css"
for v in 3 4; do
    mkdir -p "$XDG_CONFIG_HOME/gtk-$v.0"
    cp "$ROOT/themes/Bordeaux/gtk-$v.0/gtk.css" "$XDG_CONFIG_HOME/gtk-$v.0/gtk.css"
done
mkdir -p "$XDG_DATA_HOME/themes/Bordeaux/gnome-shell"
cp "$ROOT/themes/Bordeaux/gnome-shell/gnome-shell.css" "$XDG_DATA_HOME/themes/Bordeaux/gnome-shell/gnome-shell.css"
"$ROOT/install.sh" --static --no-preset --no-shortcuts >/dev/null 2>&1
"$ROOT/uninstall.sh" >/dev/null 2>&1
grep -q 'original before old installer' "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" || fail "legacy original GTK backup lost"
[ ! -e "$XDG_CONFIG_HOME/gtk-3.0/gtk.css" ] || fail "legacy managed GTK3 copy restored instead of absence"
[ ! -e "$XDG_DATA_HOME/themes/Bordeaux" ] || fail "legacy installed theme restored instead of removed"

# If GTK CSS was originally absent, preserve a later customization on uninstall.
rm -f "$XDG_CONFIG_HOME/gtk-4.0/gtk.css"
"$ROOT/install.sh" --static --no-preset --no-shortcuts >/dev/null 2>&1
printf '/* user customization after install */\n' > "$XDG_CONFIG_HOME/gtk-4.0/gtk.css"
"$ROOT/uninstall.sh" >/dev/null 2>&1
grep -q 'user customization after install' "$XDG_CONFIG_HOME/gtk-4.0/gtk.css" || fail "uninstall deleted user-edited CSS"

# Synthetic per-user Blur my Shell & User Themes schemas verify GVariant dict
# merge across variant switches and per-user backup/restore.
if [ "$HAVE_BLUR" = 0 ]; then
    SYNTH_BLUR=$XDG_DATA_HOME/gnome-shell/extensions/blur-my-shell@synth/schemas
    mkdir -p "$SYNTH_BLUR"
    cat > "$SYNTH_BLUR/$BLUR.gschema.xml" <<'XML'
<schemalist>
  <schema id="org.gnome.shell.extensions.blur-my-shell" path="/org/gnome/shell/extensions/blur-my-shell/">
    <key name="pipelines" type="a{sa{sv}}"><default>{}</default></key>
  </schema>
  <schema id="org.gnome.shell.extensions.blur-my-shell.panel" path="/org/gnome/shell/extensions/blur-my-shell/panel/">
    <key name="blur" type="b"><default>true</default></key>
    <key name="static-blur" type="b"><default>false</default></key>
    <key name="pipeline" type="s"><default>'pipeline_default'</default></key>
  </schema>
  <schema id="org.gnome.shell.extensions.blur-my-shell.overview" path="/org/gnome/shell/extensions/blur-my-shell/overview/">
    <key name="blur" type="b"><default>true</default></key>
    <key name="pipeline" type="s"><default>'pipeline_default'</default></key>
  </schema>
  <schema id="org.gnome.shell.extensions.blur-my-shell.lockscreen" path="/org/gnome/shell/extensions/blur-my-shell/lockscreen/">
    <key name="pipeline" type="s"><default>'pipeline_default'</default></key>
  </schema>
  <schema id="org.gnome.shell.extensions.blur-my-shell.dash-to-dock" path="/org/gnome/shell/extensions/blur-my-shell/dash-to-dock/">
    <key name="blur" type="b"><default>true</default></key>
  </schema>
  <schema id="org.gnome.shell.extensions.blur-my-shell.popup" path="/org/gnome/shell/extensions/blur-my-shell/popup/">
    <key name="blur" type="b"><default>true</default></key>
  </schema>
</schemalist>
XML
    glib-compile-schemas --strict "$SYNTH_BLUR"
    GSETTINGS_SCHEMA_DIR=$SYNTH_BLUR gsettings set $BLUR pipelines "{'user_pipe': {'radius': <int32 18>}}"
fi
UT_DIR=$XDG_DATA_HOME/gnome-shell/extensions/user-theme@synth/schemas
mkdir -p "$UT_DIR"
cat > "$UT_DIR/org.gnome.shell.extensions.user-theme.gschema.xml" <<'XML'
<schemalist>
  <schema id="org.gnome.shell.extensions.user-theme" path="/org/gnome/shell/extensions/user-theme/">
    <key name="name" type="s"><default>''</default></key>
  </schema>
</schemalist>
XML
glib-compile-schemas --strict "$UT_DIR"
RWC_DIR=$XDG_DATA_HOME/gnome-shell/extensions/rounded-window-corners@synth/schemas
mkdir -p "$RWC_DIR"
cat > "$RWC_DIR/org.gnome.shell.extensions.rounded-window-corners.gschema.xml" <<'XML'
<schemalist>
  <schema id="org.gnome.shell.extensions.rounded-window-corners" path="/org/gnome/shell/extensions/rounded-window-corners/">
    <key name="border-width" type="i"><default>0</default></key>
    <key name="border-color" type="(dddd)"><default>(0.0, 0.0, 0.0, 0.0)</default></key>
    <key name="global-rounded-corner-settings" type="a{sv}"><default>{}</default></key>
    <key name="skip-libadwaita-app" type="b"><default>true</default></key>
  </schema>
</schemalist>
XML
glib-compile-schemas --strict "$RWC_DIR"
GSETTINGS_SCHEMA_DIR=$UT_DIR gsettings set org.gnome.shell.extensions.user-theme name 'PrevUserTheme'
"$ROOT/install.sh" --variant bordeaux --no-shortcuts --ceremonial-font >/dev/null 2>&1
[ "$(GSETTINGS_SCHEMA_DIR=$UT_DIR gsettings get org.gnome.shell.extensions.user-theme name)" = "'Bordeaux'" ] || fail "per-user user-theme not set"
[ "$(auget ceremonial-display)" = "true" ] || fail "--ceremonial-font not applied"
[ "$(GSETTINGS_SCHEMA_DIR=$RWC_DIR gsettings get org.gnome.shell.extensions.rounded-window-corners border-width)" = "1" ] || fail "rounded-window-corners border-width not set"
if [ "$HAVE_BLUR" = 0 ]; then
    pipes_b=$(GSETTINGS_SCHEMA_DIR=$SYNTH_BLUR gsettings get $BLUR pipelines)
    if ! grep -q 'user_pipe' <<<"$pipes_b" || ! grep -q 'pipeline_bordeaux_island' <<<"$pipes_b"; then
        fail "pipelines merge lost user pipeline"
    fi
    "$ROOT/install.sh" --variant merlot-day --no-shortcuts >/dev/null 2>&1
    pipes_m=$(GSETTINGS_SCHEMA_DIR=$SYNTH_BLUR gsettings get $BLUR pipelines)
    [ "$pipes_b" != "$pipes_m" ] || fail "pipelines merge did not update variant values on switch"
fi
"$ROOT/uninstall.sh" >/dev/null 2>&1
[ "$(GSETTINGS_SCHEMA_DIR=$UT_DIR gsettings get org.gnome.shell.extensions.user-theme name)" = "'PrevUserTheme'" ] || fail "per-user user-theme not restored"
[ "$(GSETTINGS_SCHEMA_DIR=$RWC_DIR gsettings get org.gnome.shell.extensions.rounded-window-corners border-width)" = "0" ] || fail "rounded-window-corners not restored"
if [ "$HAVE_BLUR" = 0 ]; then
    GSETTINGS_SCHEMA_DIR=$SYNTH_BLUR gsettings get $BLUR pipelines | grep -q 'user_pipe' || fail "user pipeline not restored"
    GSETTINGS_SCHEMA_DIR=$SYNTH_BLUR gsettings get $BLUR pipelines | grep -q 'pipeline_bordeaux' && fail "bordeaux pipelines left after uninstall"
    rm -rf "${SYNTH_BLUR%/schemas}"
fi
rm -rf "${UT_DIR%/schemas}" "${RWC_DIR%/schemas}"

# Bad input is refused.
if "$ROOT/install.sh" --variant nope >/dev/null 2>&1; then fail "accepted a bad variant"; fi

# ---- Flatpak overrides (including !negation re-enable, --no-flatpak, uninstall cleanup) ----
mkdir -p "$T/fpbin"
FP_STATE=$T/fp-state
printf 'filesystems=!xdg-config/gtk-3.0;!xdg-config/gtk-4.0;\n' > "$FP_STATE"
cat > "$T/fpbin/flatpak" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
state=${MOCK_FP_STATE:?}
log=${MOCK_FP_LOG:?}
printf '%s\n' "$*" >> "$log"
if [ "${1:-}" = "override" ] && [ "${2:-}" = "--user" ]; then
    case ${3:-} in
        --show)
            cat "$state" 2>/dev/null || true
            ;;
        --filesystem=*)
            fs=${3#--filesystem=}
            printf 'filesystems=%s;\n' "$fs" >> "$state"
            ;;
        --env=*)
            ev=${3#--env=}
            printf '%s\n' "$ev" >> "$state"
            ;;
    esac
fi
SH
chmod +x "$T/fpbin/flatpak"
export MOCK_FP_STATE=$FP_STATE MOCK_FP_LOG=$T/fp.log
: > "$MOCK_FP_LOG"
PATH="$T/fpbin:$PATH" "$ROOT/install.sh" --no-preset --no-shortcuts --static --no-flatpak >/dev/null 2>&1
[ ! -s "$MOCK_FP_LOG" ] || fail "--no-flatpak still ran flatpak override"
"$ROOT/uninstall.sh" >/dev/null 2>&1

: > "$MOCK_FP_LOG"
PATH="$T/fpbin:$PATH" "$ROOT/install.sh" --no-preset --no-shortcuts --static --flatpak >/dev/null 2>&1
for want_fs in xdg-config/gtk-3.0:ro xdg-config/gtk-4.0:ro xdg-data/themes:ro xdg-data/icons:ro; do
    grep -q -- "--filesystem=$want_fs" "$MOCK_FP_LOG" || fail "missing flatpak override --filesystem=$want_fs (even after !negation)"
done
grep -q -- "--env=GTK_THEME=" "$MOCK_FP_LOG" || fail "missing flatpak --env=GTK_THEME"
: > "$MOCK_FP_LOG"
PATH="$T/fpbin:$PATH" "$ROOT/uninstall.sh" >/dev/null 2>&1
for want_fs in xdg-config/gtk-3.0 xdg-config/gtk-4.0 xdg-data/themes xdg-data/icons; do
    grep -q -- "--nofilesystem=$want_fs" "$MOCK_FP_LOG" || fail "uninstall did not clean flatpak --nofilesystem=$want_fs"
done
grep -q -- "--unset-env=GTK_THEME" "$MOCK_FP_LOG" || fail "uninstall did not unset flatpak GTK_THEME"
unset MOCK_FP_STATE MOCK_FP_LOG

# ---- Pre-existing file inside symlinked app dir + Firefox/Chromium/dev apps + legacy migration ----
mkdir -p "$T/dotfiles2" "$HOME/.mozilla/firefox/test.default-release"
echo "user-alacritty" > "$T/dotfiles2/Bordeaux.toml"
mkdir -p "$XDG_CONFIG_HOME/alacritty"
rm -rf "$XDG_CONFIG_HOME/alacritty/themes"
ln -s "$T/dotfiles2" "$XDG_CONFIG_HOME/alacritty/themes"
echo 'user_pref("browser.startup.homepage", "about:blank");' > "$HOME/.mozilla/firefox/test.default-release/prefs.js"
mkdir -p "$XDG_DATA_HOME/sounds/bordeaux-velvet" "$XDG_DATA_HOME/themes/Bordeaux-Slab"
touch "$XDG_DATA_HOME/sounds/bordeaux-velvet/index.theme" "$XDG_DATA_HOME/themes/Bordeaux-Slab/index.theme"

"$ROOT/install.sh" --no-preset --no-shortcuts --static --apps >/dev/null 2>&1
[ ! -e "$XDG_DATA_HOME/sounds/bordeaux-velvet" ] || fail "legacy bordeaux-velvet not migrated"
[ ! -e "$XDG_DATA_HOME/themes/Bordeaux-Slab" ] || fail "legacy Bordeaux-Slab not migrated"
[ -f "$HOME/.mozilla/firefox/test.default-release/chrome/userChrome.css" ] || fail "firefox userChrome.css not installed"
grep -q 'toolkit.legacyUserProfileCustomizations.stylesheets' "$HOME/.mozilla/firefox/test.default-release/user.js" || fail "firefox user.js not updated"
[ -f "$XDG_DATA_HOME/bordeaux-gnome/chromium/Bordeaux-Atelier/manifest.json" ] || fail "chromium unpacked theme missing"
[ -f "$XDG_CONFIG_HOME/nvim/colors/bordeaux.lua" ] || fail "neovim theme missing"
[ -f "$XDG_CONFIG_HOME/tmux/themes/Bordeaux.conf" ] || fail "tmux theme missing"
[ -f "$XDG_CONFIG_HOME/starship/themes/Bordeaux.toml" ] || fail "starship theme missing"
[ -f "$XDG_CONFIG_HOME/bat/themes/Bordeaux-Bordeaux.tmTheme" ] || fail "bat theme missing"
[ -f "$XDG_CONFIG_HOME/fzf/themes/Bordeaux.sh" ] || fail "fzf theme missing"
if find "$XDG_DATA_HOME/themes/Bordeaux" -perm -0002 -print -quit | grep -q .; then
    fail "world-writable file installed in themes/Bordeaux"
fi

# bordeaux-ctl parity: path traversal rejection, underscore/case switch, wallpaper safety
if "$ROOT/bin/bordeaux-ctl" icons ../evil >/dev/null 2>&1; then fail "bordeaux-ctl accepted path traversal"; fi
"$ROOT/bin/bordeaux-ctl" --version >/dev/null || fail "bordeaux-ctl --version failed"
mkdir -p "$XDG_DATA_HOME/backgrounds/bordeaux-gnome/collections"
cp "$ROOT/wallpapers/collections/Scarpa-Bordeaux.jpg" "$XDG_DATA_HOME/backgrounds/bordeaux-gnome/collections/"
cp "$ROOT/wallpapers/Bordeaux.jpg" "$ROOT/wallpapers/Oxblood-Noir.jpg" "$XDG_DATA_HOME/backgrounds/bordeaux-gnome/"
gsettings set org.gnome.desktop.background picture-uri-dark "'file://$XDG_DATA_HOME/backgrounds/bordeaux-gnome/collections/Scarpa-Bordeaux.jpg'"
"$ROOT/bin/bordeaux-ctl" switch oxblood_noir >/dev/null
[ "$(gsettings get org.gnome.desktop.background picture-uri-dark)" = "'file://$XDG_DATA_HOME/backgrounds/bordeaux-gnome/collections/Scarpa-Bordeaux.jpg'" ] \
    || fail "bordeaux-ctl switch clobbered Scarpa collection wallpaper"

# bordeaux-ctl doctor: match [Settings] section and last-wins semantics for prefer-dark
mkdir -p "$XDG_CONFIG_HOME/gtk-4.0"
printf '[Settings]\r\ngtk-application-prefer-dark-theme = True\r\n' > "$XDG_CONFIG_HOME/gtk-4.0/settings.ini"
doc_out=$("$ROOT/bin/bordeaux-ctl" doctor 2>&1 || true)
grep -q 'legacy gtk-application-prefer-dark-theme' <<<"$doc_out" || fail "doctor missed [Settings] prefer-dark=True"
grep -q 'Adwaita-WARNING' <<<"$doc_out" || fail "doctor warning omitted Adwaita-WARNING"
grep -q 'gsettings color-scheme' <<<"$doc_out" || fail "doctor warning omitted gsettings color-scheme"
printf '[Settings]\ngtk-application-prefer-dark-theme=1\ngtk-application-prefer-dark-theme=0\n' > "$XDG_CONFIG_HOME/gtk-4.0/settings.ini"
doc_out=$("$ROOT/bin/bordeaux-ctl" doctor 2>&1 || true)
if grep -q 'legacy gtk-application-prefer-dark-theme' <<<"$doc_out"; then
    fail "doctor did not apply last-wins semantics for prefer-dark=0"
fi
printf '[Other]\ngtk-application-prefer-dark-theme=1\n' > "$XDG_CONFIG_HOME/gtk-4.0/settings.ini"
doc_out=$("$ROOT/bin/bordeaux-ctl" doctor 2>&1 || true)
if grep -q 'legacy gtk-application-prefer-dark-theme' <<<"$doc_out"; then
    fail "doctor falsely matched prefer-dark outside [Settings]"
fi
rm -f "$XDG_CONFIG_HOME/gtk-4.0/settings.ini"

"$ROOT/uninstall.sh" >/dev/null 2>&1
[ "$(cat "$T/dotfiles2/Bordeaux.toml")" = "user-alacritty" ] || fail "pre-existing file inside symlinked app dir was lost"
[ ! -e "$HOME/.mozilla/firefox/test.default-release/chrome/userChrome.css" ] || fail "firefox userChrome.css left behind"
[ ! -e "$XDG_DATA_HOME/bordeaux-gnome/chromium" ] || fail "chromium theme left behind"
[ ! -e "$XDG_CONFIG_HOME/nvim/colors/bordeaux.lua" ] || fail "neovim theme left behind"

echo "install tests passed"
