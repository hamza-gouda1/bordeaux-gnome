Name:           bordeaux-gnome
Version:        0.4.9
Release:        1%{?dist}
Summary:        Burgundy design system for GNOME with GLSL liquid optics and Atelier Studio

License:        GPL-3.0-or-later
URL:            https://github.com/hamza-gouda1/bordeaux-gnome
Source0:        %{url}/archive/refs/tags/v%{version}.tar.gz#/%{name}-%{version}.tar.gz

BuildRequires:  appstream
BuildRequires:  cargo
BuildRequires:  desktop-file-utils
BuildRequires:  glib2-devel
BuildRequires:  gtk4-devel
BuildRequires:  libadwaita-devel
BuildRequires:  python3
BuildRequires:  rust

Requires:       glib2
Requires:       gnome-shell
Requires:       gtk4
Requires:       libadwaita
Requires:       python3-gobject
Recommends:     gnome-shell-extensions
Recommends:     pipewire-utils

%description
Bordeaux GNOME pairs wine-obsidian dark and frosted-porcelain light themes with
direct-stage GLSL liquid top-bar notches and slabs, a native Rust GTK 4 and
Libadwaita control center (bordeaux-studio) and CLI (bordeaux-ctl), vector
cursors, architectural icon themes, an acoustic soundscape, 24-hour dynamic
wallpapers, and cross-app palettes.

%prep
%autosetup -n %{name}-%{version}

%build
cargo build --release --locked --manifest-path studio/Cargo.toml
for ext in bordeaux-aura@hamza-gouda focus-keys@hamza-gouda; do
  glib-compile-schemas --strict "extensions/${ext}/schemas"
done

%install
install -Dm0755 studio/target/release/bordeaux-studio %{buildroot}%{_bindir}/bordeaux-studio
install -Dm0755 studio/target/release/bordeaux-ctl %{buildroot}%{_bindir}/bordeaux-ctl

install -Dm0644 studio/data/io.github.hamzagouda.BordeauxStudio.desktop \
  %{buildroot}%{_datadir}/applications/io.github.hamzagouda.BordeauxStudio.desktop
install -Dm0644 studio/data/io.github.hamzagouda.BordeauxStudio.metainfo.xml \
  %{buildroot}%{_datadir}/metainfo/io.github.hamzagouda.BordeauxStudio.metainfo.xml
install -Dm0644 studio/data/io.github.hamzagouda.BordeauxStudio.svg \
  %{buildroot}%{_datadir}/icons/hicolor/scalable/apps/io.github.hamzagouda.BordeauxStudio.svg

