// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use bordeaux_core::gsettings::{AURA_SCHEMA, IFACE_SCHEMA, SOUND_SCHEMA, USER_THEME_SCHEMA};
use bordeaux_core::{Paths, SchemaRegistry};
use gio::prelude::SettingsExt;
use gtk4::prelude::*;
use libadwaita as adw;
use libadwaita::prelude::AdwApplicationWindowExt;

use crate::pages;

pub struct AppCtx {
    pub paths: Paths,
    pub gs: RefCell<SchemaRegistry>,
    pub toast_overlay: adw::ToastOverlay,
    refresh_cbs: RefCell<Vec<Rc<dyn Fn()>>>,
    refreshing: Cell<bool>,
    refresh_queued: Cell<bool>,
    watchers: RefCell<Vec<gio::Settings>>,
}

impl AppCtx {
    pub fn new(paths: Paths, gs: SchemaRegistry, toast_overlay: adw::ToastOverlay) -> Rc<Self> {
        Rc::new(Self {
            paths,
            gs: RefCell::new(gs),
            toast_overlay,
            refresh_cbs: RefCell::new(Vec::new()),
            refreshing: Cell::new(false),
            refresh_queued: Cell::new(false),
            watchers: RefCell::new(Vec::new()),
        })
    }

    /// True while widgets are being set from the settings. Their change handlers must
    /// return early then: the change is ours, not the user's.
    pub fn is_refreshing(&self) -> bool {
        self.refreshing.get()
    }

    pub fn setup_issues(&self) -> Vec<(&'static str, &'static str)> {
        let mut issues = Vec::new();
        let mut gs = self.gs.borrow_mut();
        if self.paths.repo.is_none() {
            issues.push(("Bordeaux files unavailable", "Restore the Bordeaux installation or set BORDEAUX_REPO to its folder, then reopen Studio."));
        }
        if !gs.has_key(USER_THEME_SCHEMA, "name") {
            issues.push(("User Themes settings unavailable", "Install the GNOME User Themes extension and enable it to switch Shell themes. Reopen Studio after installation."));
        }
        if !gs.has_key(AURA_SCHEMA, "animation-profile") {
            issues.push(("Bordeaux Aura settings unavailable", "Install Bordeaux Aura with its compiled settings to use the motion and glass controls. Reopen Studio after installation."));
        }
        issues
    }

    pub fn notify(&self, msg: &str) {
        self.toast_overlay.add_toast(adw::Toast::new(msg));
    }

    pub fn on_refresh(&self, cb: Rc<dyn Fn()>) {
        self.refresh_cbs.borrow_mut().push(cb);
    }

    pub fn trigger_refresh(&self) {
        let cbs = self.refresh_cbs.borrow().clone();
        self.refreshing.set(true);
        for cb in cbs {
            cb();
        }
        self.refreshing.set(false);
    }

    pub fn schedule_refresh(self: &Rc<Self>) {
        if self.refreshing.get() || self.refresh_queued.replace(true) {
            return;
        }
        let ctx_w = Rc::downgrade(self);
        glib::idle_add_local_once(move || {
            if let Some(ctx) = ctx_w.upgrade() {
                ctx.refresh_queued.set(false);
                ctx.trigger_refresh();
            }
        });
    }

    pub fn watch_external_settings(self: &Rc<Self>) {
        let mut settings_objs = Vec::new();
        {
            let mut gs = self.gs.borrow_mut();
            for schema in [AURA_SCHEMA, IFACE_SCHEMA, SOUND_SCHEMA, USER_THEME_SCHEMA] {
                if let Some(s) = gs.watched_settings(schema) {
                    settings_objs.push(s);
                }
            }
        }
        let mut watchers = self.watchers.borrow_mut();
        for s in settings_objs {
            let ctx_w = Rc::downgrade(self);
            s.connect_changed(None, move |_, _| {
                if let Some(ctx) = ctx_w.upgrade() {
                    ctx.schedule_refresh();
                }
            });
            watchers.push(s);
        }
    }
}

struct NavSection {
    id: &'static str,
    title: &'static str,
    icon: &'static str,
}

