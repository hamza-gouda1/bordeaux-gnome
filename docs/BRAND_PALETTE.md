# Shared Brand Palette

Bordeaux GNOME's [`tokens/tokens.toml`](../tokens/tokens.toml) defines the shared colours. Asusius generates its CSS colour roles, Cairo palette, and keyboard-effect variant accents (`HEX_PALETTES`, `ACCENTS`, `PALETTE`) from that file. Both repositories carry the same display-free `tools/sync_tuf_palette.py` tool.

With both working copies available, run the tool from Asusius with explicit paths:

```sh
python3 tools/sync_tuf_palette.py --source ../bordeaux-gnome --target .
python3 tools/sync_tuf_palette.py --source ../bordeaux-gnome --target . --check
```

Commit the generated `src/asusius/brand_palette.py` and the palette blocks in `src/asusius/ui/style.css` and `style-dark.css` together. Surface roles map directly to `Bordeaux` (dark) and `Merlot-Day` (light), while `ACCENTS` exports all three variants (`bordeaux`, `oxblood-noir`, `merlot-day`): windows use `bg-1`, cards use `bg-2`, raised surfaces use `bg-3`, sidebars use `sidebar`, and accents, foregrounds (`fg-0`, `fg-1`), and gold (`gold`) use their named tokens. Cairo uses the same colours with drawing-specific opacity. Asusius controls retain their own layout and typography rules outside the `/* BEGIN GENERATED BORDEAUX PALETTE */` ... `/* END GENERATED BORDEAUX PALETTE */` blocks.

Asusius CI checks these outputs against the owner's Bordeaux GNOME `main` branch and checks that the two generator copies match. When changing shared tokens, update both repositories and publish the Bordeaux source before Asusius's generated copy. No sibling checkout is needed at runtime or to run the fixture-based unit tests.
