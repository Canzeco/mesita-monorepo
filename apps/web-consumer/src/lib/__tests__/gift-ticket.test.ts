// One gift, one page (MESITA-4066): a gift line finds its gift by the
// gift_id the server sends, never by amount, so two same-amount gifts at one
// place can never swap pages; the receiver's held credit reads "ready in".
import { describe, expect, it } from "vitest";
import type { GiftTicket } from "@/lib/api/wallet";
import { dateTag, findGift, giftHoldUntil, giftOfEntry, giftStatus, giftWhen } from "@/lib/gift-ticket";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const person = (name: string, you = false) => ({ name, photo: null, you });
const gift = (x: Partial<GiftTicket> & Pick<GiftTicket, "gift_id">): GiftTicket => ({
  place_id: "p1",
  place: null,
  amount_cents: 300,
  currency: "mxn",
  status: "open",
  role: "sender",
  created_at: "2026-11-15T10:00:00Z",
  claimed_at: null,
  taken_back_at: null,
  sender: person("You", true),
  recipient: null,
  entry: null,
  ...x,
});

describe("giftOfEntry", () => {
  // Two gifts of the same amount at one place: the amount pairing this
  // replaced could open either.
  const wallet = { gifts: [gift({ gift_id: "g1" }), gift({ gift_id: "g2", status: "taken_back" })] };

  it("finds a gift line's gift by its gift_id", () => {
    expect(giftOfEntry(wallet, { kind: "gift_back", gift_id: "g2" })?.gift_id).toBe("g2");
    expect(giftOfEntry(wallet, { kind: "gift_out", gift_id: "g1" })?.gift_id).toBe("g1");
  });

  it("is null for a line that is not a gift's, a line without gift_id, or a gift past the read", () => {
    expect(giftOfEntry(wallet, { kind: "voucher", gift_id: "g1" })).toBeNull();
    expect(giftOfEntry(wallet, { kind: "gift_out" })).toBeNull();
    expect(giftOfEntry(wallet, { kind: "gift_out", gift_id: null })).toBeNull();
    expect(giftOfEntry(wallet, { kind: "gift_in", gift_id: "gone" })).toBeNull();
    expect(giftOfEntry({}, { kind: "gift_in", gift_id: "g1" })).toBeNull();
  });

  it("findGift is by id only", () => {
    expect(findGift(wallet, "g2")?.status).toBe("taken_back");
    expect(findGift(wallet, "nope")).toBeNull();
  });
});

// The gift's one status is the catalog's (MESITA-5580): the server's key, or
// the catalog's mapper on an answer from before it sent one.
describe("giftStatus", () => {
  it("reads each stored status through the catalog when the answer has no ticket_status", () => {
    expect(giftStatus(gift({ gift_id: "a" }))).toEqual({ key: "sent", label: "Sent", tone: "amber" });
    expect(giftStatus(gift({ gift_id: "a", status: "claimed" }))).toEqual({ key: "received", label: "Received", tone: "green" });
    expect(giftStatus(gift({ gift_id: "a", status: "taken_back" }))).toEqual({ key: "taken_back", label: "Taken back", tone: "grey" });
  });

  it("the server's ticket_status wins; one the catalog does not hold falls back to the row", () => {
    expect(giftStatus(gift({ gift_id: "a", status: "open", ticket_status: "received" })).label).toBe("Received");
    expect(giftStatus(gift({ gift_id: "a", status: "claimed", ticket_status: "nonsense" })).label).toBe("Received");
  });

  it("a receiver's credit still on hold is a fact beside the status, never a status", () => {
    const g = gift({
      gift_id: "a",
      status: "claimed",
      role: "recipient",
      entry: { kind: "gift_in", at: "2026-11-15T12:00:00Z", available_at: "2026-11-15T13:00:00Z" },
    });
    expect(giftStatus(g).label).toBe("Received");
    expect(giftHoldUntil(g, NOW)).toBe("2026-11-15T13:00:00Z");
    expect(giftHoldUntil(g, Date.parse("2026-11-15T13:00:01Z"))).toBeNull();
  });

  it("the sender's lines never read a hold", () => {
    const g = gift({
      gift_id: "a",
      status: "claimed",
      entry: { kind: "gift_out", at: "2026-11-15T10:00:00Z", available_at: "2026-11-15T13:00:00Z" },
    });
    expect(giftHoldUntil(g, NOW)).toBeNull();
  });
});

describe("giftWhen (MESITA-5953)", () => {
  it("a tag that is not BCP-47 reads English instead of throwing a RangeError", () => {
    expect(dateTag("not a tag!")).toBe("en-US");
    expect(dateTag("")).toBe("en-US");
    expect(dateTag("en")).toBe("en-US");
    expect(dateTag("pt-BR")).toBe("pt-BR");
    const at = "2026-12-05T19:30:00Z";
    expect(() => giftWhen(at, "not a tag!")).not.toThrow();
    expect(giftWhen(at, "not a tag!")).toBe(giftWhen(at, "en"));
  });
});

describe("giftWhen (MESITA-5954)", () => {
  it("an empty or unparsable date reads empty, never \"Invalid Date · NaN:NaN\"", () => {
    expect(giftWhen("", "en")).toBe("");
    expect(giftWhen("not a date", "es-MX")).toBe("");
  });
});
