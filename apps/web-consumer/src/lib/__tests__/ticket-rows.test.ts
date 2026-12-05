// Pins which tab, kind and sign every wallet entry and visit gets
// in Me › Tickets (MESITA-4001). Money-adjacent: a wrong sign or a dropped
// entry tells the guest their credit moved the wrong way. Time text is never
// asserted, so the time zone cannot change a result.
import { describe, expect, it } from "vitest";
import { type GuestVisit, tabOutcome } from "@/lib/api/tab";
import { money, type Wallet, type WalletEntry } from "@/lib/api/wallet";
import { KIND_WORD, landsWhen, visitRows, walletRows, type Row } from "@/lib/ticket-rows";

const AT = "2026-11-14T12:00:00.000Z";
const e = (kind: string, amount_cents: number, extra: Partial<WalletEntry> = {}): WalletEntry => ({
  kind,
  amount_cents,
  at: AT,
  pending: false,
  ...extra,
});

function wallet(entries: WalletEntry[], extra: Partial<Wallet> = {}): Wallet {
  return {
    balances: [
      {
        place_id: "11111111-1111-4111-8111-111111111111",
        place: { id: "11111111-1111-4111-8111-111111111111", slug: null, name: "Orinoco", photo: null },
        currency: "MXN",
        entries,
      },
    ],
    ...extra,
  } as unknown as Wallet;
}


const only = (rows: Row[]) => {
  expect(rows).toHaveLength(1);
  return rows[0]!;
};

describe("payment rows (Visits tab)", () => {
  it("credits spent read minus", () => {
    const r = only(walletRows(wallet([e("spend", -11000, { payment_id: "p1" })])));
    expect(r.type).toBe("visits");
    expect(r.kind).toBe("payment");
    expect(KIND_WORD[r.kind!]).toBe("Payment");
    expect(r.sign).toBe("−");
    expect(r.status.label).toBe("Completed");
  });

  it("a cash payment with no credits has no sign", () => {
    const r = only(walletRows(wallet([e("reversal", -300, { payment_id: "p1" })])));
    expect(r.sign).toBeNull();
  });

  it("a credit reversal folds into its payment, as words on its line", () => {
    const r = only(
      walletRows(wallet([e("spend", -300, { payment_id: "p1" }), e("reversal", -300, { payment_id: "p1" })])),
    );
    expect(r.type).toBe("visits");
    expect(r.status.label).toBe("Completed");
    expect(r.line).toContain("Credit taken back");
    expect(r.payFacts?.takenBack).toBe(300);
  });

  it("credit given back folds into its payment instead of being dropped", () => {
    const r = only(
      walletRows(wallet([e("spend", -5000, { payment_id: "p1" }), e("refund", 5000, { payment_id: "p1" })])),
    );
    expect(r.kind).toBe("payment");
    expect(r.payFacts?.givenBack).toBe(5000);
    expect(r.line).toContain("Credit given back");
  });
});

