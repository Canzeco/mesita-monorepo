// What a wallet pass of a Rewards card says (MESITA-7706). Pure.
//
// The same card as the page: the place's name, N of M, the reward, the one QR
// and "Powered by Mesita". The picture carries the circles and never any
// text, so every word is here, in English and Spanish. The pass names no
// guest: nothing personal is in it.
//
// Apple: a storeCard. Its texts are written in English and `es.lproj` maps
// each to Spanish, so a phone in any other language reads English.
// Google: a generic pass, each text with its Spanish beside it.

import { ascii, type Bytes } from "./pass-der.ts";
import type { CardState } from "./guest-card.ts";
import { INK } from "./card-picture.ts";

export type PassCard = {
  /** The card's row: the pass's serial number, and the end of Google's object id. */
  membershipId: string;
  placeName: string;
  visits: number;
  visitsToFill: number;
  state: CardState;
  /** What the QR says, or null in a state with no QR. */
  url: string | null;
  rewardLine: string | null;
  poweredBy: boolean;
  /** The place's own card page. */
  pageUrl: string;
  /** Where the place is, when its owner left the nearby notice on. */
  near: { lat: number; lng: number } | null;
};

type Words = [en: string, es: string];

const W = {
  title: ["Visits card", "Tarjeta de visitas"],
  visits: ["VISITS", "VISITAS"],
  reward: ["REWARD", "RECOMPENSA"],
  show: ["Show this to the staff", "Muéstrala al personal"],
  changed: ["Your card: %@", "Tu tarjeta: %@"],
  notPay: ["Paying does not add a visit.", "Pagar no suma una visita."],
  page: ["Your card on the web", "Tu tarjeta en la web"],
  powered: ["Powered by Mesita", "Powered by Mesita"],
} satisfies Record<string, Words>;

const count = (c: PassCard): Words => [`${c.visits} of ${c.visitsToFill}`, `${c.visits} de ${c.visitsToFill}`];
const countVisits = (c: PassCard): Words => [`${c.visits} of ${c.visitsToFill} visits`, `${c.visits} de ${c.visitsToFill} visitas`];
const titleAt = (c: PassCard): Words => [`Visits card at ${c.placeName}`, `Tarjeta de visitas en ${c.placeName}`];

/** The one line that says how the card stands, or null for a running card. */
function status(c: PassCard): Words | null {
  switch (c.state) {
    case "full":
    case "left_full":
      return ["Your card is full", "Tu tarjeta está llena"];
    case "left":
      return ["You left this card.", "Dejaste esta tarjeta."];
    case "place_off":
      return ["This card is off right now.", "Esta tarjeta está apagada por ahora."];
    case "paused":
      return ["Rewards are paused.", "Rewards está en pausa."];
    default:
      return null;
  }
}

// ── Apple ──────────────────────────────────────────────────────────────────

/** A .strings file, UTF-16 with its byte order mark, as Apple's format asks. */
function stringsFile(pairs: [key: string, value: string][]): Bytes {
  const quote = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
  const text = pairs.map(([k, v]) => `"${quote(k)}" = "${quote(v)}";\n`).join("");
  const out = new Uint8Array(2 + text.length * 2);
  out.set([0xff, 0xfe]);
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    out[2 + i * 2] = unit & 0xff;
    out[3 + i * 2] = unit >> 8;
  }
  return out;
}

export type AppleIdentity = { passTypeId: string; teamId: string; webServiceUrl: string; authToken: string };

