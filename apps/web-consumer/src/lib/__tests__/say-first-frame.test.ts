// ONE LANGUAGE FROM THE FIRST FRAME (MESITA-5937). The shared i18next
// instance stays English until the shell switches it after hydration, so a
// Pay or Tickets line said while a screen renders names its language. These
// pin that a named language wins over the instance's (the money lines of the
// pay screen included), and that a taken-back gift reads "Gift sent" in every
// language: its title used to compare the English word "Sent".
import { describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { say } from "@/i18n/say";
import type { GiftTicket } from "@/lib/api/wallet";
import { quietLine, ticketClock } from "@/lib/api/pay-bill";
import { notPaidReason } from "@/components/consumer/pay/pay-flow";
import { giftTitle, whoLine } from "@/components/consumer/activity/GiftTickets";
import es from "@/i18n/locales/es-MX.json";
import pt from "@/i18n/locales/pt-BR.json";

const person = (name: string, you = false) => ({ name, photo: null, you });
const takenBack: GiftTicket = {
  gift_id: "g1",
  place_id: "p1",
  place: null,
  amount_cents: 300,
  currency: "mxn",
  status: "taken_back",
  role: "sender",
  created_at: "2026-12-05T10:00:00Z",
  claimed_at: null,
  taken_back_at: "2026-12-05T11:00:00Z",
  sender: person("You", true),
  recipient: null,
  entry: null,
};

describe("a line said during render reads the language it names", () => {
  it("the shared instance is English, the named language wins", () => {
    expect(i18n.language).toBe("en");
    expect(say("pay.notPaid.card_declined", undefined, "es-MX")).toBe(es.pay.notPaid.card_declined);
    expect(notPaidReason("card_declined", "cancelled", "pt-BR")).toBe(pt.pay.notPaid.card_declined);
    // An unknown end reason falls to the outcome's own line, in that language.
    expect(notPaidReason("nope", "expired", "es-MX")).toBe(es.pay.notPaid.expired);
    expect(quietLine({ closes_in_s: 0 }, "es-MX")).toBe(es.pay.code.quietNow);
    const end = new Date(Date.parse("2026-12-05T12:00:00Z") + 90_000).toISOString();
    expect(ticketClock(end, 0, Date.parse("2026-12-05T12:00:00Z"), "open", "pt-BR")?.text).toBe(
      pt.pay.code.clockLeft.replace("{{time}}", "1:30"),
    );
  });

  for (const lng of ["en", "es-MX", "pt-BR"]) {
    it(`a taken-back gift reads "Gift sent" in ${lng}`, () => {
      const who = whoLine(takenBack, lng);
      expect(who.sent).toBe(true);
      expect(giftTitle(takenBack, who, lng)).toBe(say("tickets.gift.giftSent", undefined, lng));
      expect(giftTitle(takenBack, who, lng)).not.toBe(who.text);
    });
  }
});
