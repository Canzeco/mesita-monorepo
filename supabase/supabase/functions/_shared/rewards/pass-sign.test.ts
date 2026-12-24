// THE PROOF (MESITA-7706): a wallet pass can be signed in the Edge runtime.
//
// An Apple pass is built and signed with a throwaway certificate made here,
// then checked three ways: by reading the zip and the PKCS#7 back by hand, by
// `unzip -t`, and by `openssl cms -verify` against the throwaway authority.
// The two command-line checks run where the machine has the tools (CI and a
// developer's Mac do) and are skipped, out loud, where it does not. A Google
// save JWT is signed with a throwaway key and verified with its public half.
//
// Nothing here uses a Node module: Web Crypto and pass-der.ts only.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ascii, children, concat, readNode, readPem, unbase64, writePem } from "./pass-der.ts";
import { buildPkpass, readAppleSigner, readCert, signDetached } from "./pass-apple-sign.ts";
import { readGoogleSigner, signSaveJwt } from "./pass-google-sign.ts";
import { TEST_PASS_TYPE, TEST_TEAM, testAppleSecrets, testGoogleSecrets } from "./pass-fixtures.ts";

const RSA_SHA256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), (v) => v.toString(16).padStart(2, "0")).join("");

/** The files of a stored zip, read from its central directory. */
function unzip(zip: Uint8Array): Map<string, Uint8Array<ArrayBuffer>> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  assertEquals(view.getUint32(end, true), 0x06054b50, "the zip ends with its directory's end record");
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i += 1) {
    assertEquals(view.getUint32(at, true), 0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.set(name, zip.slice(data, data + size) as Uint8Array<ArrayBuffer>);
    at += 46 + nameLength;
  }
  return files;
}

async function has(tool: string): Promise<boolean> {
  try {
    return (await new Deno.Command(tool, { args: tool === "openssl" ? ["version"] : ["-v"], stdout: "null", stderr: "null" }).output()).success;
  } catch {
    return false;
  }
}

async function run(tool: string, args: string[]): Promise<{ ok: boolean; err: string }> {
  const out = await new Deno.Command(tool, { args, stdout: "null", stderr: "piped" }).output();
  return { ok: out.success, err: new TextDecoder().decode(out.stderr) };
}

const FILES = {
  "pass.json": ascii(JSON.stringify({ formatVersion: 1, passTypeIdentifier: TEST_PASS_TYPE, teamIdentifier: TEST_TEAM, serialNumber: "proof-1", organizationName: "Casa", description: "Visits card", storeCard: {} })),
  "icon.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]),
  "es.lproj/pass.strings": new Uint8Array([0xff, 0xfe, 0x22, 0x00]),
};