/** pass.json and the two .strings files. The images are the caller's. */
export function applePassFiles(c: PassCard, id: AppleIdentity): Record<string, Bytes> {
  const words: Words[] = [];
  /** The English text goes in the pass; its Spanish goes in es.lproj. */
  const t = (w: Words) => {
    words.push(w);
    return w[0];
  };
  const state = status(c);
  const pass = {
    formatVersion: 1,
    passTypeIdentifier: id.passTypeId,
    teamIdentifier: id.teamId,
    serialNumber: c.membershipId,
    webServiceURL: id.webServiceUrl,
    authenticationToken: id.authToken,
    organizationName: c.placeName,
    description: t(titleAt(c)),
    logoText: c.placeName,
    backgroundColor: "rgb(26, 7, 8)",
    foregroundColor: "rgb(255, 255, 255)",
    labelColor: "rgb(255, 255, 255)",
    sharingProhibited: true,
    // A card its guest left is void: Wallet greys it and moves it out of the way.
    ...(c.state === "left" ? { voided: true } : {}),
    ...(c.url ? { barcodes: [{ format: "PKBarcodeFormatQR", message: c.url, messageEncoding: "iso-8859-1", altText: t(W.show) }] } : {}),
    ...(c.near ? { locations: [{ latitude: c.near.lat, longitude: c.near.lng, relevantText: t(titleAt(c)) }] } : {}),
    storeCard: {
      headerFields: [{ key: "visits", label: t(W.visits), value: t(count(c)), changeMessage: t(W.changed) }],
      secondaryFields: [
        ...(c.rewardLine ? [{ key: "reward", label: t(W.reward), value: c.rewardLine }] : []),
        ...(state ? [{ key: "status", value: t(state), changeMessage: "%@" }] : []),
      ],
      auxiliaryFields: c.poweredBy ? [{ key: "powered", value: t(W.powered), textAlignment: "PKTextAlignmentRight" }] : [],
      backFields: [
        { key: "note", label: t(W.title), value: t(W.notPay) },
        { key: "page", label: t(W.page), value: c.pageUrl },
      ],
    },
  };
  const unique = [...new Map(words.map((w) => [w[0], w])).values()];
  return {
    "pass.json": ascii(JSON.stringify(pass)),
    "en.lproj/pass.strings": stringsFile(unique.map((w) => [w[0], w[0]])),
    "es.lproj/pass.strings": stringsFile(unique.map((w) => [w[0], w[1]])),
  };
}

/** A PNG's width in pixels, from its header; null for anything else. */
export function pngWidth(b: Uint8Array): number | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || png.some((v, i) => b[i] !== v)) return null;
  return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(16, false);
}

/** The drawn card as the pass's strip: 1125 wide is the 3x strip, 750 the 2x.
 *  Anything else is not a strip, and the pass goes without one. */
export function stripFile(picture: Uint8Array<ArrayBuffer> | null): Record<string, Bytes> {
  const width = picture && pngWidth(picture);
  if (width === 1125) return { "strip@3x.png": picture! };
  if (width === 750) return { "strip@2x.png": picture! };
  return {};
}

// ── Google ─────────────────────────────────────────────────────────────────

const localized = ([en, es]: Words) => ({ defaultValue: { language: "en", value: en }, ...(es === en ? {} : { translatedValues: [{ language: "es", value: es }] }) });

/** One class for every card: Google wants a class, and a card needs nothing from it. */
export const googleClassId = (issuerId: string) => `${issuerId}.mesita_visits_card`;
export const googleObjectId = (issuerId: string, membershipId: string) => `${issuerId}.${membershipId}`;

/** The card as a Google Wallet generic object. `hero` is the drawn card's
 *  address, or null while it is not ready. */
export function googleObject(c: PassCard, issuerId: string, images: { logo: string; hero: string | null }): Record<string, unknown> {
  const state = status(c);
  return {
    id: googleObjectId(issuerId, c.membershipId),
    classId: googleClassId(issuerId),
    // A card its guest left moves to Google's list of passes that ended.
    state: c.state === "left" ? "INACTIVE" : "ACTIVE",
    cardTitle: localized([c.placeName, c.placeName]),
    subheader: localized(W.title),
    header: localized(countVisits(c)),
    hexBackgroundColor: INK,
    logo: { sourceUri: { uri: images.logo }, contentDescription: localized(["Mesita", "Mesita"]) },
    ...(images.hero ? { heroImage: { sourceUri: { uri: images.hero }, contentDescription: localized(titleAt(c)) } } : {}),
    ...(c.url ? { barcode: { type: "QR_CODE", value: c.url, alternateText: W.show[0] } } : {}),
    textModulesData: [
      ...(c.rewardLine ? [{ id: "reward", header: "Reward", localizedHeader: localized(["Reward", "Recompensa"]), body: c.rewardLine }] : []),
      ...(state ? [{ id: "status", body: state[0], localizedBody: localized(state) }] : []),
      { id: "note", body: W.notPay[0], localizedBody: localized(W.notPay) },
      ...(c.poweredBy ? [{ id: "powered", body: W.powered[0] }] : []),
    ],
    linksModuleData: { uris: [{ id: "page", uri: c.pageUrl, localizedDescription: localized(W.page) }] },
  };
}
