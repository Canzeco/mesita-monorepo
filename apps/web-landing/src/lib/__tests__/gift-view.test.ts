import { describe, expect, it } from "vitest";

import { EFError } from "@/lib/api/_invoke";
import { readGiftAnswer, type GiftPreviewResult } from "@/lib/gift-preview";
import { giftView } from "@/lib/gift-view";

// THE MONEY RULE (MESITA-6439): a gift link on the web never shows an amount
// that can be taken unless the link is open, and Take only ever leads to the
// download page. A taken-back link answers `gone`, as an unknown one does.

const gift = { amount_cents: 10000, currency: "MXN", placeName: "Orinoco", placePhoto: null, senderName: "Ana", senderPhoto: null };

describe("a gift link on the web", () => {
  it("shows no amount, no Take and no Sent for a gone, failed or unknown link", () => {
    const answers: (GiftPreviewResult | null)[] = [
      { kind: "gone" },
      { kind: "error" },
      readGiftAnswer(new EFError("That link isn't here.", { fn: "consumer-gift-preview-get", code: "gone", status: 404 })),
      readGiftAnswer(new EFError("token must be a credit link's key", { fn: "consumer-gift-preview-get", status: 400 })),
      readGiftAnswer(new EFError("boom", { fn: "consumer-gift-preview-get", status: 500 })),
      readGiftAnswer({ gift: { ...gift, status: "taken_back", amount_cents: 10000, currency: "MXN", place: null } }),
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
