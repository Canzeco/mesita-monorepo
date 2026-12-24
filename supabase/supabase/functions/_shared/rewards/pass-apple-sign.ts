// Signing an Apple Wallet pass in the Edge runtime (MESITA-7706).
//
// A .pkpass is a zip of pass.json, its images, manifest.json (the SHA-1 of
// each file) and `signature`: a detached PKCS#7 (CMS SignedData) signature
// over manifest.json, made with Mesita's Pass Type ID certificate and carrying
// Apple's WWDR intermediate beside it. This file makes all three with Web
// Crypto and pass-der.ts: no OpenSSL, no Node module.
//
// pass-sign.test.ts is the proof: it signs with a throwaway certificate, then
// checks the signature itself and, where the machine has them, with openssl
// and unzip.

import { ascii, type Bytes, children, concat, int, type Node, NULL, octets, oid, readNode, readPem, seq, setOf, tlv, utcTime, writePem } from "./pass-der.ts";

const OID = {
  data: "1.2.840.113549.1.7.1",
  signedData: "1.2.840.113549.1.7.2",
  sha256: "2.16.840.1.101.3.4.2.1",
  rsa: "1.2.840.113549.1.1.1",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingTime: "1.2.840.113549.1.9.5",
  userId: "0.9.2342.19200300.100.1.1",
  orgUnit: "2.5.4.11",
} as const;

const RSA_SHA256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, "0")).join("");

// ── The certificate ────────────────────────────────────────────────────────

export type CertInfo = {
  /** The issuer's name and the serial, as the certificate spells them: a signature names its signer by these. */
  issuer: Bytes;
  serial: Bytes;
  /** SubjectPublicKeyInfo, as Web Crypto imports it. */
  spki: Bytes;
  notAfter: Date;
  /** One value of the subject's name, by its OID; null when it has none. */
  subject: (dotted: string) => string | null;
};

function timeOf(node: Node): Date {
  const s = new TextDecoder().decode(node.value);
  // UTCTime is YYMMDDhhmmssZ; GeneralizedTime carries the century.
  const full = node.tag === 0x17 ? `${Number(s.slice(0, 2)) >= 50 ? "19" : "20"}${s}` : s;
  return new Date(`${full.slice(0, 4)}-${full.slice(4, 6)}-${full.slice(6, 8)}T${full.slice(8, 10)}:${full.slice(10, 12)}:${full.slice(12, 14)}Z`);
}

/** What signing needs from an X.509 certificate. Throws on anything that is not one. */
export function readCert(der: Uint8Array): CertInfo {
  const tbs = children(children(readNode(der))[0]);
  // The version is optional and explicit: [0]. Skip it when it is there.
  const [serial, , issuer, validity, subject, spki] = tbs[0].tag === 0xa0 ? tbs.slice(1) : tbs;
  if (!spki || serial.tag !== 0x02 || issuer.tag !== 0x30 || subject.tag !== 0x30) throw new Error("cert: not an X.509 certificate");
  return {
    issuer: issuer.raw,
    serial: serial.raw,
    spki: spki.raw,
    notAfter: timeOf(children(validity)[1]),
    subject: (dotted) => {
      const want = oid(dotted);
      for (const rdn of children(subject)) {
        for (const pair of children(rdn)) {
          const [type, value] = children(pair);
          if (same(type.raw, want)) return new TextDecoder().decode(value.value);
        }
      }
      return null;
    },
  };
}

// ── The signer ─────────────────────────────────────────────────────────────

export type AppleSigner = {
  key: CryptoKey;
  /** The certificate and its key as PEM, for the connection that sends updates. */
  certPem: string;
  keyPem: string;
  cert: Bytes;
  info: CertInfo;
  /** Apple's WWDR intermediate, which signed `cert`. */
  wwdr: Bytes;
  /** Read from the certificate, so they can never disagree with it. */
  passTypeId: string;
  teamId: string;
};

/** A private key in PKCS#8, whichever of the two usual wrappings it came in. */
function pkcs8Of(pem: { label: string; der: Bytes }): Bytes {
  if (pem.label === "ENCRYPTED PRIVATE KEY") throw new Error("key: it is encrypted with a password; export it without one");
  if (pem.label === "RSA PRIVATE KEY") return seq(int(0), seq(oid(OID.rsa), NULL), octets(pem.der));
  // PKCS#8 opens with version 0 then the algorithm; PKCS#1 with version 0 then the modulus.
  const second = children(readNode(pem.der))[1];
  return second?.tag === 0x30 ? pem.der : seq(int(0), seq(oid(OID.rsa), NULL), octets(pem.der));
}

/** The signer from the three secrets, each a PEM text. Throws, with a reason
 *  that names no secret value, when they do not make one: a key that is not
 *  the certificate's, an expired certificate, a certificate that is not a
 *  Pass Type ID. */
