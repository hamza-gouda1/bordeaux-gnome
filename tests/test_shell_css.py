#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) Hamza Gouda
"""Regression checks on the generated shell sheets.

Popup wrappers must not paint a rectangle. St clips a blurred box-shadow on a BoxPointer
child to a hard-edged square box, which showed as a dim rectangle around every panel
popup, so those selectors carry no shadow and no fill of their own on the wrappers.
The overview backdrop must not be the stock flat #222222.

The rest pin down what the headless QA run (tools/shell_qa.py) found in GNOME 46:
Quick Settings toggles sized in em came out 156px and cut every label, the split
toggle's halves did not join, popups sat flush against the screen edge, the dock slab
had 3px side gaps and 27px end gaps, tracked eyebrow labels lost their last letter,
0.86-alpha slabs showed windows through them with popup blur off, the show-apps glyph
was white on the light dock, the light lock screen was white on pale grey, and every
variant used the Bordeaux aura accent.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Selectors whose own rule must never carry a drop shadow (nodes inside a BoxPointer).
NO_SHADOW = {".popup-menu-content", ".quick-settings", ".candidate-popup-content"}
# Wrapper nodes that must never get a fill: the popup content owns the slab.
NO_FILL = {".popup-menu-boxpointer", ".candidate-popup-boxpointer", ".popup-menu",
           ".datemenu-popover", "#calendarArea", ".quick-settings-box", ".panel-menu",
           ".popup-menu.panel-menu", "#panelMenuBoxLayout"}


def rules(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sels = [s.strip() for s in m.group(1).split(",")]
        yield sels, m.group(2)


def decls_for(css, selector):
    """Merged declarations of every rule whose selector list contains `selector`."""
    out = {}
    for sels, body in rules(css):
        if selector in sels:
            for d in body.split(";"):
                if ":" in d:
                    k, v = d.split(":", 1)
                    out[k.strip()] = v.replace("!important", "").strip()
    return out


def px(v):
    m = re.match(r"(-?\d+(?:\.\d+)?)px$", (v or "").strip())
    return float(m.group(1)) if m else None


def alpha(v):
    m = re.match(r"rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$", (v or "").strip())
    return float(m.group(1)) if m else 1.0


def top_bar_and_folder_checks(name, css):
    """Top bar type and icon sizes, and the fully rounded light-glass app-grid folders."""
    bad = []
    btn = decls_for(css, "#panel .panel-button")
    if (px(btn.get("font-size")) or 0) < 16:
        bad.append(f"{name}: top-bar button text is {btn.get('font-size')} (< 16px)")
    if (px(decls_for(css, "#panel .panel-button StLabel").get("font-size")) or 0) < 16:
        bad.append(f"{name}: top-bar indicator labels are below 16px")
    for sel in ("#panel .panel-button .system-status-icon", "#panel .panel-button StIcon"):
        if (px(decls_for(css, sel).get("icon-size")) or 0) < 22:
            bad.append(f"{name}: {sel} icon-size is below 22px")
    for sel in ("#panel .clock-display", "#panel .panel-button.clock-display .clock"):
        c = decls_for(css, sel)
        if (px(c.get("font-size")) or 0) < 17:
            bad.append(f"{name}: {sel} font-size {c.get('font-size')} (< 17px)")
        if "Mono" in c.get("font-family", "Mono"):
            bad.append(f"{name}: {sel} uses a mono face, the clock is proportional Geist")
        if "letter-spacing" in c:
            bad.append(f"{name}: {sel} has letter-spacing")
    if "tnum" not in decls_for(css, "#panel .panel-button.clock-display .clock").get("font-feature-settings", ""):
        bad.append(f"{name}: clock lacks tabular figures")
    if (px(decls_for(css, "#panelCenter").get("margin", "").split()[0]) or 0) * 2 + 40 > \
            (px(decls_for(css, "#panel").get("height")) or 0):
        bad.append(f"{name}: the 40px capsules do not fit the panel height")
    for sel, max_alpha in ((".app-folder", 0.6), (".app-folder-dialog", 0.7)):
        d = decls_for(css, sel)
        radii = d.get("border-radius", "").split()
        if len(set(radii)) != 1 or (px(radii[0]) or 0) < 24:
            bad.append(f"{sel} in {name}: border-radius {d.get('border-radius')!r} must be one value of 24px or more")
        if alpha(d.get("background-color")) >= max_alpha:
            bad.append(f"{name}: {sel} fill {d.get('background-color')} is not translucent glass (alpha < {max_alpha})")
    if name == "Merlot-Day":
        shadow = decls_for(css, ".overview-icon StLabel").get("text-shadow", "none")
        if shadow != "0 1px 4px rgba(0, 0, 0, 0.8)":
            bad.append(f"{name}: overview labels need the stronger wallpaper text shadow")
    return bad


def layout_checks(name, css):
    bad = top_bar_and_folder_checks(name, css)
    t = decls_for(css, ".quick-menu-toggle")
    if (px(t.get("min-width")) or 0) < 176 or t.get("min-width") != t.get("max-width"):
        bad.append(f"{name}: Quick Settings toggles need a fixed px width >= 176 (em width cut labels)")
    ltr = decls_for(css, ".quick-menu-toggle .quick-toggle:ltr").get("border-radius", "")
    arrow = decls_for(css, ".quick-menu-toggle .quick-toggle-arrow:ltr").get("border-radius", "")
    if ltr.split()[1:3] != ["0", "0"] or not arrow.startswith("0 "):
        bad.append(f"{name}: split Quick Settings toggle halves do not join ({ltr!r} / {arrow!r})")
    if (px(decls_for(css, ".popup-menu-boxpointer").get("-arrow-rise")) or 0) <= 0:
        bad.append(f"{name}: -arrow-rise 0 puts popups flush against the screen edge")
    pad = decls_for(css, "#dashtodockContainer.left #dash .dash-background").get("padding", "").split()
    if len(pad) != 2 or pad[0] != "0" or (px(pad[1]) or 0) < 12:
        bad.append(f"{name}: dock slab padding must be '0 >=12px' for equal edge clearance, is {pad}")
    v_end = decls_for(css, "#dashtodockContainer.left #dash #dashtodockDashContainer").get("padding", "").split()
    if v_end != ["7px", "0"]:
        bad.append(f"{name}: vertical dock container end padding must be '7px 0', is {v_end}")
    h_end = decls_for(css, "#dashtodockContainer.bottom #dash #dashtodockDashContainer").get("padding", "").split()
    if h_end != ["0", "7px"]:
        bad.append(f"{name}: horizontal dock container end padding must be '0 7px', is {h_end}")
    if "background-color" in decls_for(css, "#dashtodockContainer .dash-item-container .overview-tile:hover"):
        bad.append(f"{name}: .overview-tile:hover must not double-paint a background outside .overview-icon")
    for sel in ("#panelLeft", "#panelCenter", "#panelRight"):
        pp = decls_for(css, sel).get("padding", "").split()
        if len(pp) != 2 or (px(pp[1]) or 0) < 10:
            bad.append(f"{name}: {sel} horizontal padding must be >= 10px for notch end clearance, got {pp}")
    sw_pad = decls_for(css, ".switcher-list").get("padding", "")
    if (px(sw_pad) or 0) < 16:
        bad.append(f"{name}: .switcher-list padding must be >= 16px, got {sw_pad!r}")
    for sel in (".message .message-header .message-source-title", ".datemenu-today-button .day-label"):
        if "letter-spacing" in decls_for(css, sel):
            bad.append(f"{name}: {sel} has letter-spacing (St ellipsizes its last letter)")
    if "color" not in decls_for(css, "#dashtodockContainer .dash-item-container .show-apps .overview-icon"):
        bad.append(f"{name}: the dock show-apps glyph has no theme colour")
    wp = decls_for(css, ".window-picker")
    if (px(wp.get("spacing")) or 0) < 12:
        bad.append(f"{name}: .window-picker spacing {wp.get('spacing')!r} must be >= 12px to separate previews")
    wc = decls_for(css, ".window-close")
    if (px(wc.get("width")) or 0) < 28 or (px(wc.get("height")) or 0) < 28:
        bad.append(f"{name}: .window-close requires explicit width and height >= 28px")
    dock_label = decls_for(css, "#dashtodockContainer StLabel")
    if dock_label.get("min-width") not in ("0", "0px"):
        bad.append(f"{name}: #dashtodockContainer StLabel must reset min-width to 0 (got {dock_label.get('min-width')!r})")
    num = decls_for(css, "#dashtodockContainer .number-overlay")
    for prop in ("min-width", "max-width", "width", "height"):
        val = px(num.get(prop))
        if val is None or not (16 <= val <= 24):
            bad.append(f"{name}: #dashtodockContainer .number-overlay {prop} is {num.get(prop)!r} (want 16-24px)")
    if "border" not in num:
        bad.append(f"{name}: #dashtodockContainer .number-overlay lacks border")
    return bad


def structure_checks(name, css):
    """Consolidated selectors retain the effective accent styling without dead overrides."""
    sys.path.insert(0, str(ROOT / "tools"))
    import tokenlib as tl

    toks = tl.variant_tokens(tl.load(), name)
    bad = []
    plate = decls_for(css, ".quick-settings.bordeaux-liquid-host .quick-toggle:checked .quick-toggle-icon")
    if name == "Merlot-Day":
        if plate.get("background-color") != "transparent" or plate.get("color") != toks["on-accent"]:
            bad.append("Merlot Day checked glyphs need on-accent ink over the wine surface")
    elif plate:
        bad.append(f"{name}: light checked-glyph override leaked into dark mode")
    for selector in (".osd-monitor-label", ".cycler-highlight"):
        if sum(selector in selectors for selectors, _body in rules(css)) != 1:
            bad.append(f"{name}: {selector} must have one consolidated rule")
    for selectors, body in rules(css):
        declarations = [re.sub(r"\s+", " ", declaration.strip())
                        for declaration in body.split(";") if declaration.strip()]
        if len(declarations) != len(set(declarations)):
            bad.append(f"{name}: duplicate declaration in {', '.join(selectors)}")
    if decls_for(css, ".cycler-highlight").get("border") != f"5px solid {toks['gold']}":
        bad.append(f"{name}: window cycling lost its gold outline")
    monitor = decls_for(css, ".osd-monitor-label")
    for property_name, expected in (("background-color", toks["accent"]),
                                    ("color", toks["on-accent"]),
                                    ("border", f"1px solid {toks['border']}"),
                                    ("border-radius", toks["r-slab"])):
        if monitor.get(property_name) != expected:
            bad.append(f"{name}: monitor identifier {property_name} lost its accent/slab styling")
    if decls_for(css, ".osd-window").get("border-radius") != toks["r-xl"]:
        bad.append(f"{name}: .osd-window must use uniform {toks['r-xl']} rounded corners")
    if decls_for(css, "#dashtodockContainer.left #dash .dash-background").get("border-radius") != toks["r-pill"]:
        bad.append(f"{name}: dock slab must use cylindrical {toks['r-pill']} border-radius")
    if decls_for(css, "#dashtodockContainer .dash-item-container .overview-icon").get("border-radius") != toks["r-xl"]:
        bad.append(f"{name}: dock .overview-icon must use soft {toks['r-xl']} border-radius")
    if len(toks["r-slab"].split()) != 1:
        bad.append(f"{name}: r-slab token must be uniform, got {toks['r-slab']!r}")
    for selector in (".popup-menu-content", ".quick-settings", ".switcher-list",
                     ".workspace-switcher", ".modal-dialog", ".dash-label", ".resize-popup"):
        radius = decls_for(css, selector).get("border-radius", "")
        if len(radius.split()) != 1:
            bad.append(f"{name}: {selector} must use uniform border-radius, got {radius!r}")
    for selector in ("#panel .panel-button#panelActivities .workspace-dot", ".ws-switcher-indicator"):
        if decls_for(css, selector).get("border-radius") != toks["r-pill"]:
            bad.append(f"{name}: {selector} must use the shared pill radius")
    if decls_for(css, "#lockDialogGroup").get("background-color") != "transparent":
        bad.append(f"{name}: #lockDialogGroup must be transparent so lock-screen wallpaper shows")
    if decls_for(css, ".screen-shield-background").get("background-color") != "transparent":
        bad.append(f"{name}: .screen-shield-background must be transparent so lock-screen wallpaper shows")
    sb = decls_for(css, "StScrollView StScrollBar")
    for prop in ("min-width", "min-height"):
        val = px(sb.get(prop))
        if val is None or not (8 <= val <= 12):
            bad.append(f"{name}: StScrollView StScrollBar {prop} is {sb.get(prop)!r} (want 8-12px)")
    if decls_for(css, "StScrollBar StBin#trough").get("background-color") != "transparent":
        bad.append(f"{name}: scrollbar trough must be transparent")
    vh = decls_for(css, "StScrollBar StButton#vhandle")
    want_rest = tl.rgba(tl.parse_color(toks["accent-text"]), 0.55)
    want_hover = tl.rgba(tl.parse_color(toks["accent-text"]), 0.80)
    if vh.get("background-color") != want_rest:
        bad.append(f"{name}: scrollbar handle fill is {vh.get('background-color')!r}, want {want_rest!r}")
    if vh.get("border-radius") != toks["r-pill"] or vh.get("border") != "3px solid transparent":
        bad.append(f"{name}: scrollbar handle must keep pill radius and 3px transparent inset border")
    if decls_for(css, "StScrollBar StButton#vhandle:hover").get("background-color") != want_hover:
        bad.append(f"{name}: scrollbar hover handle must elevate to {want_hover!r}")
    if decls_for(css, "StScrollBar StButton#vhandle:active").get("background-color") != toks["slider-fill"]:
        bad.append(f"{name}: scrollbar active handle must use slider-fill {toks['slider-fill']!r}")
    ltr_pad = [px(v) for v in decls_for(css, ".message-list-sections:ltr").get("padding", "").split()]
    rtl_pad = [px(v) for v in decls_for(css, ".message-list-sections:rtl").get("padding", "").split()]
    if len(ltr_pad) != 4 or (ltr_pad[1] or 0) < 16:
        bad.append(f"{name}: .message-list-sections:ltr needs >= 16px right gutter for scrollbar, got {ltr_pad}")
    if len(rtl_pad) != 4 or (rtl_pad[3] or 0) < 16:
        bad.append(f"{name}: .message-list-sections:rtl needs >= 16px left gutter for scrollbar, got {rtl_pad}")
    if (px(decls_for(css, ".message-list-section-list").get("spacing")) or 0) < 8:
        bad.append(f"{name}: .message-list-section-list spacing must be >= 8px")
    ctrl = decls_for(css, ".message-list-controls")
    if (px(ctrl.get("margin-top")) or 0) < 8 or "border-top" not in ctrl:
        bad.append(f"{name}: .message-list-controls needs margin-top >= 8px and border-top divider")
    ctrl_ltr = [px(v) for v in decls_for(css, ".message-list-controls:ltr").get("padding", "").split()]
    ctrl_rtl = [px(v) for v in decls_for(css, ".message-list-controls:rtl").get("padding", "").split()]
    if len(ctrl_ltr) != 4 or (ctrl_ltr[0] or 0) < 10 or (ctrl_ltr[1] or 0) < 16:
        bad.append(f"{name}: .message-list-controls:ltr padding too tight: {ctrl_ltr}")
    if len(ctrl_rtl) != 4 or (ctrl_rtl[0] or 0) < 10 or (ctrl_rtl[3] or 0) < 16:
        bad.append(f"{name}: .message-list-controls:rtl padding too tight: {ctrl_rtl}")
    if (px(decls_for(css, ".datemenu-calendar-column:ltr").get("margin-left")) or 0) < 6:
        bad.append(f"{name}: .datemenu-calendar-column:ltr margin-left must be >= 6px")
    if (px(decls_for(css, ".datemenu-calendar-column:rtl").get("margin-right")) or 0) < 6:
        bad.append(f"{name}: .datemenu-calendar-column:rtl margin-right must be >= 6px")
    clk_checked = decls_for(css, "#panel .panel-button.clock-display:checked")
    if clk_checked.get("box-shadow") != "none":
        bad.append(f"{name}: active clock pill must not carry a bordered box-shadow, got {clk_checked.get('box-shadow')!r}")
    want_clk_bg = tl.rgba(tl.parse_color(toks["fg-0"]), 0.11)
    if clk_checked.get("background-color") != want_clk_bg:
        bad.append(f"{name}: active clock pill fill is {clk_checked.get('background-color')!r}, want {want_clk_bg!r}")
    dot = decls_for(css, "#panel .panel-button.clock-display StIcon.messages-indicator")
    dot_sz = px(dot.get("icon-size"))
    if dot_sz is None or not (12 <= dot_sz <= 16):
        bad.append(f"{name}: .messages-indicator icon-size is {dot.get('icon-size')!r} (want 12-16px)")
    if dot.get("color") != toks["gold"]:
        bad.append(f"{name}: .messages-indicator color is {dot.get('color')!r}, want {toks['gold']!r}")
    if "icon-size: 14px !important" not in css:
        bad.append(f"{name}: .messages-indicator icon-size must use !important to beat Just Perfection")
    if (px(decls_for(css, "#panel .panel-button.clock-display .clock-display-box").get("spacing")) or 0) < 4:
        bad.append(f"{name}: .clock-display-box spacing must be >= 4px")
    st_decls = decls_for(css, "stage")
    for status_prop, tok_key in (("success-color", "success"),
                                 ("warning-color", "warning"),
                                 ("error-color", "danger")):
        if st_decls.get(status_prop) != toks[tok_key]:
            bad.append(f"{name}: stage {status_prop} is {st_decls.get(status_prop)!r}, expected {toks[tok_key]!r}")
    return bad


def preset_checks():
    sys.path.insert(0, str(ROOT / "tools"))
    import tokenlib as tl

    bad = []
    data = tl.load()
    for variant in ("Bordeaux", "Oxblood-Noir", "Merlot-Day"):
        toks = tl.variant_tokens(data, variant)
        pre = (ROOT / "presets" / f"{variant}.preset").read_text()
        if toks:
            a = tl.parse_color(toks["glass-strong"])
            if a[3] < 0.94:
                bad.append(f"{variant}: glass-strong alpha {a[3]} lets windows show through popups")
            acc = "#{:02X}{:02X}{:02X}".format(*(round(c) for c in tl.parse_color(toks["accent"])[:3]))
            if f"bordeaux-aura accent '{acc}'" not in pre:
                bad.append(f"{variant}: preset does not set the aura accent to {acc}")
            if toks["scheme"] == "light" and "lockscreen pipeline 'pipeline_bordeaux_lockscreen'" in pre:
                bad.append(f"{variant}: light lock screen uses the dark lockscreen pipeline")
            if toks["scheme"] == "light" and "lockscreen pipeline 'pipeline_bordeaux_lockscreen_light'" not in pre:
                bad.append(f"{variant}: light lock screen lacks radius-0 light lockscreen pipeline")
            if toks["scheme"] == "dark" and "lockscreen pipeline 'pipeline_bordeaux_lockscreen'" not in pre:
                bad.append(f"{variant}: dark lock screen lacks radius-0 lockscreen pipeline")
        size = int(toks["panel-h"].removesuffix("px"))
        if f"just-perfection panel-size {size}\n" not in pre or size < 56:
            bad.append(f"{variant}: preset panel-size is not the {size}px panel (needs >= 56 for 40px capsules)")
        for need in ("appindicator icon-size 22", "blur-my-shell.appfolder style-dialogs 0",
                     "blur-my-shell.overview style-components 0",
                     "blur-my-shell.overview pipeline-auto-mode false",
                     "blur-my-shell.overview override-overview-component-style false",
                     "blur-my-shell.appfolder pipeline-auto-mode false",
                     "blur-my-shell.appfolder override-background false",
                     "blur-my-shell.lockscreen pipeline-auto-mode false",
                     f"just-perfection panel-icon-size {toks['icon-panel'].removesuffix('px')}",
                     f"just-perfection panel-button-padding-size {toks['sp-2'].removesuffix('px')}"):
            if need not in pre:
                bad.append(f"{variant}: preset lacks: {need}")
    return bad


def derived_token_checks():
    """Translucent and alias tokens must track the colour they are derived from."""
    sys.path.insert(0, str(ROOT / "tools"))
    import tokenlib as tl

    bad = []
    for name, var in tl.load()["variant"].items():
        pal = var["palette"]
        pairs = [("ring-glow", "focus"), ("hover", "fg-0"), ("press", "fg-0")]
        if var["scheme"] == "dark":
            pairs += [("tile-border", "gold"), ("corner-border", "border-strong"), ("sheen", "fg-0"),
                      ("folder-edge", "fg-0"), ("folder-fg", "fg-0"), ("overview-fg", "fg-0")]
        for derived, base in pairs:
            if tl.parse_color(pal[derived])[:3] != tl.parse_color(pal[base])[:3]:
                bad.append(f"{name}: {derived} {pal[derived]} no longer matches {base} {pal[base]}")
    return bad


# USER-priority sheets beat the theme whatever the specificity, so these bare nodes
# must not set a radius (it breaks .circular, .linked and split buttons).
NO_BARE_RADIUS = ("button", "entry", "textview", ".suggested-action button")
# A colour set on these in GTK 3 hides the theme's disabled look unless we restyle it.
GTK3_DISABLED = ("button", "button.suggested-action", "button.destructive-action", "entry", "switch")


GTK4_FOCUS_SELECTORS = (
    "button:focus:focus-visible",
    "row:focus:focus-visible",
    "flowboxchild:focus:focus-visible",
    "switch:focus:focus-visible",
    "checkbutton:focus:focus-visible",
    "link:focus:focus-visible",
    "entry:focus-within:focus-visible",
    "spinbutton:focus-within:focus-visible",
    "row.entry.focused:focus-within:focus-visible",
    "row.spin.focused:focus-within:focus-visible",
    "tabbar tabbox > tabboxchild:focus-within:focus-visible",
    "notebook:focus:focus-visible > header > tabs > tab:checked",
)


def gtk_state_checks(name):
    bad = []
    for ver in ("3", "4"):
        css = (ROOT / "themes" / name / f"gtk-{ver}.0/gtk.css").read_text()
        for sel in NO_BARE_RADIUS:
            if "border-radius" in decls_for(css, sel):
                bad.append(f"{name}: gtk-{ver}.0 sets border-radius on bare `{sel}`")
        if ver == "3":
            for sel in GTK3_DISABLED:
                if "background-color" not in decls_for(css, f"{sel}:disabled"):
                    bad.append(f"{name}: gtk-3.0 `{sel}` has no :disabled state, so it looks enabled")
            if "background-color" not in decls_for(css, "button:active"):
                bad.append(f"{name}: gtk-3.0 buttons have no pressed state")
        else:
            for sels, _body in rules(css):
                for sel in sels:
                    if re.search(r"(?<!:focus)(?<!:focus-within):focus-visible\b", sel):
                        bad.append(f"{name}: gtk-4.0 uses bare :focus-visible in `{sel}` (ancestor propagation)")
                    if re.search(r"\bentry:focus-within(?!:focus-visible)\b", sel):
                        bad.append(f"{name}: gtk-4.0 uses bare entry:focus-within in `{sel}` (fires on pointer clicks)")
                    if re.search(r"\bspinbutton:focus-within(?!:focus-visible)\b", sel):
                        bad.append(f"{name}: gtk-4.0 uses bare spinbutton:focus-within in `{sel}` (fires on pointer clicks)")
                    if re.search(r"\bscale:focus:focus-visible$", sel):
                        bad.append(f"{name}: gtk-4.0 uses bare scale:focus:focus-visible in `{sel}` (must target > trough)")
            for sel in GTK4_FOCUS_SELECTORS:
                decls = decls_for(css, sel)
                if "outline" not in decls or decls.get("outline-offset") != "-2px":
                    bad.append(f"{name}: gtk-4.0 `{sel}` must define outline and outline-offset: -2px, got {decls}")
            trough = decls_for(css, "scale:focus:focus-visible > trough")
            if "outline" not in trough or trough.get("outline-offset") != "2px":
                bad.append(f"{name}: gtk-4.0 `scale:focus:focus-visible > trough` must define outline and outline-offset: 2px, got {trough}")
            slider = decls_for(css, "scale:focus:focus-visible > trough > slider")
            if slider.get("outline") != "none":
                bad.append(f"{name}: gtk-4.0 `scale:focus:focus-visible > trough > slider` must set outline: none, got {slider}")
            inner_spin = decls_for(css, "row.spin spinbutton:focus-within:focus-visible")
            if inner_spin.get("outline") != "none":
                bad.append(f"{name}: gtk-4.0 `row.spin spinbutton:focus-within:focus-visible` must set outline: none, got {inner_spin}")
    return bad


def studio_css_checks():
    bad = []
    css = (ROOT / "studio/crates/bordeaux-studio/src/style.css").read_text()
    for sels, _body in rules(css):
        for sel in sels:
            if re.search(r"(?<!:focus)(?<!:focus-within):focus-visible\b", sel):
                bad.append(f"studio style.css uses bare :focus-visible in `{sel}` (ancestor propagation)")
    dark = decls_for(css, ".atelier-card:focus:focus-visible")
    if "outline" not in dark or dark.get("outline-offset") != "-2px":
        bad.append(f"studio style.css `.atelier-card:focus:focus-visible` must define outline and outline-offset: -2px, got {dark}")
    light = decls_for(css, "window.atelier-light .atelier-card:focus:focus-visible")
    if light.get("outline-color") != "#8C6B33":
        bad.append(f"studio style.css `window.atelier-light .atelier-card:focus:focus-visible` must set outline-color: #8C6B33, got {light}")
    return bad


def backdrop_checks():
    sys.path.insert(0, str(ROOT / "tools"))
    from shell_qa import backdrop_sample, compare_backdrops
    from check_contrast import pair_scope

    bg0 = (14, 11, 12)
    box = (94, 45, 98, 75)
    measured = backdrop_sample([bg0] * 120, bg0, box)
    assert measured["bg0Distance"] == 0, "opaque fallback must be detected"
    measured = backdrop_sample([(60, 40, 30), (80, 60, 50)] * 60, bg0, box)
    assert measured["meanRgb"] == [70, 50, 40], "mean uses every RGB sample"
    assert measured["bg0Distance"] > 5, "wallpaper must differ from bg-0"
    wallpaper = backdrop_sample([(200, 200, 200)] * 120, bg0, box)
    dimmed = backdrop_sample([(120, 120, 120)] * 120, bg0, box)
    ratios = compare_backdrops(dimmed, wallpaper)
    assert abs(ratios["srgbIntensityRatio"] - 0.6) < 1e-9, "sRGB dim uses wallpaper intensity"
    assert 0.32 < ratios["luminanceRatio"] < 0.33, "linear luminance is distinct from sRGB dim"
    black = backdrop_sample([(0, 0, 0)], bg0, box)
    assert compare_backdrops(dimmed, black)["luminanceRatio"] is None, "black reference has no finite ratio"
    assert compare_backdrops(dimmed, black)["srgbIntensityRatio"] is None
    assert pair_scope({"bg": "overview-dim"}), "direct wallpaper pairs disclose scope"
    assert pair_scope({"bg": "folder-fill", "over": "overview-dim"}), "composited pairs disclose scope"
    assert not pair_scope({"bg": "bg-0"}), "controlled surfaces have no wallpaper qualification"


def main():
    backdrop_checks()
    bad = derived_token_checks()
    import tokenlib as tl
    data = tl.load()
    pairs = [tuple(sorted(pair.items())) for pair in data["contrast"]["pair"]]
    assert len(pairs) == len(set(pairs)), "contrast coverage must not count duplicate pairs"
    for name in data["variant"]:
        bad += gtk_state_checks(name)
        gtk = (ROOT / "themes" / name / "gtk-4.0/gtk.css").read_text()
        toks = tl.variant_tokens(data, name)
        accent = toks["accent-text"]
        assert f"@define-color accent_color {accent};" in gtk, "GTK accent must use the checked accent-text role"
        for role, token in (("error_color", "danger-text"), ("destructive_color", "danger-text"),
                            ("success_color", "success-text")):
            assert f"@define-color {role} {toks[token]};" in gtk, f"{name}: {role} must use the checked {token} role"
        code = re.sub(r"/\*.*?\*/", "", gtk, flags=re.S)
        assert ":root" not in code and "var(" not in code and not re.search(r"[{;]\s*--", code), (
            f"{name}: gtk-4.0 must not use :root or custom properties, GTK before 4.16 cannot parse them"
        )
        assert "button:not(.flat)" not in gtk, f"{name}: gtk-4.0 must not hijack flat buttons"
        hb = decls_for(gtk, "headerbar")
        assert "box-shadow" not in hb and "background-image" not in hb, (
            f"{name}: headerbar rule must stay flat for Libadwaita split views"
        )
        assert "windowcontrols > button > image" in gtk, f"{name}: windowcontrols must target inner > image"
        if toks["scheme"] == "dark":
            assert (
                tl.luminance(tl.parse_color(toks["sidebar"]))
                > tl.luminance(tl.parse_color(toks["bg-1"]))
                > tl.luminance(tl.parse_color(toks["bg-0"]))
            ), f"{name}: dark sidebar luminance must sit above bg-1 and bg-0"
        for svg in ("toggle-off.svg", "toggle-on.svg", "calendar-today.svg", "checkbox-checked.svg"):
            p = ROOT / "themes" / name / "gnome-shell" / svg
            assert p.is_file() and p.stat().st_size > 0, f"{name}: missing or empty {svg}"
        ceremonial = (ROOT / "themes" / name / "gnome-shell/lock-ceremonial.css").read_text()
        assert f"font-family: {toks['font-display']};" in ceremonial, (
            f"{name}: lock-ceremonial.css does not match tokens font-display"
        )
        assert "Bitstream Charter" in ceremonial, (
            f"{name}: lock-ceremonial.css missing Bitstream Charter display serif"
        )
        assert "Bodoni" not in ceremonial and "Instrument Serif" not in ceremonial, (
            f"{name}: lock-ceremonial.css still references retired display serif"
        )
    for sheet in sorted((ROOT / "themes").glob("*/gnome-shell/gnome-shell.css")):
        name = sheet.parent.parent.name
        overview = False
        osd_font = False
        for sels, body in rules(sheet.read_text()):
            decls = dict(d.split(":", 1) for d in body.replace("\n", "").split(";") if ":" in d)
            decls = {k.strip(): v.strip() for k, v in decls.items()}
            shadow = decls.get("box-shadow", "none").replace("!important", "").strip()
            for s in sels:
                if s in NO_SHADOW and shadow != "none":
                    bad.append(f"{name}: {s} has box-shadow {shadow}")
                if s in NO_FILL and any(k in decls for k in ("background-color", "background-gradient-start", "box-shadow")):
                    if decls.get("background-color", "transparent") not in ("transparent", "none") \
                            or "background-gradient-start" in decls or shadow != "none":
                        bad.append(f"{name}: wrapper {s} paints a fill or shadow")
                if s == "#overviewGroup":
                    overview = True
                    if not 0 < alpha(decls.get("background-color")) <= 0.55:
                        bad.append(f"{name}: #overviewGroup needs a translucent fallback (alpha <= 0.55)")
                if s == ".osd-monitor-label" and decls.get("font-size") == "42px":
                    osd_font = True
        if not overview:
            bad.append(f"{name}: no #overviewGroup rule")
        if not osd_font:
            bad.append(f"{name}: .osd-monitor-label must keep font-size: 42px")
        bad += layout_checks(name, sheet.read_text())
        bad += structure_checks(name, sheet.read_text())
    for sheet in sorted((ROOT / "themes").glob("*/*/*.css")):
        txt = sheet.read_text()
        txt_no_comments = re.sub(r"/\*.*?\*/", "", txt, flags=re.DOTALL)
        if "#e95420" in txt_no_comments.lower():
            bad.append(f"{sheet.relative_to(ROOT)}: Ubuntu orange (#E95420) leak")
        if sheet.parent.name.startswith("gtk-"):
            for selectors, body in rules(txt):
                if "*" in selectors and re.search(r"(?:^|;)\s*font-family\s*:", body):
                    bad.append(f"{sheet.relative_to(ROOT)}: universal font-family overrides application fonts")
    bad += preset_checks()
    bad += studio_css_checks()
    ext_css = (ROOT / "extensions/bordeaux-aura@hamza-gouda/stylesheet.css").read_text()
    for sel, expect_bg in (
        ("#panel .hippocrene-joined .panel-button.clock-display:checked", "rgba(255, 255, 255, 0.11)"),
        ("#panel .hippocrene-joined.bordeaux-liquid-light .panel-button.clock-display:checked", "rgba(122, 28, 52, 0.09)"),
    ):
        d = decls_for(ext_css, sel)
        if d.get("background-color") != expect_bg or d.get("box-shadow") != "none":
            bad.append(f"bordeaux-aura stylesheet: {sel} must use {expect_bg} with box-shadow: none, got {d}")
    if any("#panel .hippocrene-joined .panel-button:checked" in sels for sels, _body in rules(ext_css)):
        bad.append("bordeaux-aura stylesheet must not style broad .hippocrene-joined .panel-button:checked")
    pre = (ROOT / "presets" / "Bordeaux.preset").read_text()
    for need in ("blur-my-shell.overview blur true", "blur-my-shell.overview pipeline 'pipeline_bordeaux_overview'",
                 "blur-my-shell.popup blur false", "'pipeline_bordeaux_overview'"):
        if need not in pre:
            bad.append(f"preset lacks: {need}")
    if "'unscaled_radius': <0>" not in pre:
        bad.append("overview pipeline is not radius 0 (static dim, no blur)")
    if bad:
        print("\n".join(bad), file=sys.stderr)
        sys.exit(1)
    print("shell css regression checks passed")


if __name__ == "__main__":
    main()
