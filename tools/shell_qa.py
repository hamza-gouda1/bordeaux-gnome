#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Visual QA of the shell theme in a real, headless GNOME Shell 46.

    tools/shell_qa.py --variant Bordeaux --out /tmp/qa            # every scene
    tools/shell_qa.py --variant all --scene desktop,quick-settings --out /tmp/qa
    tools/shell_qa.py --variant all --out /tmp/qa --publish screenshots

For each variant it builds a throwaway HOME (themes, the variant's preset, the
Bordeaux Aura and TUF Control Quick Settings extensions, a fixed set of apps),
then runs `gnome-shell --headless` in it with the QA harness extension
(tools/qa/harness), which opens each surface and saves a PNG per scene plus
metrics.json. The script then checks the metrics (top-bar font size, equal dock
slab margins, centred dock icons, cut-off labels, extension errors) and exits 1
when one fails.

Isolation, by design:
  * private session bus (dbus-run-session) and a private *system* bus served by
    tools/qa/mockbus.js, so the shell never reaches the machine's logind,
    NetworkManager, BlueZ, UPower or asusd; every network/device it shows is fake;
  * private HOME / XDG dirs / runtime dir; GSettings use the keyfile backend in
    that HOME, so dconf of the real session is never read or written;
  * curated XDG_DATA_DIRS (no apps or search providers from the real HOME);
  * the whole tree runs in one `systemd-run --user --scope` with MemoryMax and
    no swap, under `timeout`, one variant at a time; the scope is stopped
    afterwards so nothing is left running.

