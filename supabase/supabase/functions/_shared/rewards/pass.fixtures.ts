// Throwaway keys and certificates for the wallet pass tests (MESITA-7706).
// Made fresh in each test run and never stored: no real certificate, Apple's
// or Mesita's, is in the repo. Only tests import this file.

import { ascii, type Bytes, concat, int, NULL, octets, oid, seq, tlv, utcTime, writePem } from "./pass-der.ts";

const RSA_SHA256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const SHA256_WITH_RSA = "1.2.840.113549.1.1.11";

export const newKeyPair = (): Promise<CryptoKeyPair> =>
  crypto.subtle.generateKey({ ...RSA_SHA256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);

export const exported = async (format: "pkcs8" | "spki", key: CryptoKey): Promise<Bytes> => new Uint8Array(await crypto.subtle.exportKey(format, key));

/** An X.509 name from OID and value pairs. */
const nameOf = (pairs: [string, string][]): Bytes => seq(...pairs.map(([type, value]) => tlv(0x31, seq(oid(type), tlv(0x0c, ascii(value))))));

/** One certificate, signed by `signWith`. `ca` marks it as one that may sign others. */
export async function makeCert(c: { subject: [string, string][]; issuer: [string, string][]; publicKey: CryptoKey; signWith: CryptoKey; serial: number; ca?: boolean; notAfter?: Date }): Promise<Bytes> {
  const algorithm = seq(oid(SHA256_WITH_RSA), NULL);
  const yes = tlv(0x01, new Uint8Array([0xff]));
  const tbs = seq(
    tlv(0xa0, int(2)),
    int(c.serial),
    algorithm,
    nameOf(c.issuer),
    seq(utcTime(new Date(Date.now() - 86_400_000)), utcTime(c.notAfter ?? new Date(Date.now() + 86_400_000))),
    nameOf(c.subject),
    await exported("spki", c.publicKey),
    ...(c.ca ? [tlv(0xa3, seq(seq(oid("2.5.29.19"), yes, octets(seq(yes)))))] : []),
  );
  const signature = new Uint8Array(await crypto.subtle.sign(RSA_SHA256, c.signWith, tbs));
  return seq(tbs, algorithm, tlv(0x03, concat(new Uint8Array([0]), signature)));
}

export const TEST_PASS_TYPE = "pass.test.mesita.rewards";
export const TEST_TEAM = "TESTTEAM01";

/** A stand-in for Apple's WWDR intermediate and a Pass Type ID certificate
 *  it signed, as the three PEM secrets the signer reads. */
export async function testAppleSecrets(over: { notAfter?: Date } = {}) {
  const authority = await newKeyPair();
  const leaf = await newKeyPair();
  const authorityName: [string, string][] = [["2.5.4.3", "Throwaway WWDR"], ["2.5.4.10", "Mesita tests"]];
  const wwdr = await makeCert({ subject: authorityName, issuer: authorityName, publicKey: authority.publicKey, signWith: authority.privateKey, serial: 1, ca: true });
  const cert = await makeCert({
    subject: [["0.9.2342.19200300.100.1.1", TEST_PASS_TYPE], ["2.5.4.3", `Pass Type ID: ${TEST_PASS_TYPE}`], ["2.5.4.11", TEST_TEAM]],
    issuer: authorityName,
    publicKey: leaf.publicKey,
    signWith: authority.privateKey,
    serial: 0x7706,
    notAfter: over.notAfter,
  });
  return {
    leaf,
    certDer: cert,
    pem: { cert: writePem("CERTIFICATE", cert), key: writePem("PRIVATE KEY", await exported("pkcs8", leaf.privateKey)), wwdr: writePem("CERTIFICATE", wwdr) },
  };
}

/** A stand-in for a Google service account's JSON key file, and its public key. */
export async function testGoogleSecrets() {
  const pair = await newKeyPair();
  const json = JSON.stringify({ type: "service_account", client_email: "wallet@mesita-tests.iam.gserviceaccount.com", private_key: writePem("PRIVATE KEY", await exported("pkcs8", pair.privateKey)) });
  return { json, issuerId: "3388000000012345678", publicKey: pair.publicKey };
}