describe("visit rows", () => {
  const visit = (over: Partial<GuestVisit> = {}): GuestVisit => ({
    tab_id: "22222222-2222-4222-8222-222222222222",
    place: { id: "p", name: "Orinoco", slug: null, photo_url: null },
    ticket_status: "completed",
    currency: "MXN",
    bill_cents: 10000,
    tip_cents: 1000,
    ticket: null,
    created_at: AT,
    paid_at: AT,
    expires_at: AT,
    part_payment_ids: ["p1"],
    origin: "waiter",
    ...over,
  });

  it("a paid visit is unsigned", () => {
    const facts = new Map([
      ["p1", { currency: "MXN", credits: 0, takenBack: 0, givenBack: 0 }],
    ]);
    const r = only(visitRows([visit()], facts));
    expect(r.type).toBe("visits");
    expect(r.kind).toBe("visit");
    expect(KIND_WORD[r.kind!]).toBe("Visit");
    expect(r.sign).toBeNull();
  });

  // MESITA-5804: a visit's state is its catalog status alone; the older tab
  // word in `status` is never read, and a read without it renders the same.
  const facts = new Map([["p1", { currency: "MXN", credits: 0, takenBack: 0, givenBack: 0 }]]);
  const shape = (r: Row) => [r.status.label, r.upcoming, r.pending, r.href, r.action?.label ?? null];

  it("an open visit is In progress, the live pay screen", () => {
    const r = only(visitRows([visit({ ticket_status: "in_progress", paid_at: null })], facts));
    expect(r.status.label).toBe("In progress");
    expect(r.upcoming).toBe(true);
    expect(r.action?.label).toBe("Continue paying");
  });

  it("a paid visit is Completed, its summary", () => {
    const r = only(visitRows([visit({ cashback_cents: 500 })], facts));
    expect(r.status.label).toBe("Completed");
    expect(r.upcoming).toBe(false);
    expect(r.action).toBeUndefined();
    expect(r.line).toContain("cashback");
  });

  it("a cancelled visit is not a ticket", () => {
    expect(visitRows([visit({ ticket_status: "cancelled", paid_at: null })], facts)).toHaveLength(0);
  });

  it("a read with status missing, or an old word in it (an answer before MESITA-5810), renders the same", () => {
    const older = { status: "paying" };
    for (const ticket_status of ["in_progress", "completed"]) {
      const bare = only(visitRows([visit({ ticket_status })], facts));
      const worded = only(visitRows([visit({ ticket_status, ...older })], facts));
      expect(shape(worded)).toEqual(shape(bare));
    }
  });
});

describe("voucher rows (MESITA-4003)", () => {
  it("a purchase reads plus", () => {
    const r = only(walletRows(wallet([e("prepay", 50000, { purchase_id: "u1" })])));
    expect(r.kind).toBe("voucher");
    expect(r.sign).toBe("+");
  });


});

describe("every other kind lands on its tab with its kind", () => {
  const cases: Array<[string, WalletEntry, Row["type"], string]> = [
    ["a purchase", e("prepay", 50000), "vouchers", "voucher"],
    ["a bonus alone", e("bonus", 5000), "vouchers", "bonus"],
    ["a purchase refund", e("reversal", -50000, { purchase_id: "u1" }), "refunds", "refund"],
  ];
  for (const [name, entry, tab, kind] of cases) {
    it(name, () => {
      const r = only(walletRows(wallet([entry])));
      expect(r.type).toBe(tab);
      expect(r.kind).toBe(kind);
    });
  }

  it("a purchase refund is one row per purchase: Back to your card, no sign", () => {
    const rows = walletRows(
      wallet([
        e("prepay", 50000, { purchase_id: "u1" }),
        e("reversal", -30000, { purchase_id: "u1" }),
        e("reversal", -20000, { purchase_id: "u1" }),
      ]),
    ).filter((r) => r.type === "refunds");
    expect(rows).toHaveLength(1);
    expect([rows[0]!.line, rows[0]!.sign]).toEqual(["Back to your card", undefined]);
    expect(rows[0]!.big).toBe(money(50000, "MXN"));
  });

  it("a refund with a bonus shows the card money, not the credit taken (MESITA-4915)", () => {
    const rows = walletRows(
      wallet([
        e("prepay", 50000, { purchase_id: "u1", refunded_cents: 50000 }),
        e("bonus", 5000, { purchase_id: "u1", refunded_cents: 50000 }),
        e("reversal", -55000, { purchase_id: "u1", refunded_cents: 50000 }),
      ]),
    ).filter((r) => r.type === "refunds");
    expect(rows[0]!.big).toBe(money(50000, "MXN"));
  });

  it("a gift is never a ticket row: Tickets' Gifts list draws it (MESITA-4036)", () => {
    const rows = walletRows(
      wallet([e("gift_in", 20000), e("gift_out", -20000), e("gift_back", 20000)], {
        sent_links: [{ gift_id: "g1", place_id: "x", amount_cents: 1000, currency: "MXN", created_at: AT }],
      } as unknown as Partial<Wallet>),
    );
    expect(rows.filter((r) => String(r.kind).startsWith("gift"))).toEqual([]);
  });

});

