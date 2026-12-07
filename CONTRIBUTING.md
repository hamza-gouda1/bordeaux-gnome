# Contributing

Thanks for looking. A few rules keep the design coherent.

- **Edit the source, not the output.** Colours, radii, spacing and type live in `tokens/tokens.toml`; CSS comes from `templates/`. After a token or template change run `tools/build.py`, `tools/make_apps.py`, `tools/make_boot.py` and `tools/make_palette.py`; after an icon or cursor change run `tools/make_icons.py`; after sound changes run `tools/make_sounds.py`. Commit the regenerated files. The wallpapers keep their own pigments, so a token change never needs new art.
- **Run every check.** `bash tools/check.sh` runs the full CI verification suite locally, including `cargo fmt --check`, `cargo test --workspace`, and `cargo clippy --workspace --all-targets -- -D warnings`.
- **Keep contrast passing.** `python3 tools/check_contrast.py` reads its pairs from the tokens; new surfaces need new pairs. Use `bg-alpha` / `fg-alpha` to cover a `${token@NN}` tint. Error and success *text* uses `danger-text` / `success-text`; `danger` / `success` are for fills and icons.
- **Mind the GTK cascade.** The GTK sheets load above the theme whatever the specificity. Never set a radius on bare `button` or `entry`, and give every GTK 3 control you recolour its own pressed and disabled states.
- **Symbolic icons are fills.** GTK and the Shell recolour fills only. `make_icons.py` expands strokes, so draw them as strokes there and never hand-edit the SVGs.
- **Test installers and boot rollback in isolation.** `bash tests/test_install.sh` never touches your real settings, and `bash tests/test_boot.sh` tests GRUB/Plymouth/GDM install and rollback under a temporary `BORDEAUX_BOOT_ROOT`. Do not run `install.sh` or `install-boot.sh` against a live machine without `--dry-run` first.
- **Look at it.** `tools/shell_qa.py` renders every scene in a headless GNOME Shell under a memory cap (see its `--help`). Attach screenshots to visual changes.
- **Licence.** Contributions are under GPL-3.0-or-later, like the rest of the project.

Open an issue before large changes so the direction can be agreed first.