const SECTIONS: &[NavSection] = &[
    NavSection {
        id: "atelier",
        title: "Atelier & Presets",
        icon: "applications-graphics-symbolic",
    },
    NavSection {
        id: "motion",
        title: "Motion & Aura",
        icon: "media-playback-start-symbolic",
    },
    NavSection {
        id: "looks",
        title: "Cursors & Icons",
        icon: "preferences-desktop-appearance-symbolic",
    },
    NavSection {
        id: "wallpapers",
        title: "Wallpapers",
        icon: "preferences-desktop-wallpaper-symbolic",
    },
    NavSection {
        id: "ecosystem",
        title: "Sound & Apps",
        icon: "audio-volume-high-symbolic",
    },
    NavSection {
        id: "doctor",
        title: "Memory & Diagnostics",
        icon: "computer-symbolic",
    },
];

fn sync_color_scheme_class(window: &adw::ApplicationWindow, is_dark: bool) {
    if is_dark {
        window.add_css_class("atelier-dark");
        window.remove_css_class("atelier-light");
    } else {
        window.add_css_class("atelier-light");
        window.remove_css_class("atelier-dark");
    }
}

fn relax_structural_container_focus(root: &gtk4::Widget) {
    if root.is::<gtk4::Popover>() {
        return;
    }
    if root.type_() == gtk4::ScrolledWindow::static_type()
        || root.type_() == gtk4::ListBox::static_type()
    {
        root.set_focusable(false);
    }
    let mut cur = root.first_child();
    while let Some(child) = cur {
        relax_structural_container_focus(&child);
        cur = child.next_sibling();
    }
}

