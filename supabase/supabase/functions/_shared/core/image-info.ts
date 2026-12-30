// A photo's size and type, read from its first bytes.

/** The pixel size and type of a JPEG or PNG, from its header; null for
 *  anything else (the renderer draws nothing for a WebP and reports no
 *  error). Enough to refuse an upscale before any decoding. Pure. */
export function imageInfo(b: Uint8Array): { width: number; height: number; mime: "image/jpeg" | "image/png" } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
    return { width: v.getUint32(16), height: v.getUint32(20), mime: "image/png" };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      // Start-of-frame markers carry the size; C4, C8 and CC are not frames.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: v.getUint16(i + 7), height: v.getUint16(i + 5), mime: "image/jpeg" };
      }
      i += 2 + v.getUint16(i + 2);
    }
  }
  return null;
}