Needs: gnome-shell 46, ubuntu-dock, user-theme, blur-my-shell and just-perfection
installed (system or user), gjs, dbus-daemon and Pillow for backdrop measurements.
Optional: pipewire + pipewire-pulse + pactl (volume slider; --no-audio skips).
"""

import argparse
import contextlib
import json
import os
import pathlib
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from xml.sax.saxutils import escape as xml_escape

ROOT = pathlib.Path(__file__).resolve().parent.parent
QA = ROOT / "tools" / "qa"
VARIANTS = {
    # name: (color-scheme, gtk theme, icon theme), as install.sh --icons sets them
    "Bordeaux": ("prefer-dark", "Yaru-dark", "Bordeaux-Folders"),
    "Oxblood-Noir": ("prefer-dark", "Yaru-dark", "Bordeaux-Folders"),
    "Merlot-Day": ("prefer-light", "Yaru", "Bordeaux-Folders-Light"),
}
SCENES = ["desktop", "dock", "left-menu-dock", "aura-cpu", "quick-settings", "liquid-motion", "notifications", "osd", "overview",
          "alt-tab", "workspace-switcher", "run-dialog", "end-session", "profile-osd", "focus-keys", "show-desktop", "gesture-drag", "color-scheme", "lock"]
TUF_SCENES = {"profile-osd", "gesture-drag"}
FAVOURITES = ["org.gnome.Nautilus.desktop", "org.gnome.Terminal.desktop", "org.gnome.TextEditor.desktop",
              "com.microsoft.VSCode.desktop", "org.gnome.Loupe.desktop",
              "org.gnome.Calendar.desktop", "org.gnome.Settings.desktop", "org.gnome.Software.desktop"]
# Opened as windows: running dots in the dock, windows in the overview.
OPEN_APPS = ["org.gnome.Nautilus.desktop", "org.gnome.Terminal.desktop", "org.gnome.Calculator.desktop"]
# Only these .desktop files are visible to the private shell (plus Settings panels for search).
APPS = FAVOURITES + OPEN_APPS + [
    "org.gnome.Characters.desktop", "org.gnome.clocks.desktop", "org.gnome.baobab.desktop",
    "org.gnome.DiskUtility.desktop", "org.gnome.Evince.desktop", "org.gnome.FileRoller.desktop",
    "org.gnome.font-viewer.desktop", "org.gnome.Logs.desktop",
    "org.gnome.SystemMonitor.desktop", "org.gnome.Snapshot.desktop", "org.gnome.tweaks.desktop",
    "org.gnome.Shell.Extensions.desktop", "org.gnome.seahorse.Application.desktop",
    "org.gnome.PowerStats.desktop", "org.gnome.Terminal.Preferences.desktop",
    "software-properties-gtk.desktop", "update-manager.desktop", "im-config.desktop",
]
SEARCH_PROVIDERS = ["org.gnome.Nautilus.search-provider.ini", "org.gnome.Calculator-search-provider.ini",
                    "org.gnome.Settings.search-provider.ini", "gnome-terminal-search-provider.ini"]
USER_THEME = "user-theme@gnome-shell-extensions.gcampax.github.com"
AURA = "bordeaux-aura@hamza-gouda"
FOCUS = "focus-keys@hamza-gouda"
TUF = "tuf-control-quick@hamza-gouda"
HARNESS = "bordeaux-qa@harness"
ENABLED = [USER_THEME, "ubuntu-dock@ubuntu.com", "ubuntu-appindicators@ubuntu.com",
           "blur-my-shell@aunetx", "just-perfection-desktop@just-perfection", AURA, FOCUS, TUF, HARNESS]
EXT_DIRS = [pathlib.Path.home() / ".local/share/gnome-shell/extensions",
            pathlib.Path("/usr/local/share/gnome-shell/extensions"),
            pathlib.Path("/usr/share/gnome-shell/extensions")]
_tuf_env = os.environ.get("BORDEAUX_TUF_EXT", "").strip()
DEFAULT_TUF = pathlib.Path(_tuf_env) if _tuf_env else None


def find_ext(uuid):
    for d in EXT_DIRS:
        if (d / uuid / "metadata.json").is_file():
            return d / uuid
    return None


# ---------------------------------------------------------------------- settings
def schema_paths(dirs):
    """schema id -> (path, {key: default text}) from the system and extension schema dirs."""
    import gi
    gi.require_version("Gio", "2.0")
    from gi.repository import Gio

    src = Gio.SettingsSchemaSource.get_default()
    for d in dirs:
        if (d / "gschemas.compiled").is_file():
            src = Gio.SettingsSchemaSource.new_from_directory(str(d), src, False)

    def look(sid):
        s = src.lookup(sid, True)
        if not s:
            return None
        return s.get_path(), {k: s.get_key(k).get_default_value().print_(True) for k in s.list_keys()}
    return look


def build_keyfile(variant, home, ext_schema_dirs, text_scale, wallpaper):
    scheme, gtk, icons = VARIANTS[variant]
    look = schema_paths(ext_schema_dirs)
    kf = {}

    def put(sid, key, value, path=None):
        info = look(sid)
        if info is None:
            print(f"  (schema {sid} not installed, {key} skipped)")
            return
        if key not in info[1]:
            print(f"  (key {sid} {key} not in schema, skipped)")
            return
        p = path or info[0]
        if not p:
            raise SystemExit(f"{sid} is relocatable, needs a path")
        if value.startswith("merge:"):  # same as install.sh: add to the schema default
            ours, cur = value[6:], info[1].get(key, "{}")
            cur = "" if cur.endswith("{}") else cur.rstrip("}") + ", "
            value = (cur + ours.lstrip("{")) if cur else ours
        kf.setdefault(p.strip("/"), {})[key] = value

    for line in (ROOT / "presets" / f"{variant}.preset").read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        group, sid, key, value = line.split(None, 3)
        if group == "core":
            put(sid, key, value)
    q = lambda s: "'" + s + "'"  # noqa: E731
    ql = lambda xs: "[" + ", ".join(q(x) for x in xs) + "]"  # noqa: E731
    put("org.gnome.shell", "enabled-extensions", ql(ENABLED))
    put("org.gnome.shell", "disabled-extensions", ql(["ding@rastersoft.com", "tiling-assistant@ubuntu.com"]))
    put("org.gnome.shell", "disable-user-extensions", "false")
    put("org.gnome.shell", "favorite-apps", ql(FAVOURITES))
    put("org.gnome.shell", "welcome-dialog-last-shown-version", q("999"))
    # Two app-grid folders, so the folder tile and the opened folder dialog can be checked.
    folders = {"System": ["org.gnome.SystemMonitor.desktop", "org.gnome.Logs.desktop",
                          "org.gnome.DiskUtility.desktop", "org.gnome.baobab.desktop"],
               "Utilities": ["org.gnome.Characters.desktop", "org.gnome.clocks.desktop",
                             "org.gnome.font-viewer.desktop", "org.gnome.Evince.desktop"]}
    put("org.gnome.desktop.app-folders", "folder-children", ql(folders))
    for fname, fapps in folders.items():
        fpath = f"/org/gnome/desktop/app-folders/folders/{fname}/"
        put("org.gnome.desktop.app-folders.folder", "name", q(fname), fpath)
        put("org.gnome.desktop.app-folders.folder", "apps", ql(fapps), fpath)
        put("org.gnome.desktop.app-folders.folder", "translate", "false", fpath)
    put("org.gnome.shell.extensions.user-theme", "name", q(variant))
    put("org.gnome.shell.extensions.bordeaux-aura", "dark-variant", q(variant if variant != "Merlot-Day" else "Bordeaux"))
    put("org.gnome.desktop.interface", "color-scheme", q(scheme))
    put("org.gnome.desktop.interface", "gtk-theme", q(gtk))
    put("org.gnome.desktop.interface", "icon-theme", q(icons))
    put("org.gnome.desktop.interface", "text-scaling-factor", str(text_scale))
    put("org.gnome.desktop.interface", "enable-hot-corners", "false")
    uri = q(wallpaper.as_uri())
    for sid in ("org.gnome.desktop.background", "org.gnome.desktop.screensaver"):
        put(sid, "picture-uri", uri)
        put(sid, "picture-options", q("zoom"))
    put("org.gnome.desktop.background", "picture-uri-dark", uri)
    put("org.gnome.desktop.notifications", "show-banners", "true")
    put("org.gnome.desktop.search-providers", "sort-order", ql(["org.gnome.Settings.desktop",
                                                               "org.gnome.Nautilus.desktop"]))
    # The Terminal profile the preset installs, as the default profile.
    dconf = ROOT / "terminal" / f"{variant}.dconf"
    if dconf.is_file():
        uuid = None
        for line in dconf.read_text().splitlines():
            if line.startswith("[:"):
                uuid = line[2:-1]
            elif "=" in line and uuid and not line.startswith("#"):
                k, v = line.split("=", 1)
                put("org.gnome.Terminal.Legacy.Profile", k, v,
                    f"/org/gnome/terminal/legacy/profiles:/:{uuid}/")
        if uuid:
            put("org.gnome.Terminal.ProfilesList", "list", ql([uuid]), "/org/gnome/terminal/legacy/profiles:/")
            put("org.gnome.Terminal.ProfilesList", "default", q(uuid), "/org/gnome/terminal/legacy/profiles:/")
    out = []
    for group in sorted(kf):
        out.append(f"[{group}]")
        out += [f"{k}={v}" for k, v in kf[group].items()]
        out.append("")
    return "\n".join(out)


# ---------------------------------------------------------------------- the tree
def font_dirs():
    """Directories holding Geist, which may live in the real HOME (read only)."""
    try:
        out = subprocess.run(["fc-list", ":", "file", "family"], capture_output=True, text=True).stdout
    except OSError:
        return []
    dirs = {str(pathlib.Path(line.split(":")[0]).parent) for line in out.splitlines() if "Geist" in line}
    return sorted(dirs)


def build_tree(variant, base, args):
    home = base / "home"
    data, conf = home / ".local/share", home / ".config"
    for d in (data, conf, home / ".cache", home / ".local/state"):
        d.mkdir(parents=True, exist_ok=True)
    for sub in ("Documents", "Downloads", "Music", "Pictures", "Videos", "Projects/bordeaux-gnome"):
        (home / sub).mkdir(parents=True, exist_ok=True)
    (home / "Documents/tasting-notes.md").write_text("# Notes\n")
    (home / ".sudo_as_admin_successful").write_text("")  # no sudo hint in Terminal
    (conf / "user-dirs.dirs").write_text("".join(
        f'XDG_{k}_DIR="$HOME/{v}"\n' for k, v in [("DOCUMENTS", "Documents"), ("DOWNLOAD", "Downloads"),
                                                 ("MUSIC", "Music"), ("PICTURES", "Pictures"),
                                                 ("VIDEOS", "Videos"), ("DESKTOP", "")]))
    # A neutral prompt: no real user or host name in the Terminal window.
    (home / ".bashrc").write_text(
        "PS1='\\[\\e[38;5;174m\\]bordeaux\\[\\e[0m\\] \\w \\$ '\nunset PROMPT_COMMAND\n"
        "printf '\\n  Bordeaux GNOME  \\e[2m%s\\e[0m\\n\\n' \"$(date +%A)\"\n"
        "for i in 1 2 3 4 5 6; do printf '\\e[4%sm    \\e[0m' $i; done; printf '\\n\\n'\n")

    shutil.copytree(ROOT / "themes", data / "themes")
    for theme in sorted((ROOT / "icons").glob("Bordeaux-Folders*")):
        shutil.copytree(theme, data / "icons" / theme.name, symlinks=True)
    for v in ("3", "4"):
        (conf / f"gtk-{v}.0").mkdir(exist_ok=True)
        shutil.copy(ROOT / "themes" / variant / f"gtk-{v}.0/gtk.css", conf / f"gtk-{v}.0/gtk.css")
    wp = data / "backgrounds" / f"{variant}.jpg"
    wp.parent.mkdir(parents=True)
    shutil.copy(ROOT / "wallpapers" / f"{variant}.jpg", wp)

    exts = data / "gnome-shell/extensions"
    exts.mkdir(parents=True)
    schema_dirs = []
    for uuid in (USER_THEME, "blur-my-shell@aunetx", "just-perfection-desktop@just-perfection"):
        src = find_ext(uuid)
        if src is None:
            print(f"  warning: {uuid} is not installed; the run will lack it")
            continue
        if src.parent != pathlib.Path("/usr/share/gnome-shell/extensions"):
            shutil.copytree(src, exts / uuid, ignore=shutil.ignore_patterns("*.git"))
            sd = exts / uuid / "schemas"
            if not sd.is_dir():
                # e.g. User Themes installed by hand keeps its schema in ~/.local/share/glib-2.0
                meta = json.loads((src / "metadata.json").read_text())
                sid = meta.get("settings-schema", "")
                xml = pathlib.Path.home() / f".local/share/glib-2.0/schemas/{sid}.gschema.xml"
                if sid and xml.is_file():
                    sd.mkdir()
                    shutil.copy(xml, sd)
                    subprocess.run(["glib-compile-schemas", str(sd)], check=True)
            schema_dirs.append(sd)
    for uuid, src in ((AURA, ROOT / "extensions" / AURA), (FOCUS, ROOT / "extensions" / FOCUS),
                      (TUF, args.tuf_ext), (HARNESS, QA / "harness")):
        if uuid == TUF and src is None:
            continue
        if not src or not (src / "metadata.json").is_file():
            print(f"  warning: {uuid} not found at {src}; skipped")
            continue
        shutil.copytree(src, exts / uuid, ignore=shutil.ignore_patterns(".*", "README.md"))
        if (exts / uuid / "schemas").is_dir():
            subprocess.run(["glib-compile-schemas", str(exts / uuid / "schemas")], check=True)
            schema_dirs.append(exts / uuid / "schemas")

    # Curated system data dir: everything from /usr/share except the app list and
    # search providers, which are limited to the set above.
    share = base / "share"
    share.mkdir()
    for entry in pathlib.Path("/usr/share").iterdir():
        if entry.name not in ("applications", "gnome-shell"):
            (share / entry.name).symlink_to(entry)
    (share / "applications").mkdir()
    panels = [p.name for p in pathlib.Path("/usr/share/applications").glob("gnome-*-panel.desktop")]
    for app in dict.fromkeys(APPS + panels):
        if (pathlib.Path("/usr/share/applications") / app).is_file():
            (share / "applications" / app).symlink_to(pathlib.Path("/usr/share/applications") / app)
    gs = share / "gnome-shell"
    gs.mkdir()
    for entry in pathlib.Path("/usr/share/gnome-shell").iterdir():
        if entry.name != "search-providers":
            (gs / entry.name).symlink_to(entry)
    (gs / "search-providers").mkdir()
    for sp in SEARCH_PROVIDERS:
        p = pathlib.Path("/usr/share/gnome-shell/search-providers") / sp
        if p.is_file():
            (gs / "search-providers" / sp).symlink_to(p)

    # ibus-daemon (spawned by the shell) grows by ~60 MB/s in this setup until the
    # scope's MemoryMax kills it; a stub keeps the input-method stack out of the run.
    stub = base / "bin"
    stub.mkdir()
    (stub / "ibus-daemon").write_text("#!/bin/sh\nexit 0\n")
    (stub / "ibus-daemon").chmod(0o755)

    fc = base / "fonts.conf"
    fc.write_text("<?xml version='1.0'?>\n<!DOCTYPE fontconfig SYSTEM 'fonts.dtd'>\n<fontconfig>\n"
                  "  <include ignore_missing='yes'>/etc/fonts/fonts.conf</include>\n"
                  + "".join(f"  <dir>{xml_escape(str(d))}</dir>\n" for d in font_dirs())
                  + f"  <cachedir>{xml_escape(str(home))}/.cache/fontconfig</cachedir>\n</fontconfig>\n")

    # Audio: a private pipewire with one null sink as the default, so the shell's
    # volume slider and OSD have a device (no session manager, no real hardware).
    pwd = conf / "pipewire/pipewire.conf.d"
    pwd.mkdir(parents=True)
    (pwd / "qa.conf").write_text("""context.objects = [
  { factory = adapter
    args = { factory.name = support.null-audio-sink node.name = qa_speakers
             node.description = Speakers media.class = Audio/Sink
             object.linger = true audio.position = [ FL FR ] } }
  { factory = metadata
    args = { metadata.name = default
             metadata.values = [
               { key = default.audio.sink value = { name = qa_speakers } }
               { key = default.configured.audio.sink value = { name = qa_speakers } } ] } }
]
""")

    kfdir = conf / "glib-2.0/settings"
    kfdir.mkdir(parents=True)
    (kfdir / "keyfile").write_text(build_keyfile(variant, home, schema_dirs, args.text_scale, wp))
    return home, share, fc


def private_env(base, home, share, fc, rt, out, args):
    env = {
        "PATH": f"{base}/bin:/usr/local/bin:/usr/bin:/bin", "HOME": str(home), "USER": os.environ.get("USER", "qa"),
        "LOGNAME": os.environ.get("LOGNAME", "qa"), "SHELL": "/bin/bash",
        "LANG": "en_US.UTF-8", "LC_ALL": "en_US.UTF-8",
        "XDG_CONFIG_HOME": str(home / ".config"), "XDG_DATA_HOME": str(home / ".local/share"),
        "XDG_CACHE_HOME": str(home / ".cache"), "XDG_STATE_HOME": str(home / ".local/state"),
        "XDG_RUNTIME_DIR": str(rt), "XDG_DATA_DIRS": str(share), "XDG_CONFIG_DIRS": "/etc/xdg",
        "XDG_CURRENT_DESKTOP": "ubuntu:GNOME", "XDG_SESSION_DESKTOP": "ubuntu",
        "XDG_SESSION_TYPE": "wayland", "XDG_SESSION_CLASS": "user", "XDG_SESSION_ID": "c1",
        "GNOME_SHELL_SESSION_MODE": "ubuntu", "GSETTINGS_BACKEND": "keyfile",
        "GVFS_DISABLE_FUSE": "1", "GIO_USE_VFS": "local", "GTK_USE_PORTAL": "0", "NO_AT_BRIDGE": "1", "GTK_A11Y": "none",
        "FONTCONFIG_FILE": str(fc), "BXQA_PRIVATE": "1", "BXQA_OUT": str(out),
        "BXQA_SCENES": ",".join(args.scene), "BXQA_APPS": ",".join(OPEN_APPS),
        "BXQA_BASE": str(base), "BXQA_WAYLAND": "bxqa-0", "BXQA_SIZE": args.size, "BXQA_AUDIO": "0" if args.no_audio else "1",
    }
    return env


# ---------------------------------------------------------------------- inner side
def log_memory(f):
    """Scope memory and the five largest processes in it, for memory.log."""
    try:
        cg = pathlib.Path("/proc/self/cgroup").read_text().strip().split("::", 1)[1]
        root = pathlib.Path("/sys/fs/cgroup" + cg)
        while root.name and not root.name.endswith(".scope"):
            root = root.parent
        cur = int((root / "memory.current").read_text()) >> 20
        rows = []
        for pid in (root / "cgroup.procs").read_text().split():
            try:
                st = pathlib.Path(f"/proc/{pid}/status").read_text()
                rss = next(int(x.split()[1]) for x in st.splitlines() if x.startswith("VmRSS"))
                name = next(x.split()[1] for x in st.splitlines() if x.startswith("Name"))
                rows.append((rss >> 10, name))
            except (OSError, StopIteration):
                pass
        rows.sort(reverse=True)
        f.write(f"{time.strftime('%H:%M:%S')} scope {cur} MB; " +
                ", ".join(f"{n} {r}" for r, n in rows[:6]) + "\n")
        f.flush()
    except (OSError, IndexError, ValueError):
        pass


def inner(base):
    """Runs inside dbus-run-session (private session bus), inside the scope."""
    base = pathlib.Path(base)
    rt = pathlib.Path(os.environ["XDG_RUNTIME_DIR"])
    out = pathlib.Path(os.environ["BXQA_OUT"])
    procs = []
    with contextlib.ExitStack() as stack:
        log = stack.enter_context(open(out / "services.log", "w"))
        shell_log = stack.enter_context(open(out / "shell.log", "w"))
        memlog = stack.enter_context(open(out / "memory.log", "w"))

        def start(cmd, **kw):
            p = subprocess.Popen(cmd, stdout=kw.pop("stdout", log), stderr=subprocess.STDOUT, **kw)
            procs.append(p)
            return p

        def wait_for(path, secs):
            end = time.time() + secs
            while time.time() < end:
                if path.exists():
                    return True
                time.sleep(0.2)
            return False

        try:
            sock = rt / "system_bus_socket"
            conf = base / "system-bus.conf"
            conf.write_text(
                '<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"\n'
                ' "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">\n'
                f"<busconfig><type>session</type><listen>unix:path={xml_escape(str(sock))}</listen><auth>EXTERNAL</auth>"
                '<policy context="default"><allow send_destination="*" eavesdrop="true"/>'
                '<allow eavesdrop="true"/><allow own="*"/></policy></busconfig>\n')
            start(["dbus-daemon", f"--config-file={conf}", "--nofork", "--nopidfile"])
            if not wait_for(sock, 10):
                raise SystemExit("private system bus did not start")
            os.environ["DBUS_SYSTEM_BUS_ADDRESS"] = f"unix:path={sock}"
            ready = base / "mock.ready"
            start(["gjs", "-m", str(QA / "mockbus.js"), str(ready)])
            if not wait_for(ready, 15):
                raise SystemExit("mock services did not start")
            if os.environ.get("BXQA_AUDIO") == "1" and shutil.which("pipewire") and shutil.which("pipewire-pulse"):
                start(["pipewire"])
                time.sleep(0.8)
                start(["pipewire-pulse"])
                if wait_for(rt / "pulse/native", 8):
                    subprocess.run(["pactl", "set-sink-volume", "qa_speakers", "62%"], stdout=log, stderr=log)
            w, h = os.environ["BXQA_SIZE"].split("x")
            shell = start(["gnome-shell", "--headless", "--wayland", "--no-x11", "--wayland-display=" + os.environ["BXQA_WAYLAND"],
                           "--virtual-monitor", f"{w}x{h}"], stdout=shell_log)
            tick = 0
            while shell.poll() is None and not (out / "DONE").exists():
                time.sleep(0.5)
                tick += 1
                if tick % 4 == 0:
                    log_memory(memlog)
            if shell.poll() is not None:
                print(f"gnome-shell exited early ({shell.returncode}), see {out}/shell.log", file=sys.stderr)
        finally:
            for p in reversed(procs):
                if p.poll() is None:
                    p.send_signal(signal.SIGTERM)
            for p in reversed(procs):
                try:
                    p.wait(5)
                except subprocess.TimeoutExpired:
                    p.kill()


# ---------------------------------------------------------------------- outer side
def remove_runtime_dir(rt):
    """Unmount what the private session left under `rt` (the document portal's FUSE
    mount outlives its killed process), and never delete through a live mount."""
    def mounts():
        points = (line.split()[1] for line in pathlib.Path("/proc/self/mounts").read_text().splitlines())
        return [p for p in points if p.startswith(f"{rt}/")]

    for point in reversed(mounts()):
        subprocess.run(["fusermount3", "-u", "-z", point], check=False,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if mounts():
        print(f"warning: {rt} still has mounts, leaving it in place", file=sys.stderr)
        return
    shutil.rmtree(rt, ignore_errors=True)


def run_variant(variant, args):
    out = args.out / variant
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    base = pathlib.Path(tempfile.mkdtemp(prefix=f"bxqa-{variant}-", dir=args.work))
    run_parent = pathlib.Path(os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir())
    rt = pathlib.Path(tempfile.mkdtemp(prefix="bxqa-", dir=run_parent))  # short: socket paths
    unit = f"bxqa-{os.getpid()}-{variant.lower()}"
    try:
        print(f"[{variant}] building private session in {base}")
        home, share, fc = build_tree(variant, base, args)
        env = private_env(base, home, share, fc, rt, out, args)
        cmd = ["systemd-run", "--user", "--scope", "--quiet", f"--unit={unit}",
               f"--description=Bordeaux shell QA ({variant})",
               "-p", f"MemoryMax={args.mem}", "-p", "MemorySwapMax=0", "--",
               "timeout", "-k", "10", str(args.timeout), "env", "-i",
               *[f"{k}={v}" for k, v in env.items()],
               "dbus-run-session", "--", sys.executable, str(pathlib.Path(__file__).resolve()),
               "--inner", str(base)]
        print(f"[{variant}] running gnome-shell --headless (scope {unit}, MemoryMax={args.mem})")
        t0 = time.time()
        rc = subprocess.run(cmd).returncode
        print(f"[{variant}] finished in {time.time() - t0:.0f}s (rc {rc})")
    finally:
        for verb in ("stop", "reset-failed"):  # nothing left running, no failed unit left behind
            subprocess.run(["systemctl", "--user", verb, f"{unit}.scope"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        remove_runtime_dir(rt)
        if not args.keep:
            shutil.rmtree(base, ignore_errors=True)
    return out, rc


def check_keys_and_osd(variant, m):
    """Focus Keys raise/launch/lifecycle and the TUF profile OSD (scenes focus-keys, profile-osd)."""
    bad = []
    desktop = m.get("desktopToggle")
    if desktop and (not desktop["windows"] or not all(desktop.get(k) for k in ("hidden", "restored", "interrupted"))):
        bad.append(f"{variant}: show desktop did not hide/restore cleanly: {desktop}")
    gesture = m.get("tufDesktopToggle")
    if gesture:
        expected = ("hidden", "restored", "interrupted", "waitedForOverview", "deferred",
                    "finalRestored", "reducedMotionHide", "reducedMotionRestore")
        if not gesture["windows"] or not all(gesture.get(k) for k in expected):
            bad.append(f"{variant}: TUF desktop gesture did not settle cleanly: {gesture}")
        if gesture["animationsEnabled"] and gesture["transitionCount"] != gesture["windows"]:
            bad.append(f"{variant}: TUF desktop gesture did not start compositor transitions: {gesture}")
        if gesture["actorsDuring"] != gesture["actorsBefore"]:
            bad.append(f"{variant}: TUF desktop gesture added actors: {gesture}")
    drag = m.get("tufGestureDrag")
    if drag:
        expected = ("beginPropagates", "downOwned", "desktopTracks", "reverses", "cancelRestores", "nativeReleased",
                    "hidden", "downStaysHidden", "upOwned", "sameReturnPath", "returnReverses", "cancelReturn",
                    "returned", "focusRestored",
                    "sameActors", "workspaceIsolated", "appTracks", "appSwitched",
                    "overviewSettled", "nativeUpSettled")
        if not all(drag.get(key) for key in expected):
            bad.append(f"{variant}: interactive gesture behavior failed: {drag}")
        if drag.get("media") != ["volume-up", "volume-up", "volume-down", "play-pause"]:
            bad.append(f"{variant}: unexpected media gesture dispatch: {drag.get('media')}")
        if len(drag["previews"]) < 2 or drag["overlap"]:
            bad.append(f"{variant}: settled overview previews overlap or are missing: {drag['previews']}")
    o = m.get("profileOsd")
    if o:
        if o["shownAtStart"] != 0:
            bad.append(f"{variant}: profile OSD shown {o['shownAtStart']}x at startup (want 0)")
        if o["duringBurst"]["shown"] != 0:
            bad.append(f"{variant}: profile OSD shown during a burst, before the 300 ms settle")
        a = o["afterBurst"]
        if a["shown"] != 1 or not (a["osd"] or {}).get("visible") or a["osd"]["label"] != "Performance":
            bad.append(f"{variant}: three quick profile changes did not give one 'Performance' OSD: {a}")
        s = o["single"]
        if s["shown"] != 2 or (s["osd"] or {}).get("label") != "Quiet":
            bad.append(f"{variant}: single change to Quiet not shown: {s}")
    c = m.get("colorScheme")
    if c:
        want = {"dark": ("Bordeaux", "Yaru-dark"), "light": ("Merlot-Day", "Yaru"), "noir": ("Oxblood-Noir", "Yaru-dark")}
        for step, (theme, gtk) in want.items():
            got = c[step]
            if (got["userTheme"], got["gtkTheme"], got["gtk4"], got["gtk3"]) != (theme, gtk, theme, theme):
                bad.append(f"{variant}: color-scheme {step}: want {theme}/{gtk}, got {got}")
            if not (got["stylesheet"] or "").endswith(f"/{theme}/gnome-shell/gnome-shell.css"):
                bad.append(f"{variant}: color-scheme {step}: shell stylesheet {got['stylesheet']}")
        if c["light"]["appliesForBurst"] != 1:
            bad.append(f"{variant}: three quick Dark Style toggles applied {c['light']['appliesForBurst']}x (want 1)")
        if c["restored"]["userTheme"] != c["start"]["userTheme"]:
            bad.append(f"{variant}: theme not restored after the color-scheme scene: {c['restored']}")
    f = m.get("focusKeys")
    if f:
        if f["grabbed"] != ["<Control>F9", "<Control>F10", "<Control>F11"]:
            bad.append(f"{variant}: focus-keys grabbed {f['grabbed']}")
        if not (f["raised"]["focus"] or "").lower().endswith("calculator") or f["raised"]["workspace"] != 1:
            bad.append(f"{variant}: Ctrl+F9 did not raise Calculator on workspace 2: {f['before']} -> {f['raised']}")
        if f["again"] != f["raised"]:
            bad.append(f"{variant}: second Ctrl+F9 moved focus: {f['again']}")
        L = f["launched"]
        if not L["window"] or "characters" not in (L["focus"] or "").lower():
            bad.append(f"{variant}: Ctrl+F10 did not start and focus Characters: {L}")
        if any("ready" in (n or "").lower() for n in L.get("notifications") or []):
            bad.append(f"{variant}: an 'is ready' notification appeared: {L['notifications']}")
        if (f["missing"] or {}).get("label") != "not-installed is not installed":
            bad.append(f"{variant}: missing app gave no OSD: {f['missing']}")
        if not f["disabled"]["coreGone"] or any(v not in (0, None) for v in f["disabled"]["allowed"]):
            bad.append(f"{variant}: focus-keys disable left bindings allowed: {f['disabled']}")
        if f["pressWhileDisabled"]["focus"] == f["raised"]["focus"]:
            bad.append(f"{variant}: Ctrl+F9 still worked with focus-keys disabled")
        pr = f.get("prefs") or {}
        titles = [r.get("title") for r in pr.get("rows", [])]
        if not pr.get("ok") or not pr.get("window") or "Calculator" not in titles:
            bad.append(f"{variant}: Focus Keys preferences did not open with the shortcut list: "
                       f"{pr.get('error') or titles}")
        if f["reenabled"]["state"] != 1 or len(f["reenabled"]["grabbed"] or []) != 3:
            bad.append(f"{variant}: focus-keys did not come back after re-enable: {f['reenabled']}")
    return bad


def backdrop_sample(pixels, bg0, box):
    """Summarise RGB samples without requiring an image library."""
    import tokenlib as tl

    pixels = list(pixels)
    if not pixels:
        raise ValueError("backdrop sample is empty")
    mean = [sum(pixel[c] for pixel in pixels) / len(pixels) for c in range(3)]
    distance = sum((channel - reference) ** 2 for channel, reference in zip(mean, bg0)) ** 0.5
    luminance = sum(tl.luminance(pixel) for pixel in pixels) / len(pixels)
    return {"sampleBox": list(box), "meanRgb": mean, "meanLuminance": luminance,
            "bg0Distance": distance}


def compare_backdrops(rendered, wallpaper):
    """Keep encoded-sRGB intensity and linear WCAG luminance ratios distinct."""
    intensity = sum(wallpaper["meanRgb"])
    luminance = wallpaper["meanLuminance"]
    return {"wallpaperMeanRgb": wallpaper["meanRgb"],
            "wallpaperMeanLuminance": luminance,
            "srgbIntensityRatio": sum(rendered["meanRgb"]) / intensity if intensity else None,
            "luminanceRatio": rendered["meanLuminance"] / luminance if luminance else None}


def measure_backdrop(image, bg0, wallpaper=None):
    """Sample the empty right margin, outside the dock, search and app tiles.

    Match the wallpaper to GNOME's centred zoom before sampling the same patch.
    This excludes UI pixels and prevents differing image sizes from changing the
    meaning of the intensity and luminance ratios.
    """
    w, h = image.size
    box = (int(w * 0.94), int(h * 0.45), int(w * 0.98), int(h * 0.75))
    measured = backdrop_sample(_image_rgb_pixels(image.convert("RGB").crop(box)), bg0, box)
    if wallpaper is not None:
        from PIL import Image, ImageOps

        reference = ImageOps.fit(wallpaper.convert("RGB"), image.size, method=Image.Resampling.LANCZOS)
        reference = backdrop_sample(_image_rgb_pixels(reference.crop(box)), bg0, box)
        measured.update(compare_backdrops(measured, reference))
    return measured


def check_overview_backdrops(variant, out, metrics):
    """Measure rendered dim and keep wallpaper from becoming an opaque fallback."""
    scenes = [scene for scene in metrics.get("scenes", []) if scene["name"] in ("overview", "app-grid")]
    if not scenes:
        return [], []

    from PIL import Image
    from build import OVERVIEW_EFFECTIVE_SRGB_DIM_REFERENCE
    import tokenlib as tl

    bad, notes = [], []
    bg0 = tl.parse_color(tl.variant_tokens(tl.load(), variant)["bg-0"])[:3]
    for scene in scenes:
        path = out / f"{scene['name']}.png"
        if not path.is_file():
            bad.append(f"{variant}: {scene['name']}: no screenshot for backdrop measurement")
            continue
        with Image.open(path) as image, Image.open(ROOT / "wallpapers" / f"{variant}.jpg") as wallpaper:
            value = measure_backdrop(image, bg0, wallpaper)
        value["historicalSrgbDimReference"] = OVERVIEW_EFFECTIVE_SRGB_DIM_REFERENCE
        scene["backdrop"] = value
        notes.append(f"{variant}: {scene['name']} backdrop mean RGB {value['meanRgb']}, "
                     f"distance from bg-0 {value['bg0Distance']:.1f}; "
                     f"sRGB intensity / wallpaper {value['srgbIntensityRatio']}, "
                     f"linear luminance / wallpaper {value['luminanceRatio']} "
                     f"(historical Merlot-Day sRGB reference {OVERVIEW_EFFECTIVE_SRGB_DIM_REFERENCE})")
        # Allow rounding and screenshot encoding noise, but never a flat bg-0 fill.
        if value["bg0Distance"] <= 5:
            bad.append(f"{variant}: {scene['name']}: backdrop is the flat bg-0 fallback")
        if value["srgbIntensityRatio"] is not None and value["srgbIntensityRatio"] > 1.0:
            bad.append(
                f"{variant}: {scene['name']}: backdrop brightened above wallpaper "
                f"({value['srgbIntensityRatio']:.2f}x; check blur-my-shell pipeline-auto-mode)"
            )
    return bad, notes


def _quantile(sorted_vals, q):
    if not sorted_vals:
        raise ValueError("quantile of empty sequence")
    idx = min(len(sorted_vals) - 1, max(0, int(round(q * (len(sorted_vals) - 1)))))
    return sorted_vals[idx]


def _wcag_luminance(rgb):
    def lin(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])


def contrast_ratio_from_luminance(l1, l2):
    hi, lo = (l1, l2) if l1 >= l2 else (l2, l1)
    return (hi + 0.05) / (lo + 0.05)


def analyze_active_pill_pixels(pixels):
    """Measure red chroma saturation inside an active top-bar .panel-button pill."""
    pixels = list(pixels)
    if not pixels:
        raise ValueError("active pill sample is empty")
    n = len(pixels)
    r_sum = g_sum = b_sum = 0.0
    red_hits = 0
    excess_sum = 0.0
    max_chroma = 0
    for r, g, b in pixels:
        r_sum += r
        g_sum += g
        b_sum += b
        if r >= 100 and (r - g) >= 50 and (r - b) >= 35:
            red_hits += 1
        excess = r - max(g, b)
        if excess > 0:
            excess_sum += excess
        chroma = max(r, g, b) - min(r, g, b)
        if chroma > max_chroma:
            max_chroma = chroma
    return {
        "count": n,
        "meanRgb": [r_sum / n, g_sum / n, b_sum / n],
        "highChromaRedFraction": red_hits / n,
        "meanRedExcess": excess_sum / n,
        "maxChroma": max_chroma,
    }


def check_active_panel_button_geometry(variant, scene_name, panel_box, button_box, island_box=None):
    """Ensure active top-bar pill stays compact and vertically contained inside #panel."""
    bad = []
    if not panel_box or panel_box.get("w", 0) <= 0 or panel_box.get("h", 0) <= 0:
        return [f"{variant}: {scene_name}: missing or empty #panel box ({panel_box})"]
    if not button_box or button_box.get("w", 0) <= 0 or button_box.get("h", 0) <= 0:
        return [f"{variant}: {scene_name}: missing or empty active .panel-button box ({button_box})"]
    py, ph = panel_box["y"], panel_box["h"]
    by, bh = button_box["y"], button_box["h"]
    if by < py or by + bh > py + ph:
        bad.append(f"{variant}: {scene_name}: active .panel-button ({by}..{by + bh}) escapes #panel ({py}..{py + ph})")
    ratio = bh / ph
    if bh >= ph or ratio > 0.80:
        bad.append(f"{variant}: {scene_name}: active .panel-button height {bh}px is not compact inside {ph}px #panel (ratio {ratio:.2f})")
    if island_box and island_box.get("h", 0) > 0:
        iy, ih = island_box["y"], island_box["h"]
        if bh > ih or by < iy or by + bh > iy + ih:
            bad.append(f"{variant}: {scene_name}: active .panel-button ({by}..{by + bh}) escapes island ({iy}..{iy + ih})")
    return bad


