import * as aes from "aes-js";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import kv from "expo-sqlite/kv-store";

// Two stores. `plain` holds preferences only (the chosen location, "seen"
// marks). `secret` holds anything personal: Supabase's LargeSecureStore
// pattern, the key in the Keychain / Keystore and the sealed text in SQLite.
// One key for the app; each write seals with the platform's own AES-GCM
// (expo-crypto) under a fresh nonce kept beside the text, so a value is
// replaced in one write and a kill cannot leave half of it.

export const plain = {
  get: (name: string) => kv.getItem(name),
  set: (name: string, value: string) => kv.setItem(name, value),
  remove: (name: string) => kv.removeItem(name),
};

const KEY_NAME = "mesita.storage.key";
type Key = { bytes: Uint8Array; sealing: Crypto.AESEncryptionKey };
let key: Promise<Key> | null = null;

async function loadKey(): Promise<Key> {
  const stored = await SecureStore.getItemAsync(KEY_NAME);
  let bytes: Uint8Array;
  // aes-js hands back a plain array, which the native import refuses: every
  // launch after the first failed every read and write (MESITA-6328).
  if (stored) bytes = Uint8Array.from(aes.utils.hex.toBytes(stored));
  else {
    bytes = Crypto.getRandomValues(new Uint8Array(32));
    await SecureStore.setItemAsync(KEY_NAME, aes.utils.hex.fromBytes(bytes), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
  return { bytes, sealing: await Crypto.AESEncryptionKey.import(bytes) };
}

function getKey(): Promise<Key> {
  key ??= loadKey().catch((err) => {
    key = null;
    throw err;
  });
  return key;
}

// "g1:" + base64(nonce | text | tag). GCM checks the tag, so a key lost with
// the Keychain, or a changed byte, fails to open instead of reading as noise.
const SEALED = "g1:";

async function seal(value: string): Promise<string> {
  const { sealing } = await getKey();
  const sealed = await Crypto.aesEncryptAsync(new TextEncoder().encode(value), sealing);
  return SEALED + (await sealed.combined("base64"));
}

async function open(stored: string): Promise<string> {
  const { sealing } = await getKey();
  const bytes = await Crypto.aesDecryptAsync(Crypto.AESSealedData.fromCombined(stored.slice(SEALED.length)), sealing);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

// Before MESITA-5407 a value was "counterHex:textHex", AES-CTR through aes-js,
// its plaintext starting with this mark. Still read, so nobody is signed out
// by the update; the next write of that name seals it natively. Reading is
// all aes-js does here (no rewrite on read: it could undo a concurrent set).
const LEGACY_MARK = "mesita1:";

async function openLegacy(stored: string): Promise<string | null> {
  const [counter, text] = stored.split(":");
  const ctr = new aes.ModeOfOperation.ctr((await getKey()).bytes, new aes.Counter(aes.utils.hex.toBytes(counter)));
  const value = aes.utils.utf8.fromBytes(ctr.decrypt(aes.utils.hex.toBytes(text)));
  // A key lost with the Keychain decrypts to noise.
  return value.startsWith(LEGACY_MARK) ? value.slice(LEGACY_MARK.length) : null;
}

export const secret = {
  async get(name: string): Promise<string | null> {
    const stored = await kv.getItem(name);
    if (!stored) return null;
    try {
      return stored.startsWith(SEALED) ? await open(stored) : await openLegacy(stored);
    } catch {
      return null;
    }
  },
  async set(name: string, value: string): Promise<void> {
    await kv.setItem(name, await seal(value));
  },
  remove: (name: string) => kv.removeItem(name),
};