Deno.test("APPLE PASS: built and signed with a throwaway certificate, and the signature verifies", async () => {
  const secrets = await testAppleSecrets();
  const signer = await readAppleSigner(secrets.pem);
  assertEquals([signer.passTypeId, signer.teamId], [TEST_PASS_TYPE, TEST_TEAM], "the pass type and the team are read from the certificate");

  const pkpass = await buildPkpass(signer, FILES, new Date("2026-12-24T12:00:00Z"));
  const files = unzip(pkpass);
  assertEquals([...files.keys()].sort(), ["es.lproj/pass.strings", "icon.png", "manifest.json", "pass.json", "signature"]);

  // The manifest names every file by its SHA-1, and nothing else.
  const manifestBytes = files.get("manifest.json")!;
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Record<string, string>;
  assertEquals(Object.keys(manifest).sort(), Object.keys(FILES).sort());
  for (const [name, bytes] of Object.entries(FILES)) {
    assertEquals(files.get(name), bytes, `${name} is stored whole`);
    assertEquals(manifest[name], hex(await crypto.subtle.digest("SHA-1", bytes)), `${name}'s SHA-1`);
  }

  // The signature, read back by hand: ContentInfo > SignedData > SignerInfo.
  const [contentType, wrapped] = children(readNode(files.get("signature")!));
  assertEquals(hex(contentType.value), "2a864886f70d010702", "it is PKCS#7 signedData");
  const [, , encapsulated, certificates, signerInfos] = children(children(wrapped)[0]);
  assertEquals(children(encapsulated).length, 1, "detached: the manifest is not inside the signature");
  const carried = children(certificates).map((c) => hex(c.raw));
  assertEquals(carried, [hex(signer.cert), hex(signer.wwdr)], "it carries the pass certificate and the WWDR intermediate");

  const [, signerId, , signedAttributes, , signature] = children(children(signerInfos)[0]);
  const leaf = readCert(secrets.certDer);
  assertEquals(hex(signerId.value), hex(concat(leaf.issuer, leaf.serial)), "the signer is named by the certificate's issuer and serial");
  const digest = children(signedAttributes).map((a) => children(a)).find(([type]) => hex(type.value) === "2a864886f70d010904")!;
  assertEquals(hex(children(digest[1])[0].value), hex(await crypto.subtle.digest("SHA-256", manifestBytes)), "the signed digest is the manifest's SHA-256");

  const publicKey = await crypto.subtle.importKey("spki", leaf.spki, RSA_SHA256, false, ["verify"]);
  const signed = concat(new Uint8Array([0x31]), signedAttributes.raw.slice(1));
  assert(await crypto.subtle.verify(RSA_SHA256, publicKey, signature.value, signed), "the RSA signature over the signed attributes verifies with the certificate's key");

  // The same pass, checked by the tools Apple's own guide uses.
  const openssl = await has("openssl");
  const unzipTool = await has("unzip");
  if (!openssl || !unzipTool) console.warn(`pass-sign: skipped the command-line checks (openssl: ${openssl}, unzip: ${unzipTool})`);
  const dir = await Deno.makeTempDir();
  try {
    await Deno.writeFile(`${dir}/card.pkpass`, pkpass);
    await Deno.writeFile(`${dir}/manifest.json`, manifestBytes);
    await Deno.writeFile(`${dir}/signature`, files.get("signature")!);
    await Deno.writeTextFile(`${dir}/wwdr.pem`, secrets.pem.wwdr);
    if (unzipTool) {
      const tested = await run("unzip", ["-t", `${dir}/card.pkpass`]);
      assert(tested.ok, `unzip -t: ${tested.err}`);
    }
    if (openssl) {
      const verify = (content: string) => run("openssl", ["cms", "-verify", "-binary", "-inform", "DER", "-in", `${dir}/signature`, "-content", content, "-CAfile", `${dir}/wwdr.pem`, "-purpose", "any", "-out", `${dir}/out`]);
      const good = await verify(`${dir}/manifest.json`);
      assert(good.ok, `openssl cms -verify: ${good.err}`);
      await Deno.writeFile(`${dir}/tampered.json`, concat(manifestBytes, ascii(" ")));
      assert(!(await verify(`${dir}/tampered.json`)).ok, "openssl refuses a manifest that was changed after signing");
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("APPLE PASS: the key reads from PKCS#1 and from a pasted secret; a wrong key or an expired certificate makes no signer", async () => {
  const secrets = await testAppleSecrets();
  // "BEGIN RSA PRIVATE KEY" is the PKCS#1 key inside the PKCS#8 one.
  const pkcs1 = children(readNode(readPem(secrets.pem.key).der))[2].value;
  const signer = await readAppleSigner({ ...secrets.pem, key: writePem("RSA PRIVATE KEY", pkcs1) });
  const signature = await signDetached(signer, ascii("{}"), new Date());
  assertEquals(readNode(signature).raw.length, signature.length, "one whole DER element");

  // A dashboard may flatten the line breaks, or keep them as a written \n.
  const flat = (pem: string) => pem.trim().replace(/\n/g, "\\n");
  const pasted = await readAppleSigner({ cert: flat(secrets.pem.cert), key: flat(secrets.pem.key), wwdr: `Bag Attributes\n    friendlyName: x\n${secrets.pem.wwdr}` });
  assertEquals(pasted.passTypeId, TEST_PASS_TYPE);

  const other = await testAppleSecrets();
  await assertRejects(() => readAppleSigner({ ...secrets.pem, key: other.pem.key }), Error, "not the certificate's key");
  const expired = await testAppleSecrets({ notAfter: new Date(Date.now() - 3_600_000) });
  await assertRejects(() => readAppleSigner(expired.pem), Error, "expired");
  await assertRejects(() => readAppleSigner({ ...secrets.pem, cert: secrets.pem.wwdr }), Error, "not a Pass Type ID certificate");
});

Deno.test("GOOGLE WALLET: the save JWT is RS256 and verifies with the throwaway key", async () => {
  const secrets = await testGoogleSecrets();
  const signer = await readGoogleSigner(secrets.json, secrets.issuerId);
  const jwt = await signSaveJwt(signer, { genericObjects: [{ id: `${secrets.issuerId}.proof` }] }, ["https://rewards.mesita.ai"], new Date("2026-12-24T12:00:00Z"));
  const [head, body, signature] = jwt.split(".");
  const decode = (s: string) => unbase64(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
  assertEquals(JSON.parse(new TextDecoder().decode(decode(head))), { alg: "RS256", typ: "JWT" });
  assertEquals(JSON.parse(new TextDecoder().decode(decode(body))), {
    iss: "wallet@mesita-tests.iam.gserviceaccount.com",
    aud: "google",
    typ: "savetowallet",
    iat: Date.parse("2026-12-24T12:00:00Z") / 1000,
    origins: ["https://rewards.mesita.ai"],
    payload: { genericObjects: [{ id: `${secrets.issuerId}.proof` }] },
  });
  assert(await crypto.subtle.verify(RSA_SHA256, secrets.publicKey, decode(signature), ascii(`${head}.${body}`)), "the signature verifies");
  assert(!await crypto.subtle.verify(RSA_SHA256, secrets.publicKey, decode(signature), ascii(`${head}.${body}x`)), "and only over what was signed");

  await assertRejects(() => readGoogleSigner("not json", secrets.issuerId), Error, "not JSON");
  await assertRejects(() => readGoogleSigner(secrets.json, "abc"), Error, "not a number");
});
