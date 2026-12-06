// Overlay z-scale (package AGENTS.md): BottomNav 40 · paid tab 50 · pending tab 110 · @modal 120 · location gate 125 · local 130 · scrollbars 135 · Toaster 140 · RouteBadge 150 · suspended 1000.
// Exported as Tailwind class tokens so class names stay statically discoverable.

export const Z_BOTTOM_NAV = "z-40";
// A paid tab's green screen (pay/TabView.tsx): over the page and the tab
// bar, under every overlay.
export const Z_PAID_SCREEN = "z-50";
// The tapped tab's placeholder over the old screen (MESITA-2846): above the
// page's own layers, under a route modal.
export const Z_PENDING_SCREEN = "z-[110]";
export const Z_ROUTE_MODAL = "z-[120]";
// No location, no Mesita (MESITA-4589): the ask covers every screen and a
// route modal, and the locations sheet (a local overlay) opens over it.
export const Z_LOCATION_GATE = "z-[125]";
export const Z_LOCAL_OVERLAY = "z-[130]";
// The floating scrollbar layer (shared/OverlayScrollbars.tsx, MESITA-4109):
// above the route and local overlays' surfaces, under toasts.
export const Z_SCROLLBARS = "z-[135]";

export const Z_TOASTER = "z-[140]";
// The route read-out sits above every overlay: a modal or toast covering it
// would hide the route exactly when you most need to know which one opened.
export const Z_ROUTE_BADGE = "z-[150]";
// A suspended account (MESITA-4899): over everything, the one way out.
export const Z_SUSPENDED_SCREEN = "z-[1000]";
