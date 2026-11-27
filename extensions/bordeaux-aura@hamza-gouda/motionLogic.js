// Copyright (C) Hamza Gouda
// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Hamza Gouda
//
// Pure timing presets for the Bordeaux Atelier Motion Engine (no gi imports).

export const MOTION_PROFILES = {
    atelier: {
        map: 360,
        destroy: 280,
        minimize: 420,
        unminimize: 360,
        size: 340,
        workspace: 380,
        popupOpen: 310,
        popupClose: 220,
        subMenu: 290,
        osdShow: 300,
        osdHide: 230,
        osdLevel: 190,
        dockLift: 220,
        scaleIn: 0.92,
        popupScale: 0.93,
        liftHover: 1.08,
        liftPress: 0.94,
        slideY: 20,
        popupSlideY: 16,
    },
    velvet: {
        map: 460,
        destroy: 360,
        minimize: 540,
        unminimize: 460,
        size: 430,
        workspace: 480,
        popupOpen: 400,
        popupClose: 280,
        subMenu: 370,
        osdShow: 380,
        osdHide: 290,
        osdLevel: 240,
        dockLift: 280,
        scaleIn: 0.90,
        popupScale: 0.91,
        liftHover: 1.09,
        liftPress: 0.93,
        slideY: 26,
        popupSlideY: 20,
    },
    crisp: {
        map: 260,
        destroy: 200,
        minimize: 300,
        unminimize: 260,
        size: 240,
        workspace: 270,
        popupOpen: 220,
        popupClose: 160,
        subMenu: 210,
        osdShow: 220,
        osdHide: 170,
        osdLevel: 140,
        dockLift: 160,
        scaleIn: 0.95,
        popupScale: 0.95,
        liftHover: 1.06,
        liftPress: 0.95,
        slideY: 12,
        popupSlideY: 10,
    },
};

export function motionTimings(profile = 'atelier') {
    const base = MOTION_PROFILES[profile] ?? MOTION_PROFILES.atelier;
    return {...base};
}