def analyze_frame_pixels(pixels):
    """Detect clipped pure-black/white frames or flat unrendered surfaces."""
    pixels = list(pixels)
    if not pixels:
        raise ValueError("frame sample is empty")
    n = len(pixels)
    lumas = []
    pure_black = 0
    pure_white = 0
    for r, g, b in pixels:
        lumas.append(_wcag_luminance((r, g, b)))
        if r <= 2 and g <= 2 and b <= 2:
            pure_black += 1
        if r >= 253 and g >= 253 and b >= 253:
            pure_white += 1
    min_l = min(lumas)
    max_l = max(lumas)
    return {
        "count": n,
        "minLuma": min_l,
        "maxLuma": max_l,
        "lumaRange": max_l - min_l,
        "meanLuma": sum(lumas) / n,
        "pureBlackFraction": pure_black / n,
        "pureWhiteFraction": pure_white / n,
    }


def analyze_popover_contrast(pixels):
    """Estimate foreground/background WCAG contrast inside an open popover."""
    pixels = list(pixels)
    if not pixels:
        raise ValueError("popover sample is empty")
    lumas = sorted(_wcag_luminance(p) for p in pixels)
    p005 = _quantile(lumas, 0.005)
    p50 = _quantile(lumas, 0.50)
    p995 = _quantile(lumas, 0.995)
    best = max(contrast_ratio_from_luminance(p50, p005), contrast_ratio_from_luminance(p50, p995))
    return {
        "count": len(lumas),
        "p02Luma": p005,
        "p50Luma": p50,
        "p98Luma": p995,
        "bestContrast": best,
    }