pub fn build_window(app: &adw::Application) -> adw::ApplicationWindow {
    let paths = Paths::discover();
    let gs = SchemaRegistry::new(&paths.extension_dirs());
    let toast_overlay = adw::ToastOverlay::new();
    let ctx = AppCtx::new(paths, gs, toast_overlay.clone());

    let stack = gtk4::Stack::builder()
        .transition_type(gtk4::StackTransitionType::Crossfade)
        .transition_duration(220)
        .build();
    stack.add_named(&pages::atelier::build(ctx.clone()), Some("atelier"));
    stack.add_named(&pages::motion::build(ctx.clone()), Some("motion"));
    stack.add_named(&pages::looks::build(ctx.clone()), Some("looks"));
    stack.add_named(&pages::wallpapers::build(ctx.clone()), Some("wallpapers"));
    stack.add_named(&pages::ecosystem::build(ctx.clone()), Some("ecosystem"));
    stack.add_named(&pages::doctor::build(ctx.clone()), Some("doctor"));
    ctx.watch_external_settings();

    let sidebar_list = gtk4::ListBox::builder()
        .selection_mode(gtk4::SelectionMode::Single)
        .focusable(false)
        .css_classes(["navigation-sidebar"])
        .build();
    sidebar_list.update_property(&[gtk4::accessible::Property::Label("Sections")]);
    for sec in SECTIONS {
        let row = gtk4::ListBoxRow::new();
        row.set_widget_name(sec.id);
        let hbox = gtk4::Box::builder()
            .orientation(gtk4::Orientation::Horizontal)
            .spacing(10)
            .margin_top(10)
            .margin_bottom(10)
            .margin_start(8)
            .margin_end(8)
            .build();
        let icon = gtk4::Image::from_icon_name(sec.icon);
        let lbl = gtk4::Label::builder()
            .label(sec.title)
            .xalign(0.0)
            .hexpand(true)
            .build();
        hbox.append(&icon);
        hbox.append(&lbl);
        row.set_child(Some(&hbox));
        sidebar_list.append(&row);
    }
    if let Some(first) = sidebar_list.row_at_index(0) {
        sidebar_list.select_row(Some(&first));
    }

    let content_header = adw::HeaderBar::new();
    let content_title = adw::WindowTitle::new("Atelier & Presets", "Bordeaux Design System");
    content_header.set_title_widget(Some(&content_title));

    let content_toolbar = adw::ToolbarView::new();
    content_toolbar.add_top_bar(&content_header);
    let content = gtk4::Box::new(gtk4::Orientation::Vertical, 0);
    stack.set_vexpand(true);
    content.append(&stack);
    content_toolbar.set_content(Some(&content));
    let content_page = adw::NavigationPage::builder()
        .title("Bordeaux Atelier")
        .child(&content_toolbar)
        .build();

    let sidebar_header = adw::HeaderBar::new();
    let sidebar_title =
        adw::WindowTitle::new("Bordeaux Studio", concat!("v", env!("CARGO_PKG_VERSION")));
    sidebar_title.add_css_class("atelier-numeric");
    sidebar_header.set_title_widget(Some(&sidebar_title));
    let sidebar_scroll = gtk4::ScrolledWindow::builder()
        .hscrollbar_policy(gtk4::PolicyType::Never)
        .focusable(false)
        .child(&sidebar_list)
        .build();
    let sidebar_toolbar = adw::ToolbarView::new();
    sidebar_toolbar.add_top_bar(&sidebar_header);
    sidebar_toolbar.set_content(Some(&sidebar_scroll));
    let sidebar_page = adw::NavigationPage::builder()
        .title("Studio")
        .child(&sidebar_toolbar)
        .build();

    let split = adw::NavigationSplitView::builder()
        .sidebar(&sidebar_page)
        .content(&content_page)
        .min_sidebar_width(220.0)
        .max_sidebar_width(260.0)
        .build();
    relax_structural_container_focus(split.upcast_ref());

    let issues = ctx.setup_issues();
    if let Some((first, _)) = issues.first() {
        let headline = if issues.len() == 1 {
            *first
        } else {
            "Setup incomplete"
        };
        let banner = adw::Banner::new(headline);
        banner.set_button_label(Some("Review setup"));
        banner.set_revealed(true);
        content.prepend(&banner);
        let list = sidebar_list.downgrade();
        banner.connect_button_clicked(move |_| {
            if let Some(list) = list.upgrade() {
                if let Some(index) = SECTIONS.iter().position(|section| section.id == "doctor") {
                    list.select_row(list.row_at_index(index as i32).as_ref());
                }
            }
        });
        stack.connect_visible_child_name_notify(move |stack| {
            banner.set_revealed(stack.visible_child_name().as_deref() == Some("atelier"));
        });
    }

    // Activation, not selection: when collapsed, tapping the current page reopens it.
    sidebar_list.connect_row_activated({
        let split = split.clone();
        move |_, _| split.set_show_content(true)
    });
    sidebar_list.connect_row_selected(move |_, row| {
        if let Some(row) = row {
            let id = row.widget_name();
            stack.set_visible_child_name(&id);
            if let Some(sec) = SECTIONS.iter().find(|s| s.id == id.as_str()) {
                content_title.set_title(sec.title);
            }
        }
    });

    toast_overlay.set_child(Some(&split));

    let window = adw::ApplicationWindow::builder()
        .application(app)
        .title("Bordeaux Atelier Studio")
        .default_width(980)
        .default_height(680)
        .width_request(360)
        .height_request(320)
        .content(&toast_overlay)
        .build();
    let narrow = adw::Breakpoint::new(adw::BreakpointCondition::new_length(
        adw::BreakpointConditionLengthType::MaxWidth,
        700.0,
        adw::LengthUnit::Sp,
    ));
    narrow.add_setter(&split, "collapsed", Some(&true.to_value()));
    window.add_breakpoint(narrow);

    let style_manager = adw::StyleManager::default();
    sync_color_scheme_class(&window, style_manager.is_dark());
    let win_weak = window.downgrade();
    let handler_id = style_manager.connect_dark_notify(move |mgr| {
        if let Some(win) = win_weak.upgrade() {
            sync_color_scheme_class(&win, mgr.is_dark());
        }
    });
    let handler_cell = Rc::new(Cell::new(Some(handler_id)));
    window.connect_destroy(move |_| {
        if let Some(id) = handler_cell.take() {
            style_manager.disconnect(id);
        }
    });

    window
}

#[cfg(test)]
mod tests {
    use super::*;
    use bordeaux_core::gsettings::AURA_SCHEMA;

