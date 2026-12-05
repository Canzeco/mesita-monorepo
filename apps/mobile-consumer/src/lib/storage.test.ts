import * as aes from "aes-js";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import kv from "expo-sqlite/kv-store";

import { secret } from "@/lib/storage";

const raw = (kv as unknown as { items: Map<string, string> }).items;

test("a secret reads back, and is not in the clear", async () => {
  await secret.set("s", "Ana +52 55 1234");
  expect(await secret.get("s")).toBe("Ana +52 55 1234");
  expect(raw.get("s")).not.toContain("Ana");
});

test("the same value is never stored the same way twice", async () => {
  await secret.set("s", "same");
  const first = raw.get("s");
  await secret.set("s", "same");
  expect(raw.get("s")).not.toBe(first);
});

test("a value that cannot be decrypted is no value", async () => {
  raw.set("s", "00".repeat(16) + ":abcdef");
  expect(await secret.get("s")).toBeNull();
  raw.set("s", "garbage");
  expect(await secret.get("s")).toBeNull();
});

test("a sealed value that was changed is no value", async () => {
  await secret.set("s", "Ana");
  const sealed = raw.get("s")!;
  const flipped = sealed.slice(0, -2) + (sealed.endsWith("A=") ? "B=" : "A=");
  raw.set("s", flipped);
  expect(await secret.get("s")).toBeNull();
  raw.set("s", "g1:garbage");
  expect(await secret.get("s")).toBeNull();
});

test("a value written before native sealing still reads, and the next write seals it", async () => {
  await secret.set("warm", "key exists");
  const keyHex = (await SecureStore.getItemAsync("mesita.storage.key"))!;
  const counter = Crypto.getRandomValues(new Uint8Array(16));
  const ctr = new aes.ModeOfOperation.ctr(aes.utils.hex.toBytes(keyHex), new aes.Counter(counter));
  const text = ctr.encrypt(aes.utils.utf8.toBytes("mesita1:{\"session\":\"ñ\"}"));
  raw.set("old", `${aes.utils.hex.fromBytes(counter)}:${aes.utils.hex.fromBytes(text)}`);

  expect(await secret.get("old")).toBe('{"session":"ñ"}');
  await secret.set("old", "fresh");
  expect(raw.get("old")!.startsWith("g1:")).toBe(true);
  expect(await secret.get("old")).toBe("fresh");
});