// An old Story purchase (MESITA-4641: Stories are gone) is a plain voucher
// row: its bonus, landing hours later, folds in by the purchase.
describe("an old Story purchase", () => {
  it("is one voucher row with its later bonus", () => {
    const LATER = new Date(Date.parse(AT) + 3 * 3600_000).toISOString();
    const buy = e("voucher", 10000, { purchase_id: "p1" });
    const bonus = e("bonus", 5000, { purchase_id: "p1", at: LATER, pending: true });
    const r = only(walletRows(wallet([bonus, buy])));
    expect([r.type, r.kind, r.status.label]).toEqual(["vouchers", "voucher", "Paid, bonus pending"]);
    expect(r.line).toContain(money(5000, "MXN"));
  });
});

// A BONUS YOU WAIT FOR (MESITA-5229): the row says the bonus is on hold and
// when it lands; a landed one reads plain again. A wrong state tells the guest
// money is spendable that is not.
describe("a voucher whose bonus is still on hold", () => {
  const LATER = new Date(Date.parse(AT) + 3 * 86400_000).toISOString();
  it("reads Paid, bonus pending, in blue, with when it lands", () => {
    const r = only(
      walletRows(
        wallet([
          e("voucher", 100000, { purchase_id: "p1" }),
          e("bonus", 20000, { purchase_id: "p1", pending: true, available_at: LATER }),
        ]),
      ),
    );
    expect(r.status).toEqual({ key: "paid_bonus_pending", label: "Paid, bonus pending", tone: "blue" });
    expect(r.line).toBe(`Voucher · +${money(20000, "MXN")} bonus ${landsWhen(LATER)}`);
  });
  it("reads Completed once the bonus landed", () => {
    const r = only(
      walletRows(wallet([e("voucher", 100000, { purchase_id: "p1" }), e("bonus", 20000, { purchase_id: "p1" })])),
    );
    expect(r.status.label).toBe("Completed");
    expect(r.line).toBe(`Voucher · +${money(20000, "MXN")} bonus`);
  });
  it("says soon when the read carries no time", () => {
    expect(landsWhen(null)).toBe("soon");
    expect(landsWhen("2000-01-01T00:00:00Z")).toBe("soon");
  });
});

// THE STORED PRICE (MESITA-5134): voucher_200 sells MX$100 now, but a
// purchase made before the merge at MX$200 +10% keeps its stored amounts on
// its ticket. A receipt reads the ledger, never the key or today's catalog.
describe("a pre-merge voucher_200 receipt", () => {
  it("shows its stored MX$200 and its +MX$20 bonus", () => {
    const buy = e("voucher", 20000, { purchase_id: "old-small" });
    const bonus = e("bonus", 2000, { purchase_id: "old-small" });
    const r = only(walletRows(wallet([buy, bonus])));
    expect(r.big).toBe(money(20000, "MXN"));
    expect(r.big).toBe("MX$200");
    expect(r.line).toContain(`+${money(2000, "MXN")} bonus`);
  });
});

// MESITA-5810: the pay screen knows a bill ended from its catalog status, not
// an older tab word. Money-adjacent: a paid bill read as live never shows the
// receipt, a live one read as ended hides the Pay.
describe("tabOutcome (MESITA-5810)", () => {
  it("reads paid, expired and cancelled from the catalog, live as null", () => {
    expect(tabOutcome({ ticket_status: "completed", state: "paid" })).toBe("paid");
    expect(tabOutcome({ ticket_status: "cancelled", state: "expired" })).toBe("expired");
    expect(tabOutcome({ ticket_status: "cancelled", state: "cancelled" })).toBe("cancelled");
    expect(tabOutcome({ ticket_status: "in_progress", state: "confirming" })).toBeNull();
  });

  it("an answer without the step still tells expired from its end reason", () => {
    expect(tabOutcome({ ticket_status: "cancelled", end_reason: "expired" })).toBe("expired");
    expect(tabOutcome({ ticket_status: "cancelled", end_reason: "rejected" })).toBe("cancelled");
  });
});
