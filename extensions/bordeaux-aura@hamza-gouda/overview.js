// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) Hamza Gouda
// Kept independent of Shell so actor discovery can be tested with a fake tree.
export function hasOverviewWallpaper(root) {
    const pending = root ? [root] : [];
    while (pending.length) {
        const actor = pending.pop();
        if (actor.get_name?.() === 'bms-overview-backgroundgroup')
            return true;
        pending.push(...(actor.get_children?.() ?? []));
    }
    return false;
}

// A bright patch under a caption matters even when the wallpaper averages dark.
// The overview dims sRGB channels to about 60% on the shipped configuration.
export function needsLabelBacking(image) {
    const pixels = image.get_pixels();
    const stride = image.get_rowstride();
    const channels = image.get_n_channels();
    for (let y = 0; y < image.get_height(); y++) {
        for (let x = 0; x < image.get_width(); x++) {
            const i = y * stride + x * channels;
            if (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2] > 175)
                return true;
        }
    }
    return false;
}
