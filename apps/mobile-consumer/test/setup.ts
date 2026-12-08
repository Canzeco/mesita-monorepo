// What a phone has and jest does not.

process.env.EXPO_PUBLIC_SUPABASE_URL = "https://stub.supabase.co";
process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public-key";

jest.mock("expo-sqlite/kv-store", () => {
  const items = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      items,
      getItem: async (k: string) => items.get(k) ?? null,
      setItem: async (k: string, v: string) => void items.set(k, v),
      removeItem: async (k: string) => void items.delete(k),
    },
  };
});

jest.mock("expo-secure-store", () => {
  const items = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (k: string) => items.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void items.set(k, v),
  };
});

// expo-crypto's AES is native AES-GCM: here node's, same layout (nonce 12 |
// text | tag 16, base64 when a string).
jest.mock("expo-crypto", () => {
  const node = jest.requireActual("node:crypto");
  const bytesOf = (b: string | Uint8Array) => (typeof b === "string" ? Buffer.from(b, "base64") : Buffer.from(b));
  const sealed = (combined: Buffer) => ({
    combined: async (encoding?: "base64") => (encoding === "base64" ? combined.toString("base64") : new Uint8Array(combined)),
  });
  return {
    getRandomValues: (a: Uint8Array) => node.webcrypto.getRandomValues(a),
    randomUUID: () => node.randomUUID(),
    // Like the native module: bytes or a string, never a plain array
    // (MESITA-6328: "cannot be cast to type Either<Data, String>").
    AESEncryptionKey: {
      import: async (bytes: Uint8Array) => {
        if (!(bytes instanceof Uint8Array)) throw new Error("ERR_ARGUMENT_CAST: Type must be either: Data or String");
        return { bytes: Buffer.from(bytes) };
      },
    },
    AESSealedData: { fromCombined: (combined: string | Uint8Array) => ({ combined: bytesOf(combined) }) },
    aesEncryptAsync: async (plaintext: Uint8Array, key: { bytes: Buffer }) => {
      const iv = node.randomBytes(12);
      const cipher = node.createCipheriv("aes-256-gcm", key.bytes, iv);
      const text = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
      return sealed(Buffer.concat([iv, text, cipher.getAuthTag()]));
    },
    aesDecryptAsync: async (data: { combined: Buffer }, key: { bytes: Buffer }) => {
      const all = data.combined;
      const decipher = node.createDecipheriv("aes-256-gcm", key.bytes, all.subarray(0, 12));
      decipher.setAuthTag(all.subarray(all.length - 16));
      return new Uint8Array(Buffer.concat([decipher.update(all.subarray(12, all.length - 16)), decipher.final()]));
    },
  };
});

jest.mock("@sentry/react-native", () => ({ init: jest.fn(), captureException: jest.fn() }));

jest.mock("expo-updates", () => ({
  isEnabled: true,
  isEmergencyLaunch: false,
  updateId: "update-1",
  checkForUpdateAsync: jest.fn(async () => ({ isAvailable: false })),
  fetchUpdateAsync: jest.fn(async () => ({})),
  reloadAsync: jest.fn(async () => undefined),
}));

jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove: () => undefined }) }));
jest.mock("expo-haptics", () => ({ selectionAsync: async () => undefined }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({ type: "opened" })) }));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("react-native-safe-area-context", () => jest.requireActual("react-native-safe-area-context/jest/mock").default);