BENIGN_LOG_PATTERNS = (
    "clutter_input_focus_set_cursor_location",
    "clutter_input_focus_set_surrounding",
    "[focus-keys] bogus is invalid or already taken",
    "[focus-keys] not-installed.desktop is not installed",
)


def scan_shell_log(log_text):
    """Return offending error/warning lines from GNOME Shell stdout/stderr."""
    offending = []
    ext_tokens = ("gnome-shell.css", "st-warning", "bordeaux", "focus-keys", "tuf-control", "bordeaux-qa")
    sev_tokens = ("error", "warning", "critical", "exception", "failed", "syntaxerror", "typeerror", "referenceerror")
    shader_tokens = ("glsl", "shader", "uniform", "cogl", "pipeline")
    shader_err_tokens = ("error", "warning", "critical", "fail", "invalid", "unknown", "compile", "link", "undeclared", "syntax")
    fatal_tokens = (
        "gjs-critical",
        "clutter-critical",
        "cogl-critical",
        "cogl-warning",
        "can't update stage views",
        "tried to allocate a size of -",
        "has been already disposed",
    )
    js_scope_tokens = ("bordeaux", "focus-keys", "tuf-control", "shader", "uniform", "liquid", "motion", "extension.js", "prefs.js")
    for line in log_text.splitlines():
        low = line.lower()
        if any(pat in low for pat in BENIGN_LOG_PATTERNS):
            continue
        is_ext_err = any(t in low for t in ext_tokens) and any(s in low for s in sev_tokens)
        is_fatal = any(f in low for f in fatal_tokens)
        is_shader_err = any(t in low for t in shader_tokens) and any(e in low for e in shader_err_tokens)
        is_js_err = "js error" in low and any(t in low for t in js_scope_tokens)
        if is_ext_err or is_fatal or is_shader_err or is_js_err:
            offending.append(line.strip()[:200])
    return offending


def _image_rgb_pixels(img):
    return img.get_flattened_data() if hasattr(img, "get_flattened_data") else img.getdata()


def _clamp_box(box, width, height, inset=0):
    x1 = max(0, int(box["x"]) + inset)
    y1 = max(0, int(box["y"]) + inset)
    x2 = min(width, int(box["x"] + box["w"]) - inset)
    y2 = min(height, int(box["y"] + box["h"]) - inset)
    if x2 <= x1 or y2 <= y1:
        x1 = max(0, int(box["x"]))
        y1 = max(0, int(box["y"]))
        x2 = min(width, int(box["x"] + box["w"]))
        y2 = min(height, int(box["y"] + box["h"]))
    return (x1, y1, x2, y2)


def _active_button_targets(metrics):
    """Build scene -> active button geometry dict from metrics (with legacy fallback)."""
    targets = dict(metrics.get("activeButtons") or {})
    panel = metrics.get("panel") or {}
    boxes = panel.get("boxes") or {}
    panel_h = panel.get("height")
    if panel_h and "quick-settings" not in targets and boxes.get("right"):
        right_btn = boxes["right"][-1].get("box")
        if right_btn:
            targets["quick-settings"] = {
                "panelBox": {"x": 0, "y": 0, "w": right_btn["x"] + right_btn["w"] + 32, "h": panel_h},
                "buttonBox": right_btn,
            }
    if panel_h and "calendar" not in targets and boxes.get("center"):
        clock_entry = next((b for b in boxes["center"] if "clock-display" in b.get("cls", "")), boxes["center"][0])
        if clock_entry.get("box"):
            targets["calendar"] = {
                "panelBox": {"x": 0, "y": 0, "w": clock_entry["box"]["x"] + clock_entry["box"]["w"] + 32, "h": panel_h},
                "buttonBox": clock_entry["box"],
            }
    return targets


def check_top_bar_active_buttons(variant, out, metrics):
    """Verify active top-bar pill height and guard against opaque high-chroma red blobs."""
    bad, notes = [], []
    targets = _active_button_targets(metrics)
    for scene_name, info in sorted(targets.items()):
        if not info:
            continue
        pbox = info.get("panelBox")
        bbox = info.get("buttonBox")
        ibox = info.get("islandBox")
        bad += check_active_panel_button_geometry(variant, scene_name, pbox, bbox, ibox)
        png = out / f"{scene_name}.png"
        if not png.is_file() or not bbox or bbox.get("w", 0) <= 0 or bbox.get("h", 0) <= 0:
            continue
        from PIL import Image

        with Image.open(png) as image:
            rgb = image.convert("RGB")
            inset = 1 if bbox["w"] > 6 and bbox["h"] > 6 else 0
            crop_box = _clamp_box(bbox, rgb.width, rgb.height, inset=inset)
            if crop_box[2] <= crop_box[0] or crop_box[3] <= crop_box[1]:
                bad.append(f"{variant}: {scene_name}: active button crop {bbox} outside {rgb.size} frame")
                continue
            stats = analyze_active_pill_pixels(_image_rgb_pixels(rgb.crop(crop_box)))
        if stats["highChromaRedFraction"] > 0.25 or stats["meanRedExcess"] > 42.0:
            bad.append(
                f"{variant}: {scene_name}: active .panel-button shows harsh high-chroma red pill "
                f"(redFraction={stats['highChromaRedFraction']:.2f}, redExcess={stats['meanRedExcess']:.1f}, "
                f"meanRgb={[round(c) for c in stats['meanRgb']]})"
            )
        notes.append(
            f"{variant}: {scene_name} active pill h={bbox['h']}/{pbox['h'] if pbox else '?'}px "
            f"redFraction={stats['highChromaRedFraction']:.2f} redExcess={stats['meanRedExcess']:.1f}"
        )
    return bad, notes


