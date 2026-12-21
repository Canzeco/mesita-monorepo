// MESITA-7576: Business saves only a photo the caller uploaded to
// business-avatars under their own folder, and a name within bounds.
import { assertEquals } from "jsr:@std/assert@1";
import { cleanName, ownAvatarPath } from "./business-profile.ts";

const URL = "https://x.supabase.co";
const ME = "11111111-1111-4111-8111-111111111111";
const OBJ = `${ME}/1734700000000-22222222-2222-4222-8222-222222222222.jpg`;
const pub = (bucket: string, path: string) => `${URL}/storage/v1/object/public/${bucket}/${path}`;

Deno.test("own photo: the caller's business-avatars object is accepted", () => {
  assertEquals(ownAvatarPath(URL, ME, pub("business-avatars", OBJ)), OBJ);
});

Deno.test("own photo: another person's folder, the guest bucket or a foreign URL is refused", () => {
  const other = OBJ.replace(ME, "33333333-3333-4333-8333-333333333333");
  assertEquals(ownAvatarPath(URL, ME, pub("business-avatars", other)), null);
  assertEquals(ownAvatarPath(URL, ME, pub("consumer-avatars", OBJ)), null);
  assertEquals(ownAvatarPath(URL, ME, `https://evil.example/${OBJ}`), null);
  assertEquals(ownAvatarPath(URL, ME, pub("business-avatars", `${ME}/../x.jpg`)), null);
});

Deno.test("name: trimmed, empty clears, too long refused", () => {
  assertEquals(cleanName(undefined), undefined);
  assertEquals(cleanName("  Ana   María "), "Ana María");
  assertEquals(cleanName(""), null);
  assertEquals(cleanName("x".repeat(61)), "invalid");
  assertEquals(cleanName(7), "invalid");
});
