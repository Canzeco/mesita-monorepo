// The little of ASN.1 DER and PEM that signing a wallet pass needs
// (MESITA-7706). Apple wants a PKCS#7 signature made with a certificate, and
// the Edge runtime has Web Crypto and no OpenSSL, so the envelope is written
// here by hand: tag, length, value. Pure, no imports, nothing from Node.

export type Bytes = Uint8Array<ArrayBuffer>;

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const ascii = (s: string): Bytes => new TextEncoder().encode(s);

// ── Writing ────────────────────────────────────────────────────────────────

function lengthOf(n: number): Bytes {
  if (n < 0x80) return new Uint8Array([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

/** One element: its tag, the length of what follows, and that. */
export function tlv(tag: number, ...body: Uint8Array[]): Bytes {
  const value = concat(...body);
  return concat(new Uint8Array([tag]), lengthOf(value.length), value);
}

export const seq = (...body: Uint8Array[]): Bytes => tlv(0x30, ...body);
export const octets = (b: Uint8Array): Bytes => tlv(0x04, b);
export const NULL: Bytes = new Uint8Array([0x05, 0x00]);

/** A SET OF, in DER's order: its members sorted by their own bytes. */
export function setOf(tag: number, ...members: Uint8Array[]): Bytes {
  const sorted = [...members].sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  });
  return tlv(tag, ...sorted);
}

/** A small whole number, 0 and up. */
export function int(n: number): Bytes {
  const bytes: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  if (bytes.length === 0 || bytes[0] >= 0x80) bytes.unshift(0);
  return tlv(0x02, new Uint8Array(bytes));
}

export function oid(dotted: string): Bytes {
  const [a, b, ...rest] = dotted.split(".").map(Number);
  const bytes = [a * 40 + b];
  for (const n of rest) {
    const group = [n % 128];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) group.unshift(0x80 | (v % 128));
    bytes.push(...group);
  }
  return tlv(0x06, new Uint8Array(bytes));
}

/** UTCTime, to the second: what a certificate and a signing time carry until 2050. */
export function utcTime(at: Date): Bytes {
  const p = (n: number) => String(n).padStart(2, "0");
  return tlv(0x17, ascii(`${p(at.getUTCFullYear() % 100)}${p(at.getUTCMonth() + 1)}${p(at.getUTCDate())}${p(at.getUTCHours())}${p(at.getUTCMinutes())}${p(at.getUTCSeconds())}Z`));
}

// ── Reading ────────────────────────────────────────────────────────────────

export type Node = { tag: number; /** The whole element, header included. */ raw: Bytes; /** What the header announces. */ value: Bytes };

/** The element that starts at `at`. Throws on anything cut short. */
export function readNode(der: Uint8Array, at = 0): Node {
  if (at + 2 > der.length) throw new Error("der: cut short");
  let length = der[at + 1];
  let head = 2;
  if (length >= 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4 || at + 2 + count > der.length) throw new Error("der: bad length");
    length = 0;
    for (let i = 0; i < count; i += 1) length = length * 256 + der[at + 2 + i];
    head += count;
  }
  const end = at + head + length;
  if (end > der.length) throw new Error("der: cut short");
  return { tag: der[at], raw: der.slice(at, end), value: der.slice(at + head, end) };
}

/** The elements inside a constructed one, in order. */
export function children(node: Pick<Node, "value">): Node[] {
  const out: Node[] = [];
  for (let at = 0; at < node.value.length;) {
    const child = readNode(node.value, at);
    out.push(child);
    at += child.raw.length;
  }
  return out;
}

// ── PEM ────────────────────────────────────────────────────────────────────

export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function unbase64(text: string): Bytes {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}

/** The first PEM block's label and bytes. A secret pasted into a dashboard
 *  loses its line breaks or gets them as a written "\n", and an export from a
 *  keychain carries "Bag Attributes" before the block: all three read. A text
 *  with no block at all is read as bare base64. */
export function readPem(text: string): { label: string; der: Bytes } {
  const clean = text.replace(/\\n/g, "\n");
  const block = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(clean);
  const body = (block ? block[2] : clean).replace(/[^A-Za-z0-9+/=]/g, "");
  if (!body) throw new Error("pem: empty");
  return { label: block ? block[1] : "", der: unbase64(body) };
}

export function writePem(label: string, der: Uint8Array): string {
  const lines = base64(der).match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}