    #[test]
    fn studio_css_enforces_taste_v2_guarantees() {
        let css = crate::STUDIO_CSS;
        assert!(css.contains("inset 0 1px 0"), "missing specular card rim");
        assert!(css.contains("220ms"), "missing 220ms crisp transition");
        assert!(
            css.contains(r#"font-feature-settings: "tnum""#),
            "missing tnum font-feature-settings"
        );
        assert!(
            css.contains("font-variant-numeric: tabular-nums"),
            "missing tabular-nums rule"
        );
        assert!(
            css.contains("window.atelier-light"),
            "missing Morning/Merlot-Day parity rules"
        );
        assert!(!css.contains(":root"), "GTK 4.14 rejects :root");
        assert!(!css.contains("var("), "GTK 4.14 rejects CSS var()");
        assert!(
            css.contains(".atelier-card:focus:focus-visible"),
            "missing :focus:focus-visible on .atelier-card"
        );
        assert!(
            css.contains("window.atelier-light .atelier-card:focus:focus-visible"),
            "missing :focus:focus-visible on light .atelier-card"
        );
        assert!(
            css.contains("outline-offset: -2px"),
            "missing inset outline-offset: -2px for scroll viewport clipping"
        );
        for (idx, _) in css.match_indices(":focus-visible") {
            let prefix = &css[..idx];
            assert!(
                prefix.ends_with(":focus") || prefix.ends_with(":focus-within"),
                "bare :focus-visible at byte {idx} propagates to GTK4 ancestors"
            );
        }
    }

    /// Setting a widget runs its notify handler at once. A refresh that still holds the
    /// settings borrow then panics, and release builds abort on panic.
    ///
    /// Needs a display, the aura schema in GSETTINGS_SCHEMA_DIR and
    /// GSETTINGS_BACKEND=memory, so it only runs with `--ignored`.
    #[test]
    #[ignore = "needs a display and the aura schema"]
    fn refresh_after_settings_change_does_not_panic() {
        assert_eq!(
            std::env::var("GSETTINGS_BACKEND").as_deref(),
            Ok("memory"),
            "refusing to write real settings"
        );
        adw::init().expect("display");
        let paths = Paths::discover();
        let gs = SchemaRegistry::new(&[]);
        let ctx = AppCtx::new(paths, gs, adw::ToastOverlay::new());
        let _pages = [
            pages::atelier::build(ctx.clone()),
            pages::motion::build(ctx.clone()),
            pages::looks::build(ctx.clone()),
            pages::wallpapers::build(ctx.clone()),
            pages::ecosystem::build(ctx.clone()),
            pages::doctor::build(ctx.clone()),
        ];
        {
            let mut gs = ctx.gs.borrow_mut();
            assert!(
                gs.has_key(AURA_SCHEMA, "enabled"),
                "aura schema not in GSETTINGS_SCHEMA_DIR"
            );
            for key in [
                "specular-bevels",
                "app-grid-aura",
                "alt-tab-aura",
                "follow-color-scheme",
            ] {
                let now = gs.get_bool(AURA_SCHEMA, key).unwrap();
                gs.set_bool(AURA_SCHEMA, key, !now).unwrap();
            }
            gs.set_int(AURA_SCHEMA, "intensity", 32).unwrap();
            gs.set_int(AURA_SCHEMA, "blur-radius", 16).unwrap();
            gs.set_string(AURA_SCHEMA, "animation-profile", "spring")
                .unwrap();
            gs.set_string(AURA_SCHEMA, "dark-variant", "Oxblood-Noir")
                .unwrap();
        }
        ctx.trigger_refresh();
        // A refresh only reads: it must not write anything back.
        let mut gs = ctx.gs.borrow_mut();
        assert_eq!(gs.get_int(AURA_SCHEMA, "intensity"), Some(32));
        assert_eq!(
            gs.get_string(AURA_SCHEMA, "animation-profile").as_deref(),
            Some("spring")
        );
        assert_eq!(
            gs.get_string(AURA_SCHEMA, "dark-variant").as_deref(),
            Some("Oxblood-Noir")
        );
        drop(gs);
        assert_structural_containers_are_not_focusable();
    }

    // GTK4 binds initialization to the first thread that calls adw::init(), so this runs
    // as a helper inside refresh_after_settings_change_does_not_panic rather than a
    // second #[test] spawned on another worker thread.
    fn assert_structural_containers_are_not_focusable() {
        use libadwaita::prelude::{ActionRowExt, PreferencesRowExt};
        let app = adw::Application::builder()
            .application_id(crate::APP_ID)
            .flags(gio::ApplicationFlags::NON_UNIQUE)
            .build();
        app.register(gio::Cancellable::NONE).expect("register app");
        let win = build_window(&app);

        fn walk(
            w: &gtk4::Widget,
            scrolled_windows: &mut usize,
            listboxes: &mut usize,
            static_rows: &mut usize,
            activatable_rows: &mut usize,
            drawing_areas: &mut usize,
            flowbox_children: &mut usize,
        ) {
            if w.is::<gtk4::Popover>() {
                return;
            }
            if w.type_() == gtk4::ScrolledWindow::static_type() {
                assert!(
                    !w.is_focusable() && w.can_focus(),
                    "ScrolledWindow must be focusable=false, can_focus=true"
                );
                *scrolled_windows += 1;
            }
            if w.type_() == gtk4::ListBox::static_type()
                && (w.has_css_class("navigation-sidebar") || w.has_css_class("boxed-list"))
            {
                assert!(
                    !w.is_focusable() && w.can_focus(),
                    "ListBox {:?} must be focusable=false, can_focus=true",
                    w.css_classes()
                );
                *listboxes += 1;
            }
            if w.type_() == adw::ActionRow::static_type() {
                let row = w
                    .downcast_ref::<adw::ActionRow>()
                    .expect("exact ActionRow type");
                if row.activatable_widget().is_some() {
                    assert!(
                        row.is_focusable(),
                        "activatable ActionRow '{}' must stay focusable",
                        row.title()
                    );
                    *activatable_rows += 1;
                } else if !row.is_activatable() {
                    assert!(
                        !row.is_focusable() && row.can_focus(),
                        "static ActionRow '{}' must be focusable=false, can_focus=true",
                        row.title()
                    );
                    *static_rows += 1;
                }
            }
            if w.type_() == gtk4::DrawingArea::static_type() {
                assert!(
                    !w.is_focusable() && !w.gets_focus_on_click(),
                    "DrawingArea must be focusable=false, focus_on_click=false"
                );
                *drawing_areas += 1;
            }
            if w.type_() == gtk4::FlowBoxChild::static_type() {
                assert!(
                    !w.is_focusable() && w.can_focus(),
                    "FlowBoxChild must be focusable=false, can_focus=true"
                );
                *flowbox_children += 1;
            }

            let mut cur = w.first_child();
            while let Some(child) = cur {
                walk(
                    &child,
                    scrolled_windows,
                    listboxes,
                    static_rows,
                    activatable_rows,
                    drawing_areas,
                    flowbox_children,
                );
                cur = child.next_sibling();
            }
        }

        let (
            mut scrolled_windows,
            mut listboxes,
            mut static_rows,
            mut activatable_rows,
            mut drawing_areas,
            mut flowbox_children,
        ) = (0, 0, 0, 0, 0, 0);
        walk(
            win.upcast_ref(),
            &mut scrolled_windows,
            &mut listboxes,
            &mut static_rows,
            &mut activatable_rows,
            &mut drawing_areas,
            &mut flowbox_children,
        );
        win.destroy();
        assert!(
            scrolled_windows >= 7,
            "expected >= 7 ScrolledWindows (sidebar + 6 pages), got {scrolled_windows}"
        );
        assert!(
            listboxes >= 4,
            "expected >= 4 ListBoxes (sidebar, atelier, doctor, ecosystem), got {listboxes}"
        );
        assert!(
            static_rows >= 10,
            "expected >= 10 static ActionRows, got {static_rows}"
        );
        assert!(
            activatable_rows >= 1,
            "expected >= 1 activatable ActionRow (apps_status_row), got {activatable_rows}"
        );
        assert!(
            drawing_areas >= 1,
            "expected >= 1 DrawingArea, got {drawing_areas}"
        );
        assert!(
            flowbox_children >= 1,
            "expected >= 1 FlowBoxChild, got {flowbox_children}"
        );
    }
}
