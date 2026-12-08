// The guest app's colour and corner-radius scale. Hand-owned since the web
// guest app was deleted (MESITA-6289, 2026-12-07); the values began as that
// app's globals.css custom properties, resolved to hex or rgba. Keyed by the
// old CSS custom property's name, camelCased (--fact-price -> factPrice) —
// theme.ts renames the ones it uses to its own, meaning-first names, and is
// the only file that imports this one.
export const WEB_COLORS = {
  accent: "#efefef",
  accentForeground: "#171717",
  background: "#f2f2f2",
  bone: "#e5e5e5",
  border: "#dbdbdb",
  card: "#ffffff",
  cardForeground: "#171717",
  destructive: "#e31418",
  destructiveForeground: "#ffffff",
  factClosed: "#e30117",
  factDistance: "#155dfc",
  factOpen: "#00a447",
  factPrice: "#00813a",
  factStar: "#fabc00",
  fill: "#efefef",
  foreground: "#171717",
  input: "#efefef",
  mediaGlass: "rgba(0, 0, 0, 0.55)",
  muted: "#efefef",
  mutedForeground: "#5d5d5d",
  onMedia: "#ffffff",
  onMediaMuted: "rgba(255, 255, 255, 0.85)",
  page: "#f2f2f2",
  paper: "#ffffff",
  popover: "#ffffff",
  popoverForeground: "#171717",
  premier: "#e9c46a",
  premierDeep: "#ffc700",
  premierForeground: "#141414",
  premierSoft: "#fbf3dc",
  premierSoftForeground: "#5c4300",
  premierStrong: "#e9c46a",
  primary: "#171717",
  primaryForeground: "#ffffff",
  reserve: "#da3743",
  reserveForeground: "#ffffff",
  ring: "#171717",
  secondary: "#404040",
  secondaryForeground: "#ffffff",
} as const;

// The corner-radius scale, in points. "base" (4) and "full" (the
// universal pill) are set in theme.ts.
export const WEB_RADII = {
  "sm": 5,
  "md": 6,
  "lg": 8,
  "xl": 10,
  "2xl": 12,
  "3xl": 14,
  "panel": 24,
} as const;
