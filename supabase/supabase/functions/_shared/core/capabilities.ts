// WHAT INSTALLED PHONE BUILDS ARE TOLD (MESITA-8177). Mesita has one version,
// everything on; Admin's Capabilities switches are gone (Pato, 2026-12-30).
// Builds shipped before that still read `capabilities` from the profile, the
// Business identity, a place, the lists and public-capabilities-get, and hide
// a product they are not told is on. So those answers carry these fixed
// values. Nothing on the server decides by them.
export const CAPABILITIES = { reservations: true, payments: true, card: true, premier: true, rewards: false } as const;
