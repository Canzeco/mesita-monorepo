import { describe, expect, it } from "vitest";

import { EFError } from "@/lib/api/_invoke";
import { readGiftAnswer, type GiftPreviewResult } from "@/lib/gift-preview";
import { giftView } from "@/lib/gift-view";

// THE MONEY RULE (MESITA-6439): a gift link on the web never shows an amount
// that can be taken unless the link is open, and Take only ever leads to the
// download page. A taken-back link says Taken back and nothing else
// (MESITA-6455): no amount, no Take, even if an amount came with it.

const gift = { amount_cents: 10000, currency: "MXN", placeName: "Orinoco", placePhoto: null, senderName: "Ana", senderPhoto: null };

describe("a gift link on the web", () => {
  it("shows no amount, no Take and no Sent for a gone, failed or unknown link", () => {
    const answers: (GiftPreviewResult | null)[] = [
      { kind: "gone" },
      { kind: "error" },
      readGiftAnswer(new EFError("That link isn't here.", { fn: "consumer-gift-preview-get", code: "gone", status: 404 })),
      readGiftAnswer(new EFError("token must be a credit link's key", { fn: "consumer-gift-preview-get", status: 400 })),
      readGiftAnswer(new EFError("boom", { fn: "consumer-gift-preview-get", status: 500 })),
      { kind: "taken_back" },
      readGiftAnswer({ gift: { status: "taken_back" } }),
      readGiftAnswer({ gift: { ...gift, status: "taken_back", amount_cents: 10000, currency: "MXN", place: null } }),
      readGiftAnswer({ gift: { status: "expired", amount_cents: 10000, currency: "MXN", place: null } }),
      readGiftAnswer({ gift: { amount_cents: 10000, currency: "MXN", place: null } }),
      readGiftAnswer(null),
      null,
    ];
    for (const answer of answers) {
      const view = giftView(answer);
      expect(view.amountLabel, JSON.stringify(answer)).toBeNull();
      expect(view.canTake).toBe(false);
      expect(view.takeHref).toBeNull();
      expect(view.statusWord).not.toBe("Sent");
    }
    expect(giftView(readGiftAnswer(new EFError("x", { fn: "f", code: "gone", status: 404 }))).state).toBe("gone");
    expect(giftView(readGiftAnswer(new EFError("x", { fn: "f", status: 503 }))).state).toBe("error");
  });

  it("says Taken back for a taken-back gift, with no amount and no Take", () => {
    for (const answer of [
      { gift: { status: "taken_back" } },
      { gift: { status: "taken_back", amount_cents: 10000, currency: "MXN", place: { name: "Orinoco" } } },
    ]) {
      const read = readGiftAnswer(answer);
      expect(read).toEqual({ kind: "taken_back" });
      const view = giftView(read);
      expect(view.state).toBe("taken_back");
      expect(view.statusWord).toBe("Taken back");
      expect(view.amountLabel).toBeNull();
      expect(view.canTake).toBe(false);
      expect(view.takeHref).toBeNull();
    }
  });

  it("says Received for a claimed gift, with no Take", () => {
    const view = giftView(readGiftAnswer({ gift: { status: "claimed", amount_cents: 10000, currency: "MXN", place: { name: "Orinoco" } } }));
    expect(view.statusWord).toBe("Received");
    expect(view.canTake).toBe(false);
    expect(view.takeHref).toBeNull();
  });

  it("says Sent for an open gift, and Take leads only to the download page", () => {
    const view = giftView(readGiftAnswer({ gift: { status: "open", amount_cents: 10000, currency: "MXN", place: { name: "Orinoco" } } }));
    expect(view.statusWord).toBe("Sent");
    expect(view.canTake).toBe(true);
    expect(view.takeHref).toBe("/app");
    expect(view.amountLabel).toContain("100");
  });
});
