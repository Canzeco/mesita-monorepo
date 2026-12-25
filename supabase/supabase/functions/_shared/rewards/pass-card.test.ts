// The right card in the right wallet (MESITA-7706). Google's save link is a
// JWT anyone can read and only Mesita can sign: it must verify with the
// service account's key and name THIS guest's card, never another's. The
// card Google and Apple hold must be the guest's own count and code, and
// must carry nothing that names the guest.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { passAuthToken } from "./card-code.ts";
import { googleSaveLink } from "./pass-build.ts";
import { applePassFiles, googleClassId, googleObject, type PassCard, stripFile } from "./pass-card.ts";
import { ascii, unbase64 } from "./pass-der.ts";
import { GOOGLE_SAVE_ORIGIN, readGoogleSigner } from "./pass-google-sign.ts";
import { testGoogleSecrets } from "./pass.fixtures.ts";

const ANA = "11111111-2222-4333-8444-555555555555";
const BETO = "22222222-2222-4333-8444-555555555555";
const card = (over: Partial<PassCard> = {}): PassCard => ({
  membershipId: ANA, placeName: 'Casa "Lola"', visits: 3, visitsToFill: 8, state: "active", url: `https://service.mesita.ai/card/r1.${ANA}.0.sig`,
  rewardLine: "A free coffee", poweredBy: true, pageUrl: "https://rewards.mesita.ai/99999999-2222-4333-8444-555555555555", near: { lat: 19.4, lng: -99.1 }, ...over,
});
const RSA_SHA256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const decode = (s: string) => unbase64(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
const utf16 = (b: Uint8Array) => new TextDecoder("utf-16le").decode(b.subarray(2));

Deno.test("GOOGLE: the save link verifies with the test key and carries this guest's card", async () => {
  const secrets = await testGoogleSecrets();
  const signer = await readGoogleSigner(secrets.json, secrets.issuerId);
  const object = googleObject(card(), signer.issuerId, { logo: "https://rewards.mesita.ai/apple-icon", hero: "https://x/hero.png" });
  const link = await googleSaveLink(signer, object, "https://rewards.mesita.ai");
  assert(link.startsWith(GOOGLE_SAVE_ORIGIN));
  assert(link.length < 1800, `Google takes a save link of 1,800 characters at most; this one is ${link.length}`);

  const [head, body, signature] = link.slice(GOOGLE_SAVE_ORIGIN.length).split(".");
  assert(await crypto.subtle.verify(RSA_SHA256, secrets.publicKey, decode(signature), ascii(`${head}.${body}`)), "signed by the service account's key");
  const claims = JSON.parse(new TextDecoder().decode(decode(body)));
  assertEquals([claims.iss, claims.aud, claims.typ, claims.origins], ["wallet@mesita-tests.iam.gserviceaccount.com", "google", "savetowallet", ["https://rewards.mesita.ai"]]);
  assertEquals(claims.payload, { genericObjects: [{ id: `${secrets.issuerId}.${ANA}`, classId: googleClassId(secrets.issuerId) }] }, "it names Ana's card and no other");

  // Another guest's link, signed by the same key, names another card.
  const betos = await googleSaveLink(signer, googleObject(card({ membershipId: BETO }), signer.issuerId, { logo: "l", hero: null }), "https://rewards.mesita.ai");
  const betosClaims = JSON.parse(new TextDecoder().decode(decode(betos.slice(GOOGLE_SAVE_ORIGIN.length).split(".")[1])));
  assertEquals(betosClaims.payload.genericObjects[0].id, `${secrets.issuerId}.${BETO}`);

  // What Google holds under that id is her card: her count, her code.
  assertEquals(object.id, `${secrets.issuerId}.${ANA}`);
  assertEquals((object.header as { defaultValue: { value: string } }).defaultValue.value, "3 of 8 visits");
  assertEquals((object.barcode as { value: string }).value, card().url);
  assertEquals(object.state, "ACTIVE");
  const text = JSON.stringify(object);
  assert(text.includes("A free coffee") && text.includes("Powered by Mesita") && text.includes("3 de 8 visitas"));
  // A card with no QR shows none; Premier takes the Mesita line off.
  const quiet = googleObject(card({ state: "paused", url: null, poweredBy: false }), signer.issuerId, { logo: "l", hero: null });
  assertEquals([quiet.barcode, quiet.heroImage, JSON.stringify(quiet).includes("Powered by Mesita")], [undefined, undefined, false]);
  assertEquals(googleObject(card({ state: "left", url: null }), signer.issuerId, { logo: "l", hero: null }).state, "INACTIVE");
});

Deno.test("APPLE: pass.json is this guest's card, with its own token, and names no guest", async () => {
  const token = await passAuthToken("s", ANA, 0);
  const files = applePassFiles(card(), { passTypeId: "pass.test", teamId: "TEAM", webServiceUrl: "https://x.supabase.co/functions/v1/public-reward-pass-serve/", authToken: token });
  assertEquals(Object.keys(files).sort(), ["en.lproj/pass.strings", "es.lproj/pass.strings", "pass.json"]);
  const pass = JSON.parse(new TextDecoder().decode(files["pass.json"]));
  assertEquals([pass.serialNumber, pass.authenticationToken, pass.passTypeIdentifier, pass.teamIdentifier], [ANA, token, "pass.test", "TEAM"]);
  assert(pass.authenticationToken.length >= 16, "Apple asks for 16 characters or more");
  assertEquals(pass.barcodes, [{ format: "PKBarcodeFormatQR", message: card().url, messageEncoding: "iso-8859-1", altText: "Show this to the staff" }]);
  assertEquals(pass.storeCard.headerFields[0].value, "3 of 8");
  assertEquals(pass.locations, [{ latitude: 19.4, longitude: -99.1, relevantText: 'Visits card at Casa "Lola"' }]);
  assertEquals(pass.storeCard.auxiliaryFields.map((f: { value: string }) => f.value), ["Powered by Mesita"]);
  // Every English text has its Spanish, and a quote in a place's name survives.
  const es = utf16(files["es.lproj/pass.strings"]);
  assert(es.includes('"3 of 8" = "3 de 8";') && es.includes('"VISITS" = "VISITAS";') && es.includes('"Visits card at Casa \\"Lola\\"" = "Tarjeta de visitas en Casa \\"Lola\\"";'), es);
  assertEquals([files["es.lproj/pass.strings"][0], files["es.lproj/pass.strings"][1]], [0xff, 0xfe], "UTF-16, with its byte order mark");
  assertEquals(Object.keys(pass).filter((k) => /name|email|phone|user/i.test(k)), ["organizationName"], "the place is named; the guest is not");

  const quiet = JSON.parse(new TextDecoder().decode(applePassFiles(card({ state: "left", url: null, near: null, poweredBy: false, rewardLine: null }), { passTypeId: "p", teamId: "t", webServiceUrl: "w", authToken: token })["pass.json"]));
  assertEquals([quiet.barcodes, quiet.locations, quiet.voided, quiet.storeCard.auxiliaryFields], [undefined, undefined, true, []]);

  // The strip is named by the size it was drawn at; anything else is left out.
  const png = (width: number) => {
    const b = new Uint8Array(24);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(b.buffer).setUint32(16, width);
    return b;
  };
  assertEquals([Object.keys(stripFile(png(1125))), Object.keys(stripFile(png(750))), Object.keys(stripFile(png(640))), Object.keys(stripFile(null))], [["strip@3x.png"], ["strip@2x.png"], [], []]);
});