export async function readAppleSigner(pem: { cert: string; key: string; wwdr: string }, now = new Date()): Promise<AppleSigner> {
  const cert = readPem(pem.cert).der;
  const info = readCert(cert);
  const wwdr = readPem(pem.wwdr).der;
  readCert(wwdr);
  const pkcs8 = pkcs8Of(readPem(pem.key));
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, RSA_SHA256, false, ["sign"]);
  const passTypeId = info.subject(OID.userId);
  const teamId = info.subject(OID.orgUnit);
  if (!passTypeId || !teamId) throw new Error("cert: its subject has no pass type id or no team id, so it is not a Pass Type ID certificate");
  if (info.notAfter.getTime() <= now.getTime()) throw new Error(`cert: it expired on ${info.notAfter.toISOString().slice(0, 10)}`);
  const probe = ascii("mesita-pass-signer");
  const pub = await crypto.subtle.importKey("spki", info.spki, RSA_SHA256, false, ["verify"]);
  if (!await crypto.subtle.verify(RSA_SHA256, pub, await crypto.subtle.sign(RSA_SHA256, key, probe), probe)) {
    throw new Error("key: it is not the certificate's key");
  }
  return { key, certPem: writePem("CERTIFICATE", cert), keyPem: writePem("PRIVATE KEY", pkcs8), cert, info, wwdr, passTypeId, teamId };
}

// ── The signature ──────────────────────────────────────────────────────────

const attribute = (type: string, value: Uint8Array) => seq(oid(type), tlv(0x31, value));
const sha256Id = () => seq(oid(OID.sha256), NULL);

/** A detached PKCS#7 signature over `content`, in DER: what a .pkpass calls
 *  `signature`. The signed attributes are the three Apple reads: the content
 *  type, the signing time and the content's SHA-256. */
export async function signDetached(signer: Pick<AppleSigner, "key" | "cert" | "info" | "wwdr">, content: Uint8Array<ArrayBuffer>, at: Date): Promise<Bytes> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", content));
  const attributes = [attribute(OID.contentType, oid(OID.data)), attribute(OID.signingTime, utcTime(at)), attribute(OID.messageDigest, octets(digest))];
  // What is signed is the attributes as a SET OF (0x31); what is stored is the
  // same bytes under the implicit tag [0] (0xa0).
  const signed = setOf(0x31, ...attributes);
  const signature = new Uint8Array(await crypto.subtle.sign(RSA_SHA256, signer.key, signed));
  const signerInfo = seq(
    int(1),
    seq(signer.info.issuer, signer.info.serial),
    sha256Id(),
    concat(new Uint8Array([0xa0]), signed.slice(1)),
    seq(oid(OID.rsa), NULL),
    octets(signature),
  );
  const signedData = seq(
    int(1),
    tlv(0x31, sha256Id()),
    seq(oid(OID.data)),
    tlv(0xa0, signer.cert, signer.wwdr),
    tlv(0x31, signerInfo),
  );
  return seq(oid(OID.signedData), tlv(0xa0, signedData));
}

// ── The zip ────────────────────────────────────────────────────────────────

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function fields(...parts: [size: 2 | 4, value: number][]): Bytes {
  const out = new Uint8Array(parts.reduce((n, [size]) => n + size, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [size, value] of parts) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return out;
}

/** A zip with every file stored, not compressed: the images are PNG already
 *  and the rest is a few hundred bytes. */
export function zipStore(files: readonly (readonly [name: string, bytes: Uint8Array])[], at: Date): Bytes {
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const date = ((Math.max(at.getUTCFullYear(), 1980) - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const local: Bytes[] = [];
  const central: Bytes[] = [];
  let offset = 0;
  for (const [name, bytes] of files) {
    const nameBytes = ascii(name);
    const shared: [2 | 4, number][] = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, nameBytes.length], [2, 0]];
    const header = concat(fields([4, 0x04034b50], ...shared), nameBytes);
    local.push(header, bytes as Bytes);
    central.push(fields([4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), nameBytes);
    offset += header.length + bytes.length;
  }
  const directory = concat(...central);
  const end = fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, directory.length], [4, offset], [2, 0]);
  return concat(...local, directory, end);
}

// ── The pass ───────────────────────────────────────────────────────────────

/** The .pkpass for these files: the manifest, its signature, zipped.
 *  `files` is everything but manifest.json and signature. */
export async function buildPkpass(signer: Pick<AppleSigner, "key" | "cert" | "info" | "wwdr">, files: Record<string, Uint8Array<ArrayBuffer>>, at = new Date()): Promise<Bytes> {
  const names = Object.keys(files).sort();
  const manifest: Record<string, string> = {};
  for (const name of names) manifest[name] = hex(await crypto.subtle.digest("SHA-1", files[name]));
  const manifestBytes = ascii(JSON.stringify(manifest));
  const signature = await signDetached(signer, manifestBytes, at);
  return zipStore([...names.map((n) => [n, files[n]] as const), ["manifest.json", manifestBytes], ["signature", signature]], at);
}