def analyze_dock_slab_pixels(slab_pixels, wallpaper_pixels):
    """Compare rendered dock slab pixels against the fitted wallpaper beneath."""
    pairs = list(zip(slab_pixels, wallpaper_pixels))
    if not pairs:
        return {"count": 0, "meanRgbDistance": 0.0, "opaqueFraction": 0.0}
    n = len(pairs)
    dist_sum = 0.0
    hits = 0
    for a, b in pairs:
        dist = ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) ** 0.5
        dist_sum += dist
        if dist >= 8.0:
            hits += 1
    return {
        "count": n,
        "meanRgbDistance": dist_sum / n,
        "opaqueFraction": hits / n,
    }


def check_dock_autohide_slab(variant, out, metrics):
    """Verify the autohide dock glass pill survives an offscreen-FBO rebuild."""
    autohide = metrics.get("dockAutohideSlab")
    if autohide is None:
        return [], []
    bad, notes = [], []
    if not autohide.get("offMonitor"):
        bad.append(f"{variant}: dock autohide slab test did not hide dock off-monitor: {autohide.get('hiddenBg')}")
    if not autohide.get("hasLiquidHost"):
        bad.append(f"{variant}: dock autohide slab lacks bordeaux-liquid-host class")
    if not autohide.get("hasLiquidSlab"):
        bad.append(f"{variant}: dock autohide slab lacks SlabLiquidEffect attachment")
    if not autohide.get("dashOffscreenRedirect"):
        bad.append(f"{variant}: dock #dash is not using OffscreenRedirect.ALWAYS")
    bg = autohide.get("revealedBg")
    if not bg or bg.get("x", -1) < 0 or bg.get("w", 0) <= 0 or bg.get("h", 0) <= 0:
        bad.append(f"{variant}: dock autohide slab revealedBg invalid: {bg}")
        return bad, notes
    shot = out / "dock-autohide-reveal.png"
    wp_path = ROOT / "wallpapers" / f"{variant}.jpg"
    if not shot.is_file():
        bad.append(f"{variant}: dock-autohide-reveal.png missing")
        return bad, notes
    if not wp_path.is_file():
        bad.append(f"{variant}: wallpaper missing for dock autohide check: {wp_path.name}")
        return bad, notes

    from PIL import Image, ImageOps

    with Image.open(shot) as image, Image.open(wp_path) as wallpaper:
        rgb = image.convert("RGB")
        ref = ImageOps.fit(wallpaper.convert("RGB"), rgb.size, method=Image.Resampling.LANCZOS)
        x_inset = 2
        y_inset = min(24, bg["h"] // 10)
        x1 = max(0, int(bg["x"]) + x_inset)
        y1 = max(0, int(bg["y"]) + y_inset)
        x2 = min(rgb.width, int(bg["x"] + bg["w"]) - x_inset)
        y2 = min(rgb.height, int(bg["y"] + bg["h"]) - y_inset)
        icon_boxes = [
            (r["x"] - 2, r["y"] - 2, r["x"] + r["w"] + 2, r["y"] + r["h"] + 2)
            for r in (autohide.get("icons") or [])
            if r and r.get("w", 0) > 0 and r.get("h", 0) > 0
        ]
        slab_px = []
        wp_px = []
        dp = rgb.load()
        wp = ref.load()
        for y in range(y1, y2):
            for x in range(x1, x2):
                if any(ix1 <= x < ix2 and iy1 <= y < iy2 for ix1, iy1, ix2, iy2 in icon_boxes):
                    continue
                slab_px.append(dp[x, y])
                wp_px.append(wp[x, y])
    stats = analyze_dock_slab_pixels(slab_px, wp_px)
    autohide["pixelStats"] = stats
    if stats["count"] < 50:
        bad.append(f"{variant}: dock autohide slab sample too small (n={stats['count']})")
    elif stats["meanRgbDistance"] < 10.0 or stats["opaqueFraction"] < 0.75:
        bad.append(
            f"{variant}: dock autohide liquid pill disappeared after offscreen-FBO rebuild "
            f"(meanRgbDist={stats['meanRgbDistance']:.1f}, opaqueFrac={stats['opaqueFraction']:.2f}, "
            f"n={stats['count']})"
        )
    notes.append(
        f"{variant}: dock autohide slab meanRgbDist={stats['meanRgbDistance']:.1f} "
        f"opaqueFrac={stats['opaqueFraction']:.2f} (n={stats['count']})"
    )
    return bad, notes


def analyze_menu_dock_occlusion(overlap_pixels, clean_pixels):
    """Compare poured menu glass pixels over the dock against clean glass beside it."""
    overlap = list(overlap_pixels)
    clean = list(clean_pixels)
    if not overlap or not clean:
        return {
            "count": 0,
            "cleanCount": len(clean),
            "cleanMedianRgb": None,
            "meanRgbDist": 0.0,
            "p98RgbDist": 0.0,
            "bleedFraction": 0.0,
            "overlapLumaRange": 0.0,
        }
    clean_median = [int(round(_quantile(sorted(p[c] for p in clean), 0.50))) for c in range(3)]
    mr, mg, mb = clean_median
    dists = []
    lumas = []
    bleed_hits = 0
    for r, g, b in overlap:
        dist = ((r - mr) ** 2 + (g - mg) ** 2 + (b - mb) ** 2) ** 0.5
        dists.append(dist)
        if dist >= 28.0:
            bleed_hits += 1
        lumas.append(_wcag_luminance((r, g, b)))
    dists.sort()
    lumas.sort()
    n = len(overlap)
    return {
        "count": n,
        "cleanCount": len(clean),
        "cleanMedianRgb": clean_median,
        "meanRgbDist": sum(dists) / n,
        "p98RgbDist": _quantile(dists, 0.98),
        "bleedFraction": bleed_hits / n,
        "overlapLumaRange": _quantile(lumas, 0.98) - _quantile(lumas, 0.02),
    }


def check_left_menu_dock_stacking(variant, out, metrics):
    """Verify a poured left panel menu occludes Ubuntu Dock without z-order sandwich."""
    info = metrics.get("leftMenuDock")
    if info is None:
        return [], []
    bad, notes = [], []
    if not info.get("overviewVisible"):
        bad.append(f"{variant}: left-menu-dock overview was not visible")
    if not info.get("dockVisible"):
        bad.append(f"{variant}: left-menu-dock dock was not visible: {info.get('dockBg')}")
    if not info.get("bpLiquid"):
        bad.append(f"{variant}: left-menu-dock BoxPointer lacks bordeaux-liquid-menu class")
    if not info.get("hasLiquidHost"):
        bad.append(f"{variant}: left-menu-dock box lacks bordeaux-liquid-host class")
    if (info.get("overlappedIconCount") or 0) < 2:
        bad.append(f"{variant}: left-menu-dock overlaps only {info.get('overlappedIconCount')} dock icons (< 2)")

    overlap_box = info.get("overlapBox")
    clean_box = info.get("cleanBox")
    if not overlap_box or overlap_box.get("w", 0) < 24 or overlap_box.get("h", 0) < 120:
        bad.append(f"{variant}: left-menu-dock overlapBox too small or missing: {overlap_box}")
    if not clean_box or clean_box.get("w", 0) < 24 or clean_box.get("h", 0) < 120:
        bad.append(f"{variant}: left-menu-dock cleanBox too small or missing: {clean_box}")

    before = info.get("beforeOpen") or {}
    if not before:
        bad.append(f"{variant}: left-menu-dock missing beforeOpen uiGroup indices")
    else:
        bp, bd = before.get("panelIdx", -1), before.get("dockIdx", -1)
        if not (bp >= 0 and bd >= 0 and bp < bd):
            bad.append(f"{variant}: left-menu-dock unexpected pre-open order: panelBox ({bp}) vs dock ({bd})")

    opened = info.get("whileOpen") or {}
    od = opened.get("dockIdx", -1)
    op = opened.get("panelIdx", -1)
    om = opened.get("menuIdx", -1)
    ot = opened.get("topWindowGroupIdx", -1)
    if od < 0 or op < 0 or om < 0:
        bad.append(f"{variant}: left-menu-dock missing whileOpen uiGroup indices: {opened}")
    else:
        if not (od < op):
            bad.append(f"{variant}: left-menu-dock z-order sandwich while open: panelBox ({op}) <= dock ({od})")
        if not (op < om):
            bad.append(f"{variant}: left-menu-dock panelBox ({op}) painted above menu.actor ({om})")
        if ot < 0 or not (op < ot):
            bad.append(f"{variant}: left-menu-dock panelBox ({op}) not below top_window_group ({ot})")
        for key in ("modalDialogGroupIdx", "screenshotUIGroupIdx", "keyboardBoxIdx"):
            idx = opened.get(key, -1)
            if idx >= 0 and not (op < idx):
                bad.append(f"{variant}: left-menu-dock panelBox ({op}) not below {key} ({idx})")

    mid = info.get("midPourChrome") or {}
    if not mid:
        bad.append(f"{variant}: left-menu-dock missing midPourChrome uiGroup indices")
    else:
        md = mid.get("dockIdx", -1)
        me = mid.get("extraIdx", -1)
        mp = mid.get("panelIdx", -1)
        mm = mid.get("menuIdx", -1)
        mt = mid.get("topWindowGroupIdx", -1)
        if not (md >= 0 and me >= 0 and mp > md and mp > me and mp < mm and (mt < 0 or mp < mt)):
            bad.append(f"{variant}: left-menu-dock mid-pour chrome broke stacking: {mid}")
        for key in ("modalDialogGroupIdx", "screenshotUIGroupIdx", "keyboardBoxIdx"):
            idx = mid.get(key, -1)
            if idx >= 0 and not (mp < idx):
                bad.append(f"{variant}: left-menu-dock mid-pour panelBox ({mp}) not below {key} ({idx})")

    after = info.get("afterClose") or {}
    ap, ad = after.get("panelIdx", -1), after.get("dockIdx", -1)
    if not (ap >= 0 and ad >= 0 and ap < ad):
        bad.append(f"{variant}: left-menu-dock failed to restore panelBox ({ap}) below dock ({ad}) after close")
    if info.get("panelRaisedAfterClose"):
        bad.append(f"{variant}: left-menu-dock left _panelRaised=true after close")

    shot = out / "left-menu-dock.png"
    stats = None
    if (overlap_box and clean_box and
            overlap_box.get("w", 0) >= 24 and overlap_box.get("h", 0) >= 120 and
            clean_box.get("w", 0) >= 24 and clean_box.get("h", 0) >= 120):
        if not shot.is_file():
            bad.append(f"{variant}: left-menu-dock.png missing")
        else:
            from PIL import Image

            with Image.open(shot) as image:
                rgb = image.convert("RGB")
                ov_crop = _clamp_box(overlap_box, rgb.width, rgb.height, inset=0)
                cl_crop = _clamp_box(clean_box, rgb.width, rgb.height, inset=0)
                stats = analyze_menu_dock_occlusion(
                    _image_rgb_pixels(rgb.crop(ov_crop)),
                    _image_rgb_pixels(rgb.crop(cl_crop)),
                )
            info["pixelStats"] = stats
            if stats["count"] < 200:
                bad.append(f"{variant}: left-menu-dock occlusion sample too small (n={stats['count']})")
            elif (stats["bleedFraction"] > 0.02 or stats["meanRgbDist"] > 15.0 or
                  stats["p98RgbDist"] > 30.0 or stats["overlapLumaRange"] > 0.08):
                bad.append(
                    f"{variant}: left-menu-dock dock icons bleed through poured menu glass "
                    f"(bleedFrac={stats['bleedFraction']:.3f}, meanRgbDist={stats['meanRgbDist']:.1f}, "
                    f"p98RgbDist={stats['p98RgbDist']:.1f}, lumaRange={stats['overlapLumaRange']:.3f}, "
                    f"cleanMedian={stats['cleanMedianRgb']}, n={stats['count']})"
                )

    note = (
        f"{variant}: left-menu-dock order "
        f"before(p={before.get('panelIdx')},d={before.get('dockIdx')}) "
        f"open(d={od},p={op},m={om},t={ot}) "
        f"close(p={ap},d={ad})"
    )
    if stats:
        note += (
            f" bleedFrac={stats['bleedFraction']:.3f} meanRgbDist={stats['meanRgbDist']:.1f} "
            f"p98RgbDist={stats['p98RgbDist']:.1f} lumaRange={stats['overlapLumaRange']:.3f}"
        )
    notes.append(note)
    return bad, notes


def check_pixel_sanity(variant, out, metrics):
    """Check captured PNG frames and popovers for clipping, blankness, and contrast."""
    bad, notes = [], []
    scenes = metrics.get("scenes") or []
    if not scenes:
        return bad, notes

    from PIL import Image

    osd_metrics = metrics.get("osd") or {}
    nb_metrics = metrics.get("notificationBanner") or {}
    dock_hover = metrics.get("dockHover") or {}
    dock_autohide = metrics.get("dockAutohideSlab") or {}

    for scene in scenes:
        name = scene.get("name")
        if not name:
            continue
        path = out / f"{name}.png"
        if not path.is_file() or path.stat().st_size == 0:
            bad.append(f"{variant}: {name}: missing or empty screenshot {path.name}")
            continue
        with Image.open(path) as image:
            rgb = image.convert("RGB")
            sample_w = min(rgb.width, 480)
            sample_h = min(rgb.height, 300)
            thumb = rgb.resize((sample_w, sample_h), Image.Resampling.NEAREST)
            frame_stats = analyze_frame_pixels(_image_rgb_pixels(thumb))
            if frame_stats["pureBlackFraction"] >= 0.98:
                bad.append(f"{variant}: {name}: pure-black clipped frame ({frame_stats['pureBlackFraction']:.2%})")
            elif frame_stats["pureWhiteFraction"] >= 0.98:
                bad.append(f"{variant}: {name}: pure-white clipped frame ({frame_stats['pureWhiteFraction']:.2%})")
            elif frame_stats["lumaRange"] < 0.02:
                bad.append(f"{variant}: {name}: flat/unrendered frame (lumaRange={frame_stats['lumaRange']:.4f})")

            surface_box = scene.get("box")
            if name == "dock-hover" and dock_hover.get("background"):
                surface_box = dock_hover["background"]
            elif name == "dock-autohide-reveal" and dock_autohide.get("revealedBg"):
                surface_box = dock_autohide["revealedBg"]
            elif name == "osd-volume" and osd_metrics.get("volume", {}).get("box"):
                surface_box = osd_metrics["volume"]["box"]
            elif name == "osd-brightness" and osd_metrics.get("brightness", {}).get("box"):
                surface_box = osd_metrics["brightness"]["box"]
            elif name == "notification-banner" and nb_metrics.get("box"):
                surface_box = nb_metrics["box"]

            check_surface_names = {
                "quick-settings", "calendar", "calendar-joined", "scheme-dark", "scheme-light",
                "dock-hover", "dock-autohide-reveal", "osd-volume", "osd-brightness", "notification-banner",
                "alt-tab", "end-session", "run-dialog", "lock", "unlock",
            }
            if surface_box and (name in check_surface_names or name.startswith("qs-")):
                if surface_box.get("w", 0) <= 0 or surface_box.get("h", 0) <= 0:
                    bad.append(f"{variant}: {name}: surface box has zero size ({surface_box})")
                    continue
                inset = min(8, surface_box["w"] // 10, surface_box["h"] // 10)
                crop_box = _clamp_box(surface_box, rgb.width, rgb.height, inset=inset)
                if crop_box[2] <= crop_box[0] or crop_box[3] <= crop_box[1]:
                    bad.append(f"{variant}: {name}: surface box {surface_box} outside {rgb.size}")
                    continue
                crop_pixels = list(_image_rgb_pixels(rgb.crop(crop_box)))
                surf_stats = analyze_frame_pixels(crop_pixels)
                if surf_stats["pureBlackFraction"] >= 0.98 or surf_stats["pureWhiteFraction"] >= 0.98:
                    bad.append(f"{variant}: {name}: clipped blank surface inside {surface_box}")
                elif surf_stats["lumaRange"] < 0.02:
                    bad.append(f"{variant}: {name}: flat unrendered surface inside {surface_box}")
                if name in ("quick-settings", "calendar", "calendar-joined", "scheme-dark", "scheme-light"):
                    contrast_stats = analyze_popover_contrast(crop_pixels)
                    if contrast_stats["bestContrast"] < 4.5:
                        bad.append(
                            f"{variant}: {name}: unreadable popover contrast {contrast_stats['bestContrast']:.2f}:1 (< 4.5:1)"
                        )
                    notes.append(f"{variant}: {name} popover contrast {contrast_stats['bestContrast']:.2f}:1")
    return bad, notes


def check_edge_clearance(variant, m):
    """Verify dock margins, dock aura bounds, and top-bar island outer button clearances."""
    bad, notes = [], []
    d = m.get("dock")
    if d and d.get("margins"):
        mg = d["margins"]
        if min(mg.values()) < 14:
            bad.append(f"{variant}: dock edge margin too tight: {mg} (want >= 14px)")
        bg = d.get("background")
        if bg and d.get("aura"):
            min_aura_gap = None
            for idx, entry in enumerate(d["aura"]):
                if not entry or not entry.get("box"):
                    continue
                ab = entry["box"]
                if None in (ab.get("x"), ab.get("y"), ab.get("w"), ab.get("h")):
                    continue
                halo = entry.get("haloPx") or 0
                gaps = {
                    "left": (ab["x"] - halo) - bg["x"],
                    "right": (bg["x"] + bg["w"]) - (ab["x"] + ab["w"] + halo),
                    "top": (ab["y"] - halo) - bg["y"],
                    "bottom": (bg["y"] + bg["h"]) - (ab["y"] + ab["h"] + halo),
                }
                worst = min(gaps.values())
                if min_aura_gap is None or worst < min_aura_gap:
                    min_aura_gap = worst
                if worst < 8:
                    bad.append(f"{variant}: dock aura[{idx}] clearance {worst}px inside rim (< 8px): {gaps}")
            if min_aura_gap is not None:
                notes.append(f"{variant}: dock min aura clearance={min_aura_gap}px margins={mg}")
    p = m.get("panel")
    if p and p.get("islands") and p.get("boxes"):
        panel_gaps = {}
        for side in ("left", "center", "right"):
            island = p["islands"].get(side)
            if not island or (island.get("w") or 0) <= 0:
                continue
            btns = [
                b["box"] for b in p["boxes"].get(side, [])
                if "panel-button" in b.get("cls", "")
                and b.get("box")
                and None not in (b["box"].get("x"), b["box"].get("y"), b["box"].get("w"), b["box"].get("h"))
                and b["box"]["w"] > 0 and b["box"]["h"] > 0
            ]
            if not btns:
                continue
            first = min(btns, key=lambda r: r["x"])
            last = max(btns, key=lambda r: r["x"] + r["w"])
            left_gap = first["x"] - island["x"]
            right_gap = (island["x"] + island["w"]) - (last["x"] + last["w"])
            panel_gaps[side] = (left_gap, right_gap)
            if left_gap < 11:
                bad.append(f"{variant}: panel {side} left edge button gap {left_gap}px (< 11px)")
            if right_gap < 11:
                bad.append(f"{variant}: panel {side} right edge button gap {right_gap}px (< 11px)")
        if panel_gaps:
            notes.append(f"{variant}: panel edge button gaps={panel_gaps}")
    return bad, notes


def check_calendar_layout(variant, m):
    """Verify scrollable notification gutter, slim scrollbar, indicator dot, and joined centering."""
    bad, notes = [], []
    cl = m.get("calLayout")
    if cl:
        cd = cl.get("centerDeltaPx")
        if cd is not None and abs(cd) > 2:
            bad.append(f"{variant}: calendar popover is {cd}px off _centerBox center")
        cards = cl.get("cardCount")
        if cards is not None and cards < 6:
            bad.append(f"{variant}: calendar notifications has only {cards} cards (< 6)")
        if "vscrollVisible" in cl and not cl.get("vscrollVisible"):
            bad.append(f"{variant}: calendar notification vertical scrollbar is not visible")
        vs = cl.get("vscroll")
        if vs and (vs.get("w") or 0) > 12:
            bad.append(f"{variant}: calendar vertical scrollbar is {vs.get('w')}px wide (> 12px)")
        overlap = cl.get("cardScrollbarOverlapPx")
        if overlap is not None and overlap > 0:
            bad.append(f"{variant}: notification card overlaps scrollbar by {overlap}px")
        min_gap = cl.get("minCardScrollbarGapPx")
        if min_gap is not None and min_gap < 4:
            bad.append(f"{variant}: notification card scrollbar gap is {min_gap}px (< 4px)")
        ctrl_ov = cl.get("controlsOverlapPx")
        if ctrl_ov is not None and ctrl_ov > 0:
            bad.append(f"{variant}: notification scroll view overlaps controls by {ctrl_ov}px")
        ind = cl.get("indicatorBox")
        if ind and ((ind.get("w") or 0) > 16 or (ind.get("h") or 0) > 16):
            bad.append(f"{variant}: messages indicator dot oversized: {ind.get('w')}x{ind.get('h')}px (> 16px)")
        notes.append(
            f"{variant}: calLayout cards={cards} vscroll={vs.get('w') if vs else None}px "
            f"gap={min_gap}px overlap={overlap}px ctrlOv={ctrl_ov}px centerDelta={cd}px ind={ind}"
        )
    jl = m.get("calJoinedLayout")
    if jl:
        if not jl.get("anchoredToCenter"):
            bad.append(f"{variant}: joined calendar popover is not anchored to _centerBox")
        jcd = jl.get("centerDeltaPx")
        if jcd is not None and abs(jcd) > 2:
            bad.append(f"{variant}: joined calendar popover is {jcd}px off _centerBox center")
        jclk = jl.get("clockDeltaPx")
        if jclk is not None and abs(jclk) < 40:
            bad.append(f"{variant}: joined calendar popover stayed near left-half clock (clockDelta={jclk}px)")
        jgap = jl.get("notchGap")
        if jgap is not None and not (10 <= jgap <= 14):
            bad.append(f"{variant}: joined calendar sits {jgap}px below center notch (want 10-14px)")
        jov = jl.get("cardScrollbarOverlapPx")
        if jov is not None and jov > 0:
            bad.append(f"{variant}: joined calendar card overlaps scrollbar by {jov}px")
        if "restoredAnchor" in jl and not jl.get("restoredAnchor"):
            bad.append(f"{variant}: calendar popover anchor did not restore to dateMenu after unjoin")
        rcd = jl.get("restoredCenterDeltaPx")
        if rcd is not None and abs(rcd) > 2:
            bad.append(f"{variant}: unjoined calendar popover is {rcd}px off _centerBox center after restore")
        notes.append(
            f"{variant}: calJoinedLayout centerDelta={jcd}px clockDelta={jclk}px "
            f"notchGap={jgap}px anchored={jl.get('anchoredToCenter')} restored={jl.get('restoredAnchor')}"
        )
    return bad, notes


def check_brightness_slider(variant, m):
    """Verify Quick Settings brightness slider drag, scroll, and hardware readouts."""
    bad, notes = [], []
    bs = m.get("qsBrightnessSlider")
    if bs is None:
        return bad, notes
    if not bs.get("found"):
        return [f"{variant}: brightness slider not found in Quick Settings"], notes
    if not bs.get("hasLabel"):
        bad.append(f"{variant}: brightness slider missing bordeaux-slider-value readout label")

    d42 = bs.get("drag42") or {}
    dur42 = d42.get("duringDragPct")
    rel42 = d42.get("afterReleasePct")
    prx42 = d42.get("afterReleaseProxy")
    lbl42 = d42.get("afterReleaseLabel")
    if dur42 not in (41, 42, 43):
        bad.append(f"{variant}: brightness drag42 landed at unexpected duringDragPct={dur42} (want 41..43)")
    elif rel42 != dur42 or prx42 != rel42 or lbl42 != f"{rel42}%":
        bad.append(
            f"{variant}: brightness drag42 snapped or mismatched on release: "
            f"during={dur42}% ({d42.get('duringDragLabel')}) -> "
            f"after={rel42}% proxy={prx42} label={lbl42!r}"
        )

    s40 = bs.get("scroll40") or {}
    if s40.get("pct") != 42 or s40.get("proxy") != 42 or s40.get("label") != "42%":
        bad.append(
            f"{variant}: brightness scroll40 jumped or mismatched: "
            f"pct={s40.get('pct')} proxy={s40.get('proxy')} label={s40.get('label')!r} (want 42/42/'42%')"
        )

    d49 = bs.get("drag49") or {}
    if (d49.get("duringDragPct") != 49 or d49.get("duringDragLabel") != "49%" or
            d49.get("afterReleasePct") != 49 or d49.get("afterReleaseProxy") != 49 or
            d49.get("afterReleaseLabel") != "49%"):
        bad.append(
            f"{variant}: brightness drag49 flicked or snapped: "
            f"during={d49.get('duringDragPct')}% ({d49.get('duringDragLabel')!r}) -> "
            f"after={d49.get('afterReleasePct')}% proxy={d49.get('afterReleaseProxy')} "
            f"label={d49.get('afterReleaseLabel')!r} (want 49/49/'49%')"
        )

    s49 = bs.get("scroll49") or {}
    if s49.get("pct") != 51 or s49.get("proxy") != 51 or s49.get("label") != "51%":
        bad.append(
            f"{variant}: brightness scroll49 jumped or froze label: "
            f"pct={s49.get('pct')} proxy={s49.get('proxy')} label={s49.get('label')!r} (want 51/51/'51%')"
        )

    ext44 = bs.get("external44") or {}
    if ext44.get("pct") != 44 or ext44.get("proxy") != 44 or ext44.get("label") != "45%":
        bad.append(
            f"{variant}: brightness external44 failed to snap hardware readout: "
            f"pct={ext44.get('pct')} proxy={ext44.get('proxy')} label={ext44.get('label')!r} (want 44/44/'45%')"
        )

    notes.append(
        f"{variant}: qsBrightnessSlider "
        f"drag42={dur42}->{rel42}%({lbl42}) "
        f"scroll40={s40.get('pct')}%({s40.get('label')}) "
        f"drag49={d49.get('duringDragPct')}->{d49.get('afterReleasePct')}%({d49.get('afterReleaseLabel')}) "
        f"scroll49={s49.get('pct')}%({s49.get('label')}) "
        f"ext44={ext44.get('pct')}%({ext44.get('label')})"
    )
    return bad, notes


def check(variant, out):
    """Returns a list of failures from metrics.json and shell.log."""
    bad, notes = [], []
    mfile = out / "metrics.json"
    if not mfile.is_file() or not (out / "DONE").is_file():
        return [f"{variant}: harness did not finish (metrics.json or DONE missing)"], notes
    m = json.loads(mfile.read_text())
    for e in m.get("errors", []):
        bad.append(f"{variant}: harness error: {e.splitlines()[0]}")
    for uuid, state in m.get("extensions", {}).items():
        if uuid in ENABLED and state != 1:
            bad.append(f"{variant}: extension {uuid} is in state {state}, not active")
    p = m.get("panel")
    if p:
        if p["clockPx"] < 15:
            bad.append(f"{variant}: top-bar clock is {p['clockPx']}px (< 15px)")
        if p["labels"]["minPx"] is not None and p["labels"]["minPx"] < 15:
            bad.append(f"{variant}: a top-bar label is {p['labels']['minPx']}px (< 15px)")
    d = m.get("dock")
    if d and d.get("margins"):
        mg = d["margins"]
        if max(mg.values()) - min(mg.values()) > 1:
            bad.append(f"{variant}: dock slab margins differ: {mg}")
        off = [abs(o) for o in d["centreOffsets"]]
        if max(off) > 1:
            bad.append(f"{variant}: dock icons not centred on the slab (offsets {d['centreOffsets']})")
        if d["radius"] < 8:
            bad.append(f"{variant}: dock slab radius {d['radius']} is not rounded")
    dnum = m.get("dockNumberOverlay")
    if dnum:
        if (dnum.get("count") or 0) < 2:
            bad.append(f"{variant}: dock number overlay rendered only {dnum.get('count')} badges (< 2)")
        if (dnum.get("maxWidth") or 0) > 28 or (dnum.get("maxHeight") or 0) > 28:
            bad.append(
                f"{variant}: dock number overlay oversized: maxWidth={dnum.get('maxWidth')}px, "
                f"maxHeight={dnum.get('maxHeight')}px (> 28px)"
            )
        if (dnum.get("overflowPx") or 0) > 0:
            bad.append(f"{variant}: dock number overlay overflows dock slab by {dnum.get('overflowPx')}px")
        notes.append(
            f"{variant}: dock number badges count={dnum.get('count')} "
            f"max={dnum.get('maxWidth')}x{dnum.get('maxHeight')} overflow={dnum.get('overflowPx')}px"
        )
    rebase = m.get("dockRebaseRecovery")
    if rebase is not None:
        if (not rebase.get("rebuilt") or not rebase.get("hasLiquidHost") or
                not rebase.get("hasLiquidSlab") or not rebase.get("hasDashHook") or
                (rebase.get("iconAuraCount") or 0) <= 0):
            bad.append(f"{variant}: dock did not recover aura/liquid slab after rebase: {rebase}")
        notes.append(
            f"{variant}: dock rebase recovery rebuilt={rebase.get('rebuilt')} "
            f"slab={rebase.get('hasLiquidSlab')} icons={rebase.get('iconAuraCount')}"
        )
    align = m.get("overviewSearchAlignment")
    if align:
        dc = align.get("deltaToClock")
        dm = align.get("deltaToMonitor")
        if dc is not None and abs(dc) > 2:
            bad.append(f"{variant}: overview search bar is {dc}px off the top clock notch")
        if dm is not None and abs(dm) > 2:
            bad.append(f"{variant}: overview search bar is {dm}px off the monitor center")
        notes.append(f"{variant}: overview search alignment deltaToClock={dc}px deltaToMonitor={dm}px")
    swipe = m.get("overviewSwipeUp")
    if swipe is not None:
        if not swipe.get("enteredPicker"):
            bad.append(f"{variant}: overview 3-finger swipe did not settle in WINDOW_PICKER: {swipe}")
        if not swipe.get("enteredAppGrid"):
            bad.append(f"{variant}: overview 3-finger swipe did not settle in APP_GRID: {swipe}")
        if not swipe.get("returnedHidden"):
            bad.append(f"{variant}: overview 3-finger swipe did not return cleanly to HIDDEN: {swipe}")
        if (swipe.get("watchersAfterHide") or 0) != 0:
            bad.append(f"{variant}: overview swipe left {swipe.get('watchersAfterHide')} preview watchers active after hide")
        notes.append(
            f"{variant}: overview swipe picker={swipe.get('enteredPicker')} "
            f"appGrid={swipe.get('enteredAppGrid')} hidden={swipe.get('returnedHidden')} "
            f"watchersAfterHide={swipe.get('watchersAfterHide')}"
        )
    for s in m.get("scenes", []):
        for c in s["labels"]["cut"]:
            if c.get("grid"):  # app names in the grid: the shell ellipsizes those itself
                continue
            bad.append(f"{variant}: {s['name']}: label cut off: {c['text']!r} ({c['cls']})")
    bad += check_keys_and_osd(variant, m)
    ql = m.get("qsLayout")
    if ql:
        if ql.get("bpScale") != [1, 1]:
            bad.append(f"{variant}: Quick Settings BoxPointer scale {ql.get('bpScale')} != [1, 1]")
        if not ql.get("bpLiquid"):
            bad.append(f"{variant}: Quick Settings BoxPointer lacks bordeaux-liquid-menu class")
        if (ql.get("overflowPx") or 0) > 0:
            bad.append(f"{variant}: Quick Settings child overflows liquid box by {ql.get('overflowPx')}px")
        if (ql.get("liquidCards") or 0) < 4:
            bad.append(f"{variant}: Quick Settings has only {ql.get('liquidCards')} liquid cards (< 4)")
        ins = ql.get("insets")
        if ins:
            if abs(ins["left"] - ins["right"]) > 1:
                bad.append(f"{variant}: Quick Settings side padding uneven: left {ins['left']}px, right {ins['right']}px")
            if abs(ins["top"] - ins["bottom"]) > 1:
                bad.append(f"{variant}: Quick Settings vertical padding uneven: top {ins['top']}px, bottom {ins['bottom']}px")
        gap = ql.get("notchGap")
        if gap is not None and not 10 <= gap <= 14:
            bad.append(f"{variant}: Quick Settings sits {gap}px below its notch (want 12px)")
        edge = ql.get("rightEdgeDelta")
        if edge is not None and abs(edge) > 1:
            bad.append(f"{variant}: Quick Settings right edge is {edge}px off the right notch")
        notes.append(f"{variant}: qsLayout cards={ql.get('liquidCards')} overflow={ql.get('overflowPx')}px "
                     f"minInset={ql.get('minInset')}px insets={ins} notchGap={gap}px "
                     f"rightEdge={edge}px calCards={m.get('calLiquidCards')}")
    cal_cards = m.get("calLiquidCards")
    if cal_cards is not None and cal_cards < 2:
        bad.append(f"{variant}: Calendar has only {cal_cards} liquid cards (< 2)")
    cal_bad, cal_notes = check_calendar_layout(variant, m)
    bad += cal_bad
    notes += cal_notes
    bri_bad, bri_notes = check_brightness_slider(variant, m)
    bad += bri_bad
    notes += bri_notes
    edge_bad, edge_notes = check_edge_clearance(variant, m)
    bad += edge_bad
    notes += edge_notes
    osd = m.get("osd")
    if osd:
        for kind in ("volume", "brightness"):
            entry = osd.get(kind)
            if not entry or not entry.get("visible") or not entry.get("box") or entry["box"].get("w", 0) <= 0:
                bad.append(f"{variant}: OSD {kind} did not show cleanly: {entry}")
    nb = m.get("notificationBanner")
    if nb is not None:
        if not nb.get("hasBanner") or not nb.get("box") or nb["box"].get("w", 0) <= 0:
            bad.append(f"{variant}: notification banner did not render: {nb}")
    ls = m.get("lockState")
    if ls is not None:
        if not ls.get("locked") or not ls.get("lockBox") or ls["lockBox"].get("w", 0) <= 0:
            bad.append(f"{variant}: lock screen did not activate cleanly: {ls}")
    shot = m.get("qsScreenshot")
    if shot and shot.get("notchH") is not None:
        if shot["notchH"] > shot["panelH"]:
            bad.append(f"{variant}: screenshot UI froze a {shot['notchH']}px liquid notch "
                       f"(> {shot['panelH']}px panel): an empty slab would be captured")
        notes.append(f"{variant}: screenshot capture notch height {shot['notchH']}px (panel {shot['panelH']}px)")
    autohide_bad, autohide_notes = check_dock_autohide_slab(variant, out, m)
    bad += autohide_bad
    notes += autohide_notes
    menu_dock_bad, menu_dock_notes = check_left_menu_dock_stacking(variant, out, m)
    bad += menu_dock_bad
    notes += menu_dock_notes
    pill_bad, pill_notes = check_top_bar_active_buttons(variant, out, m)
    bad += pill_bad
    notes += pill_notes
    pixel_bad, pixel_notes = check_pixel_sanity(variant, out, m)
    bad += pixel_bad
    notes += pixel_notes
    backdrop_bad, backdrop_notes = check_overview_backdrops(variant, out, m)
    bad += backdrop_bad
    notes += backdrop_notes
    mfile.write_text(json.dumps(m, indent=1) + "\n")
    a = m.get("auraCpu")
    if a:
        if a.get("idleOn", 0) > 200:
            bad.append(f"{variant}: aura idle CPU too high: {a['idleOn']} ticks over 4s (> 200)")
        elif a.get("idleOff") is not None and (a["idleOn"] - a["idleOff"]) > 150:
            bad.append(f"{variant}: aura idle CPU overhead too high: on={a['idleOn']} vs off={a['idleOff']}")
        notes.append(f"{variant}: CPU ticks (1/100 s) over 4 s: idle aura on {a['idleOn']}, "
                     f"off {a.get('idleOff')}; hover sweep on {a['sweepOn']}, off {a.get('sweepOff')}")
    log = (out / "shell.log").read_text(errors="replace") if (out / "shell.log").is_file() else ""
    for line in scan_shell_log(log):
        bad.append(f"{variant}: shell.log: {line}")
    trace_file = out / "trace.json"
    if trace_file.is_file():
        import importlib.util
        spec = importlib.util.spec_from_file_location("trace_metrics", QA / "trace_metrics.py")
        tm = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(tm)
        t_bad, t_notes = tm.check_trace(json.loads(trace_file.read_text(encoding="utf-8")))
        bad.extend(f"{variant}: trace: {item}" for item in t_bad)
        notes.extend(f"{variant}: trace: {note}" for note in t_notes)
    return bad, notes


# Scene -> published file name; crop to the popup when the metrics have its box.
PUBLISH = ("desktop", "dock-hover", "quick-settings", "qs-wi-fi", "qs-bluetooth",
           "calendar", "notification-banner", "osd-volume", "overview", "search",
           "app-grid", "alt-tab", "end-session", "lock")
CROP = {"dock-hover": "dock", "dock-menu": "box", "quick-settings": "box", "qs-wi-fi": "box",
        "qs-bluetooth": "box", "qs-performance": "box", "qs-power-menu": "box", "calendar": "box",
        "notification-banner": "banner"}
RENAME = {"dock-hover": "dock", "notification-banner": "notification", "osd-volume": "osd"}


def studio_thumbnail(desktop, slug):
    """Embed small, HiDPI-ready gallery samples even in packages without screenshots."""
    from PIL import Image, ImageOps

    dest = ROOT / "studio/data/previews"
    dest.mkdir(exist_ok=True)
    preview = ImageOps.fit(desktop, (288, 180), method=Image.Resampling.LANCZOS)
    preview.save(dest / f"{slug}.jpg", quality=92, optimize=True, subsampling=0)


def publish(variant, out, dest, max_bytes=400_000):
    from PIL import Image

    m = json.loads((out / "metrics.json").read_text())
    boxes = {s["name"]: s.get("box") for s in m["scenes"]}
    qsbox = boxes.get("quick-settings")
    slug = variant.lower()
    written = []
    for scene in PUBLISH:
        src = out / f"{scene}.png"
        if not src.is_file():
            print(f"  missing {src.name}, skipped")
            continue
        im = Image.open(src).convert("RGB")
        W, H = im.size
        if scene == "desktop" and dest.resolve() == ROOT / "screenshots":
            studio_thumbnail(im, slug)
        how = CROP.get(scene)
        box = None
        if how == "box":
            b = boxes.get(scene) or qsbox
            if b and b["w"] > 0:
                # The popup plus the top bar above it, with a margin of wallpaper.
                box = (b["x"] - 90, 0, b["x"] + b["w"] + 90, b["y"] + b["h"] + 70)
                if scene.startswith("qs-") and qsbox:
                    # The submenu alone omits the remaining controls below it.
                    box = (qsbox["x"] - 90, 0, qsbox["x"] + qsbox["w"] + 90,
                           qsbox["y"] + qsbox["h"] + b["h"] + 96)
        elif how == "dock" and m.get("dockHover"):
            b = m["dockHover"]["background"]
            box = (0, b["y"] - 60, b["x"] + b["w"] + 150, b["y"] + b["h"] + 60)
        elif how == "banner":
            box = (W // 2 - 520, 0, W // 2 + 520, 330)
        if box:
            box = (max(0, box[0]), max(0, box[1]), min(W, box[2]), min(H, box[3]))
            im = im.crop(box)
        if im.width > 1920:
            im = im.resize((1920, round(im.height * 1920 / im.width)), Image.LANCZOS)
        name = f"{slug}-{RENAME.get(scene, scene)}"
        png = dest / f"{name}.png"
        jpg = dest / f"{name}.jpg"
        im.save(png, optimize=True)
        if png.stat().st_size > max_bytes:
            png.unlink()
            for q in (90, 86, 82):
                im.save(jpg, quality=q, optimize=True, progressive=True, subsampling=0 if q >= 90 else 2)
                if jpg.stat().st_size <= max_bytes:
                    break
            written.append(jpg)
        else:
            jpg.unlink(missing_ok=True)
            written.append(png)
    return written


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--inner", help=argparse.SUPPRESS)
    ap.add_argument("--variant", default="all", help="Bordeaux, Oxblood-Noir, Merlot-Day or all")
    ap.add_argument("--scene", default="all", help=f"comma list of: {', '.join(SCENES)} (default all)")
    ap.add_argument("--out", type=pathlib.Path, help="where the PNGs and metrics go (one dir per variant)")
    ap.add_argument("--work", type=pathlib.Path, default=None, help="parent dir for the private HOME")
    ap.add_argument("--publish", type=pathlib.Path, help="also write the curated, optimised set here")
    ap.add_argument("--size", default="1920x1200")
    ap.add_argument("--text-scale", type=float, default=1.0)
    ap.add_argument("--mem", default="1500M", help="MemoryMax of the scope (at most 1500M)")
    ap.add_argument("--timeout", type=int, default=420, help="seconds per variant")
    ap.add_argument("--tuf-ext", type=pathlib.Path,
                    help="TUF extension source for cross-project scenes (auto-detected if omitted)")
    ap.add_argument("--no-audio", action="store_true", help="skip the private pipewire (no volume slider)")
    ap.add_argument("--keep", action="store_true", help="keep the private HOME for inspection")
    ap.add_argument("--dry-run", action="store_true", help="validate options and assets without launching GNOME Shell")
    ap.add_argument("--check-only", action="store_true", help="run checks on existing --out results without launching GNOME Shell")
    args = ap.parse_args()
    mem = re.fullmatch(r"([1-9][0-9]*)([MG])", args.mem)
    if not mem or int(mem[1]) * (1024 if mem[2] == "G" else 1) > 1500:
        ap.error("--mem must be a positive M/G value no greater than 1500M")
    size_m = re.fullmatch(r"([1-9][0-9]*)x([1-9][0-9]*)", args.size.strip())
    if not size_m or int(size_m[1]) > 7680 or int(size_m[2]) > 4320:
        ap.error("--size must be WxH with positive dimensions <= 7680x4320")
    if args.inner:
        inner(args.inner)
        return
    if not args.out and not args.dry_run:
        ap.error("--out is required")
    all_scenes = args.scene == "all"
    args.scene = SCENES.copy() if all_scenes else args.scene.split(",")
    unknown = set(args.scene) - set(SCENES)
    if unknown:
        ap.error(f"unknown scene(s): {', '.join(sorted(unknown))}")
    if args.tuf_ext is not None and not (args.tuf_ext / "metadata.json").is_file():
        ap.error(f"--tuf-ext does not contain metadata.json: {args.tuf_ext}")
    if args.tuf_ext is None and DEFAULT_TUF is not None and (DEFAULT_TUF / "metadata.json").is_file():
        args.tuf_ext = DEFAULT_TUF
    if args.tuf_ext is None and TUF_SCENES.intersection(args.scene):
        if not all_scenes:
            ap.error("profile-osd and gesture-drag require --tuf-ext")
        args.scene = [scene for scene in args.scene if scene not in TUF_SCENES]
        print("TUF Control source unavailable; skipping profile-osd and gesture-drag")
    variants = list(VARIANTS) if args.variant == "all" else args.variant.split(",")
    for v in variants:
        if v not in VARIANTS:
            ap.error(f"unknown variant {v}")
    if args.dry_run:
        for v in variants:
            required = [
                ROOT / "presets" / f"{v}.preset",
                ROOT / "themes" / v / "gnome-shell" / "gnome-shell.css",
                ROOT / "wallpapers" / f"{v}.jpg",
            ]
            missing = [str(p) for p in required if not p.is_file()]
            if missing:
                ap.error(f"missing assets for {v}: {', '.join(missing)}")
        print(f"QA dry-run: variants={','.join(variants)} scenes={','.join(args.scene)} "
              f"size={args.size} text_scale={args.text_scale} out={args.out or '<none>'}")
        return
    args.out = args.out.resolve()
    args.out.mkdir(parents=True, exist_ok=True)
    if args.work:
        args.work.mkdir(parents=True, exist_ok=True)
    failures = []
    results = []
    for v in variants:  # one at a time: one shell in memory at once
        if args.check_only:
            out, rc = args.out / v, 0
        else:
            out, rc = run_variant(v, args)
        results.append((v, out))
        bad, notes = check(v, out)
        if rc:
            bad.append(f"{v}: private Shell scope exited with status {rc}")
        failures += bad
        for n in notes:
            print("  " + n)
    if failures:
        print("\n".join(["", "QA failures:"] + ["  " + f for f in failures]))
        sys.exit(1)
    if args.publish:
        args.publish.mkdir(parents=True, exist_ok=True)
        for v, out in results:
            for f in publish(v, out, args.publish):
                print(f"  published {f} ({f.stat().st_size // 1024} KB)")
    print("QA checks passed")


if __name__ == "__main__":
    main()
