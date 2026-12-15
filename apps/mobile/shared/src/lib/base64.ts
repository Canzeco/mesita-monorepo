// Base64 to bytes, moved out of features/identity/avatar.ts (MESITA-6370).

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** React Native has no `atob`; this is the one place that needs it (the
 *  resized photo's bytes, read back out of expo-image-manipulator's base64). */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = BASE64.indexOf(clean[i]);
    const e2 = BASE64.indexOf(clean[i + 1]);
    const e3 = clean[i + 2] === undefined ? -1 : BASE64.indexOf(clean[i + 2]);
    const e4 = clean[i + 3] === undefined ? -1 : BASE64.indexOf(clean[i + 3]);
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (e3 >= 0) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (e4 >= 0) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes.subarray(0, p);
}
