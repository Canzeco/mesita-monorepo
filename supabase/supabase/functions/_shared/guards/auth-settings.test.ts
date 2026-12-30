// auth-settings (MESITA-8207): a merge writes production's Auth settings, so
// what it may write is pinned: only what the push changed, never over a change
// made by hand, never a key outside the list.
import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { KEYS, parseSettings, patchBody, plan, readLive } from "./auth-settings.ts";

const file = { site_url: "https://a.example", jwt_exp: 3600, uri_allow_list: ["https://a.example/**", "app://**"] };

Deno.test("the repo's file parses", () => {
  parseSettings(Deno.readTextFileSync(new URL("../../../auth-settings.json", import.meta.url)));
});

Deno.test("an unknown key, a secret and a malformed value are refused", () => {
  assertThrows(() => parseSettings(`{"external_google_secret":"x"}`), Error, "unknown key");
  assertThrows(() => parseSettings(`{"site_urll":"https://a.example"}`), Error, "unknown key");
  assertThrows(() => parseSettings(`{"uri_allow_list":[]}`), Error, "not a valid");
  assertThrows(() => parseSettings(`{"uri_allow_list":["https://a.example,https://b.example"]}`), Error, "not a valid");
  assertThrows(() => parseSettings(`{"disable_signup":"false"}`), Error, "not a valid");
  assertEquals(Object.keys(KEYS).filter((k) => /secret|_pass$|auth_token|api_key|access_key|test_otp|_sid$/.test(k)), []);
});

Deno.test("production's answer keeps only listed keys", () => {
  assertEquals(readLive({ smtp_pass: "x", site_url: "https://a.example", uri_allow_list: "app://**, https://a.example/**", disable_signup: null }), {
    site_url: "https://a.example",
    uri_allow_list: ["app://**", "https://a.example/**"],
    disable_signup: false,
  });
});

Deno.test("the first push, with no file before it, writes nothing", () => {
  assertEquals(plan(file, null, { ...file, jwt_exp: 60 }), { apply: [], drift: ["jwt_exp"], unknown: [] });
  assertEquals(plan(file, null, { ...file, uri_allow_list: ["app://**", "https://a.example/**"] }), { apply: [], drift: [], unknown: [] });
});

Deno.test("a push writes what it changed, and only while production holds the old value", () => {
  const next = { ...file, uri_allow_list: ["app://**"] };
  assertEquals(plan(next, file, file).apply, ["uri_allow_list"]);
  assertEquals(patchBody(next, ["uri_allow_list"]), { uri_allow_list: "app://**" });
  // Changed by hand meanwhile: refused. Already there (a rerun): nothing to do.
  assertEquals(plan(next, file, { ...file, uri_allow_list: ["https://b.example"] }), { apply: [], drift: ["uri_allow_list"], unknown: [] });
  assertEquals(plan(next, file, next), { apply: [], drift: [], unknown: [] });
});

Deno.test("a key the push did not change, or production no longer has, is never written", () => {
  assertEquals(plan(file, file, { ...file, jwt_exp: 60 }), { apply: [], drift: ["jwt_exp"], unknown: [] });
  assertEquals(plan(file, file, { site_url: file.site_url, uri_allow_list: file.uri_allow_list }).unknown, ["jwt_exp"]);
});