install -d %{buildroot}%{_datadir}/themes
cp -a themes/* %{buildroot}%{_datadir}/themes/

install -d %{buildroot}%{_datadir}/icons
cp -a icons/* %{buildroot}%{_datadir}/icons/

install -d %{buildroot}%{_datadir}/sounds/bordeaux
cp -a sounds/bordeaux/* %{buildroot}%{_datadir}/sounds/bordeaux/

install -d %{buildroot}%{_datadir}/backgrounds/bordeaux-gnome \
  %{buildroot}%{_datadir}/gnome-background-properties
install -m0644 wallpapers/*.jpg wallpapers/dynamic/*.jpg \
  %{buildroot}%{_datadir}/backgrounds/bordeaux-gnome/
cp -a wallpapers/collections %{buildroot}%{_datadir}/backgrounds/bordeaux-gnome/
python3 - wallpapers/dynamic/bordeaux-24h.xml.tmpl \
  %{buildroot}%{_datadir}/backgrounds/bordeaux-gnome/bordeaux-24h.xml \
  %{_datadir}/backgrounds/bordeaux-gnome <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
text = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
pathlib.Path(sys.argv[2]).write_text(text.replace('${BG_DIR}', escape(sys.argv[3])), encoding='utf-8')
PY
python3 - wallpapers/dynamic/bordeaux-24h-properties.xml.tmpl \
  %{buildroot}%{_datadir}/gnome-background-properties/bordeaux-24h.xml \
  %{_datadir}/backgrounds/bordeaux-gnome <<'PY'
import pathlib, sys
from xml.sax.saxutils import escape
text = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
pathlib.Path(sys.argv[2]).write_text(text.replace('${BG_DIR}', escape(sys.argv[3])), encoding='utf-8')
PY

for ext in bordeaux-aura@hamza-gouda focus-keys@hamza-gouda; do
  install -d %{buildroot}%{_datadir}/gnome-shell/extensions/${ext}
  cp -a extensions/${ext}/* %{buildroot}%{_datadir}/gnome-shell/extensions/${ext}/
done

install -d %{buildroot}%{_datadir}/bordeaux-gnome
cp -a tokens themes apps presets wallpapers icons sounds boot install-boot.sh %{buildroot}%{_datadir}/bordeaux-gnome/

find %{buildroot} -type d -exec chmod 0755 {} +
find %{buildroot} -type f ! -perm -111 -exec chmod 0644 {} +

%check
desktop-file-validate %{buildroot}%{_datadir}/applications/io.github.hamzagouda.BordeauxStudio.desktop
appstreamcli validate --no-net %{buildroot}%{_datadir}/metainfo/io.github.hamzagouda.BordeauxStudio.metainfo.xml

%files
%license LICENSE
%doc README.md SECURITY.md
%{_bindir}/bordeaux-studio
%{_bindir}/bordeaux-ctl
%{_datadir}/applications/io.github.hamzagouda.BordeauxStudio.desktop
%{_datadir}/metainfo/io.github.hamzagouda.BordeauxStudio.metainfo.xml
%{_datadir}/icons/hicolor/scalable/apps/io.github.hamzagouda.BordeauxStudio.svg
%{_datadir}/themes/Bordeaux
%{_datadir}/themes/Oxblood-Noir
%{_datadir}/themes/Merlot-Day
%{_datadir}/icons/Bordeaux-*
%{_datadir}/sounds/bordeaux
%{_datadir}/backgrounds/bordeaux-gnome
%{_datadir}/gnome-background-properties/bordeaux-24h.xml
%{_datadir}/gnome-shell/extensions/bordeaux-aura@hamza-gouda
%{_datadir}/gnome-shell/extensions/focus-keys@hamza-gouda
%{_datadir}/bordeaux-gnome

%changelog
* Wed Dec 30 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.9-1
- Raise panelBox above Ubuntu Dock during liquid menu pours, fix Quick Settings brightness slider snap-back and release readout flick, disable Blur my Shell v81 auto-pipeline and style overrides, align ceremonial display serif to Bitstream Charter, apply Taste v2.1 Studio polish and Morning parity, and refresh gallery screenshots and Studio previews

* Sun Dec 27 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.8-1
- Make the wider 78 px dock a true cylindrical pill with 15 px 4-sided margins and soft r-xl hover pills, widen top-bar island and Alt-Tab edge clearance, center and tighten icon aura metrics, and add headless edge-clearance QA checks

* Sun Dec 27 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.7-1
- Recenter calendar popover under joined center notches, refine scrollbars to slim wine-tinted glass, add notification scrollbar gutter and controls spacing, soften active clock pill and 14 px notification dot, guard anchor teardown, and add scrollable/joined calendar QA checks

* Fri Dec 25 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.6-1
- Fix disappearing autohide dock liquid pill inside offscreen-redirected FBOs, pour clock menu liquid beneath joined Hippocrene notches, add autohide dock QA regression test, fix Blur my Shell repeat-install idempotency, and refresh yanked serde 1.0.229 to 1.0.230

* Sun Dec 20 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.5-1
- Polish Merlot Day contrast (390/390 WCAG, fzf 5.34:1), slab shadows, overview labels, lock-screen auth, metadata legibility, menu reveal sync, and Studio live previews

* Tue Dec 08 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.4-1
- Fix Overview 3-finger swipe relayout storm, dock rebase slab/aura resync, and remove GNOME 49 Meta.Window.get_maximized fallbacks

* Mon Dec 07 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.3-1
- Eliminate liquid notch motion glitches, tune per-axis spring damping, and add headless frame-trace smoothness assertions

* Mon Dec 07 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.2-1
- Fix Overview Wayland Electron clone/subsurface preview bounds and bounding-box relayout drift

* Mon Dec 07 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.1-1
- Harden GLSL shaders, GNOME 48-49 guards, boot/GDM rollback, WCAG 378/378 contrast, Studio LTO/15-app parity, and packaging manifests

* Sun Dec 06 2026 Hamza Gouda <hraafat357@gmail.com> - 0.4.0-1
- Atelier v3 0.4.0 release with hardened lifecycles, centered Overview layout, and Electron/Wayland preview fixes

* Fri Dec 04 2026 Hamza Gouda <hraafat357@gmail.com> - 0.3.1-1
- Atelier v3 release packaging with Studio, CLI, liquid extensions, and cross-app palettes
