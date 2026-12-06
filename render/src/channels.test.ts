import assert from "node:assert/strict";
import test from "node:test";
import { channelFromUrl, priceLevelFromGoogle } from "./channels.ts";

test("an Instagram profile is not stored as the website", () => {
  assert.deepEqual(channelFromUrl("https://www.instagram.com/pujol/"), {
    key: "instagram_url",
    url: "https://www.instagram.com/pujol",
  });
  assert.equal(channelFromUrl("https://www.instagram.com/p/Cabc123/"), null);
});

test("OpenTable is its own domains and an Instagram path is read from the URL host", () => {
  assert.equal(channelFromUrl("https://www.opentable.com.mx/r/pujol")?.key, "opentable_url");
  assert.equal(channelFromUrl("https://opentable.evil.com/r/pujol")?.key, "website_url");
  assert.equal(channelFromUrl("https://pujol.com.mx/menu?next=instagram.com/pujol")?.key, "website_url");
});

test("a Facebook page is kept and a reserved path is dropped", () => {
  assert.equal(channelFromUrl("https://m.facebook.com/pujolmx")?.key, "facebook_url");
  assert.equal(channelFromUrl("https://www.facebook.com/events/123456789"), null);
});

test("WhatsApp, a review site and the dropped channels are not the website (MESITA-4569)", () => {
  assert.equal(channelFromUrl("https://wa.me/525500000000"), null);
  assert.equal(channelFromUrl("https://www.tripadvisor.com/Restaurant_Review"), null);
  for (const url of ["https://x.com/pujol", "https://www.threads.net/@pujol", "https://resy.com/pujol", "https://didifood.com/pujol", "https://www.reddit.com/r/pujol"]) {
    assert.equal(channelFromUrl(url), null, url);
  }
  assert.equal(channelFromUrl("https://pujol.com.mx/menu")?.key, "website_url");
});

test("Google price levels are 1 through 4", () => {
  assert.equal(priceLevelFromGoogle("PRICE_LEVEL_INEXPENSIVE"), 1);
  assert.equal(priceLevelFromGoogle("PRICE_LEVEL_MODERATE"), 2);
  assert.equal(priceLevelFromGoogle("PRICE_LEVEL_EXPENSIVE"), 3);
  assert.equal(priceLevelFromGoogle("PRICE_LEVEL_VERY_EXPENSIVE"), 4);
  assert.equal(priceLevelFromGoogle("PRICE_LEVEL_UNSPECIFIED"), null);
});
