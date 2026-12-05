import { describe, expect, it } from "vitest";
import { TICKET_CATALOG, VISIT_CANCEL_REASONS } from "@mesita/place-profile/lib/ticket-catalog";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { CHECKOUT_COPY_DEFAULTS } from "../../../../supabase/supabase/functions/_shared/wallet/checkout-copy";
import { cancelNote, cancelReason, creditLabel, invoiceLine, money, namesCurrency, payoutStatus, rowAmount, rowDetail, rowStatus, rowTicket, signedMoney, statusWorthShowing, VOUCHER_INVOICE_LINE, voucherTicket, waiterName, type CustomerRow, type MonitorRow } from "@/lib/monitor";
import { CUSTOMER_COLUMNS, MONITOR_COLUMNS } from "@/lib/monitor-columns";

const row = (payload: Record<string, unknown>, over: Partial<MonitorRow> = {}): MonitorRow => ({
  id: "0b6f8a52-1c1d-4f0a-9c55-6f6f3a1f2e11",
  at: "2026-12-04T18:00:00Z",
  rank: 0,
  customer: "a".repeat(32),
  other_customer: null,
  guest: "Ana",
  currency: "MXN",
  other: null,
  payload,
  links: [],
  ...over,
});

const statusColumn = (kind: "visits" | "vouchers" | "gifts") => MONITOR_COLUMNS[kind].find((c) => c.label === "Status")!;

describe("Monitor rows read the ticket status catalog", () => {
  it("says every catalog status of a visit, a voucher and a gift in the catalog's word and colour", () => {
    const kinds = { visits: "visit", vouchers: "voucher", gifts: "gift" } as const;
    for (const [kind, type] of Object.entries(kinds) as ["visits" | "vouchers" | "gifts", "visit" | "voucher" | "gift"][]) {
      for (const s of TICKET_CATALOG[type]) {
        // The stored status is a different word on purpose: only ticket_status is read.
        const r = row({ status: "paid", ticket_status: s.key });
        expect(rowTicket(kind, r), `${type}.${s.key}`).toEqual({ label: s.label, color: s.color });
        expect(rowStatus(kind, r)).toBe(s.label);
        expect(statusColumn(kind).text(r, "America/Mexico_City")).toBe(s.label);
        expect(statusColumn(kind).tone?.(r)).toBe(s.color);
      }
    }
  });

  it("shows a cancelled visit in red, with the catalog's reason", () => {
    const r = row({ status: "not_paid", ticket_status: "cancelled", cancel_reason: "waiter_cancelled", bill_cents: 50000 });
    expect(rowTicket("visits", r)).toEqual({ label: "Cancelled", color: "red" });
    expect(cancelReason(r)).toBe(VISIT_CANCEL_REASONS.waiter_cancelled);
    for (const [key, words] of Object.entries(VISIT_CANCEL_REASONS)) {
      expect(cancelReason(row({ ticket_status: "cancelled", cancel_reason: key }))).toBe(words);
    }
  });

  // MESITA-5799: the waiter code's name and the waiter's note, as the server
  // sends them; a visit from before waiter codes has neither.
  it("names the waiter who handled a visit, and leaves a visit with no code empty", () => {
    const waiter = MONITOR_COLUMNS.visits.find((c) => c.label === "Waiter")!;
    const handled = row({ status: "paid", ticket_status: "completed", waiter_name: "Ana" });
    expect(waiterName(handled)).toBe("Ana");
    expect(waiter.text(handled, "America/Mexico_City")).toBe("Ana");
    for (const older of [row({ status: "paid", ticket_status: "completed" }), row({ status: "paid", waiter_name: null }), row({ waiter_name: "  " })]) {
      expect(waiterName(older)).toBeNull();
      expect(waiter.text(older, "America/Mexico_City")).toBe("—");
    }
  });

  it("gives a cancelled visit the waiter's note as written, and no other visit one", () => {
    const note = "<b>1,500</b> on the screen";
    expect(cancelNote(row({ ticket_status: "cancelled", cancel_reason: "wrong_amount", cancel_note: note }))).toBe(note);
    expect(cancelNote(row({ ticket_status: "cancelled", cancel_reason: "wrong_amount", cancel_note: null }))).toBeNull();
    expect(cancelNote(row({ status: "paid", ticket_status: "completed", cancel_note: note }))).toBeNull();
  });

  it("gives a visit that is not cancelled no reason", () => {
    expect(cancelReason(row({ status: "paid", ticket_status: "completed", cancel_reason: null }))).toBeNull();
    expect(cancelReason(row({ status: "paid", ticket_status: "completed" }))).toBeNull();
  });

  it("reads the same word for one status key on each ticket type that holds it", () => {
    expect(rowStatus("visits", row({ ticket_status: "completed" }))).toBe("Completed");
    expect(rowStatus("vouchers", row({ ticket_status: "completed" }))).toBe("Completed");
    expect(rowTicket("vouchers", row({ status: "paid", ticket_status: "paid_bonus_pending" }))).toEqual({ label: "Paid, bonus pending", color: "blue" });
    expect(rowTicket("vouchers", row({ status: "paid", ticket_status: "disputed" }))).toEqual({ label: "Disputed", color: "red" });
    expect(rowTicket("gifts", row({ status: "open", ticket_status: "sent" }))).toEqual({ label: "Sent", color: "amber" });
  });

  // MESITA-5643: a part refund is told apart from a whole one in the Status
  // word, on the screen and in the CSV (both read the column's text).
  it("says the part of a voucher refunded in part, and the bare word for a whole refund", () => {
    const part = row({ status: "partly_refunded", ticket_status: "refunded", amount_cents: 100000, refunded_cents: 20000, currency: "mxn" });
    const uncovered = row({ status: "needs_review", ticket_status: "refunded", amount_cents: 100000, refunded_cents: 20000, currency: "mxn" });
    const whole = row({ status: "refunded", ticket_status: "refunded", amount_cents: 100000, refunded_cents: 100000, currency: "mxn" });
    for (const r of [part, uncovered]) {
      expect(rowTicket("vouchers", r)).toEqual({ label: "Refunded MX$200 of MX$1,000", color: "grey" });
      expect(rowStatus("vouchers", r)).toBe("Refunded MX$200 of MX$1,000");
      expect(statusColumn("vouchers").text(r, "America/Mexico_City")).toBe("Refunded MX$200 of MX$1,000");
      expect(statusColumn("vouchers").tone?.(r)).toBe("grey");
    }
    expect(rowStatus("vouchers", whole)).toBe("Refunded");
    expect(statusColumn("vouchers").text(whole, "America/Mexico_City")).toBe("Refunded");
    // Only a Refunded voucher carries a part: a part refund the bank is still
    // deciding on reads Disputed, and no other ticket reads the amounts.
    expect(rowStatus("vouchers", row({ status: "partly_refunded", ticket_status: "disputed", amount_cents: 100000, refunded_cents: 20000 }))).toBe("Disputed");
    expect(rowStatus("visits", row({ ticket_status: "completed", amount_cents: 100000, refunded_cents: 20000 }))).toBe("Completed");
  });

  it("never shows a blank or a colour of its own for a status the catalog does not hold", () => {
    // A server from before MESITA-5544 sends no ticket_status.
    expect(rowTicket("vouchers", row({ status: "partly_refunded" }))).toEqual({ label: "Partly refunded", color: "grey" });
    expect(rowTicket("visits", row({ status: "paid", ticket_status: "some_new_status" }))).toEqual({ label: "Some new status", color: "grey" });
    expect(rowTicket("gifts", row({}))).toEqual({ label: "Unknown", color: "grey" });
    // A key of another ticket type is not this type's status.
    expect(rowTicket("gifts", row({ ticket_status: "in_progress" }))).toEqual({ label: "In progress", color: "grey" });
  });

  it("keeps a split visit's count as the cell's words", () => {
    const r = row({ status: "paid", ticket_status: "completed", split: true, shares: 3 });
    expect(statusColumn("visits").text(r, "America/Mexico_City")).toBe("Split · 3");
    expect(statusColumn("visits").tone?.(r)).toBe("green");
  });
});

describe("Monitor amounts read in the one money format", () => {
  it("names the currency on every amount, whole when whole and with cents when it has them", () => {
    expect(money(115_000, "MXN")).toBe("MX$1,150");
    expect(money(17_050, "MXN")).toBe("MX$170.50");
    expect(money(2_900, "USD")).toBe("US$29");
    expect(money(115_000, "MXN")).toBe(moneyLabel(115_000, "MXN"));
    expect(rowAmount("visits", row({ bill_cents: 100_000, tip_cents: 15_000 }))).toBe("MX$1,150");
    expect(rowAmount("vouchers", row({ amount_cents: 100_000 }))).toBe("MX$1,000");
    expect(rowAmount("payments", row({ amount_cents: 10_000, tip_cents: 1_050, outside_cents: 0 }))).toBe("MX$110.50");
    expect(rowAmount("gifts", row({ amount_cents: 2_000, currency: "usd" }, { currency: "USD" }))).toBe("US$20");
    expect(rowDetail("vouchers", row({ bonus_cents: 10_000 }))).toBe("+MX$100 bonus");
    expect(rowDetail("payments", row({ card_cents: 50_000, credit_cents: 20_050, tip_cents: 5_000 }))).toBe("Card MX$500 · Credit MX$200.50 · Tip MX$50");
    const amount = (kind: "vouchers" | "gifts" | "payments") => MONITOR_COLUMNS[kind].find((c) => c.label === "Paid" || c.label === "Amount")!;
    expect(amount("vouchers").text(row({ amount_cents: 100_000 }), "America/Mexico_City")).toBe("MX$1,000");
    expect(amount("gifts").text(row({ amount_cents: 2_000, currency: "usd" }, { currency: "USD" }), "America/Mexico_City")).toBe("US$20");
  });

  it("keeps the + and the − on the credit ledger", () => {
    expect(signedMoney(5_000, "MXN")).toBe("+MX$50");
    expect(signedMoney(-5_000, "MXN")).toBe("−MX$50");
    expect(signedMoney(-1_250, "USD")).toBe("−US$12.50");
    expect(signedMoney(0, "MXN")).toBe("MX$0");
    expect(rowAmount("credits", row({ kind: "spend", amount_cents: -115_000, currency: "mxn" }))).toBe("−MX$1,150");
    expect(rowAmount("credits", row({ kind: "bonus", amount_cents: 10_000 }))).toBe("+MX$100");
  });
});

describe("Monitor rows that are not tickets", () => {
  it("reads payments and payouts as before", () => {
    expect(rowTicket("payments", row({ status: "paid", ticket_status: "completed" }))).toBeNull();
    expect(rowTicket("credits", row({ kind: "spend" }))).toBeNull();
    expect(rowStatus("payments", row({ status: "partly_refunded" }))).toBe("Partly refunded");
    expect(rowStatus("payments", row({ status: "needs_review" }))).toBe("Needs review");
    expect(rowStatus("payments", row({ status: "opening" }))).toBe("Opening");
    expect(statusWorthShowing("payments", row({ status: "paid" }))).toBe(false);
    expect(statusWorthShowing("payments", row({ status: "refunded" }))).toBe(true);
    expect(payoutStatus("in_transit")).toBe("In transit");
    expect(payoutStatus("canceled")).toBe("Canceled");
    expect(payoutStatus("something_else")).toBe("Something else");
    expect(MONITOR_COLUMNS.payments.find((c) => c.label === "Status")!.tone).toBeUndefined();
  });

  it("names a gift on the credit ledger in the catalog's word", () => {
    expect(creditLabel(row({ kind: "gift_out", gift_status: "claimed" }, { other: "Luis" }))).toBe("Gift sent to Luis · Received");
    expect(creditLabel(row({ kind: "gift_out", gift_status: "taken_back" }, { other: "Luis" }))).toBe("Gift sent to Luis · Taken back");
    expect(creditLabel(row({ kind: "gift_out", gift_status: "open" }))).toBe("Gift link (open)");
    expect(creditLabel(row({ kind: "spend" }))).toBe("Spent on a visit");
  });
});

// MESITA-5606: the voucher ticket prints the server's breakdown. The modal
// computes nothing, so these pin that every printed figure is one the row
// carried, and that a row with less draws less instead of a broken bar.
describe("The voucher ticket reads the row's breakdown", () => {
  const TZ = "America/Mexico_City";
  const full = {
    status: "paid",
    ticket_status: "paid_bonus_pending",
    amount_cents: 100_000,
    paid_cents: 100_000,
    place_share_cents: 95_000,
    mesita_share_cents: 5_000,
    credits_now_cents: 100_000,
    bonus_cents: 15_000,
    bonus_available_at: "2026-12-04T21:00:00Z",
    credit_line_cents: 115_000,
    payment_method: "apple_pay",
  };
  const value = (t: NonNullable<ReturnType<typeof voucherTicket>>, label: string) => t.fields.find((f) => f.label === label)?.value;

  it("draws both bars from the server's figures and lists every field", () => {
    const t = voucherTicket(row(full), TZ)!;
    expect(t.paid).toMatchObject({
      total: "MX$1,000",
      parts: [
        { label: "Place", cents: 95_000, amount: "MX$950" },
        { label: "Mesita", cents: 5_000, amount: "MX$50" },
      ],
    });
    expect(t.credits).toMatchObject({
      total: "MX$1,150",
      parts: [
        { label: "Credits now", cents: 100_000, amount: "MX$1,000" },
        { label: "Bonus", cents: 15_000, amount: "MX$150" },
      ],
    });
    expect(t.credits!.parts[1].note).toMatch(/^Available from 4 Dec/);
    expect(t.fields.map((f) => f.label)).toEqual([
      "Guest",
      "Amount paid",
      "Place share (accrued)",
      "Mesita share (accrued)",
      "Credits now",
      "Bonus",
      "Credit line drawn",
      "Payment method",
      "Status",
      "Date",
      "Purchase number",
    ]);
    expect(value(t, "Payment method")).toBe("Apple Pay");
    expect(t.fields.find((f) => f.label === "Status")).toMatchObject({ value: "Paid, bonus pending", status: "blue" });
    expect(value(t, "Purchase number")).toBe("#0B6F8A");
  });

  it("a purchase with no stored fee has no money bar and no share lines, and keeps the rest", () => {
    const t = voucherTicket(row({ ...full, place_share_cents: null, mesita_share_cents: null }), TZ)!;
    expect(t.paid).toBeNull();
    expect(t.credits).not.toBeNull();
    expect(t.fields.some((f) => f.label.includes("share"))).toBe(false);
    expect(value(t, "Amount paid")).toBe("MX$1,000");
  });

  it("a refunded purchase keeps its original split, says so, and lists the refund beside it", () => {
    const t = voucherTicket(row({ ...full, refunded_cents: 100_000, ticket_status: "refunded" }), TZ)!;
    expect(t.paid!.parts.map((p) => p.amount)).toEqual(["MX$950", "MX$50"]);
    expect(t.paid!.caption).toMatch(/before the refund/);
    expect(value(t, "Refunded")).toBe("MX$1,000");
  });

  it("a bonus the ledger never wrote has no release time, and no bonus draws one part", () => {
    const legacy = voucherTicket(row({ ...full, bonus_available_at: null }), TZ)!;
    expect(legacy.credits!.parts[1].note).toBe("Release time not recorded");
    const plain = voucherTicket(row({ ...full, bonus_cents: 0, bonus_available_at: null, credit_line_cents: 100_000 }), TZ)!;
    expect(plain.credits!.parts.map((p) => p.label)).toEqual(["Credits now"]);
    expect(plain.fields.some((f) => f.label === "Bonus")).toBe(false);
  });

  it("a row that came without the breakdown is no ticket: the modal draws it as before", () => {
    expect(voucherTicket(row({ status: "paid", amount_cents: 100_000, bonus_cents: 15_000 }), TZ)).toBeNull();
  });

  // MESITA-5850: a USD purchase reads US$ in both bars and every field.
  it("prints every amount of a USD purchase in US$", () => {
    const t = voucherTicket(row({ ...full, refunded_cents: 20_000, ticket_status: "refunded", currency: "usd" }, { currency: "USD" }), TZ)!;
    expect(t.paid).toMatchObject({ total: "US$1,000", parts: [{ amount: "US$950" }, { amount: "US$50" }] });
    expect(t.credits).toMatchObject({ total: "US$1,150", parts: [{ amount: "US$1,000" }, { amount: "US$150" }] });
    expect(value(t, "Amount paid")).toBe("US$1,000");
    expect(value(t, "Place share (accrued)")).toBe("US$950");
    expect(value(t, "Mesita share (accrued)")).toBe("US$50");
    expect(value(t, "Credits now")).toBe("US$1,000");
    expect(value(t, "Bonus")).toMatch(/^US\$150 · /);
    expect(value(t, "Credit line drawn")).toBe("US$1,150");
    expect(value(t, "Refunded")).toBe("US$200");
    expect(value(t, "Status")).toBe("Refunded US$200 of US$1,000");
    const printed = JSON.stringify(t);
    expect(printed).not.toContain("MX$");
    // Every "$" on the ticket is a "US$".
    expect(printed.match(/\$/g)!.length).toBe(printed.match(/US\$/g)!.length);
  });
});

// MESITA-5850 (Pato: "every amount carries its currency, and it is the right
// one"): a row reads in the currency the server says on it, so a USD or CAD
// place never reads MX$. One test per list; the table columns are also the
// row modal's lines and the CSV's cells.
describe("Monitor amounts read in the row's currency", () => {
  const TZ = "America/New_York";
  const usd = (payload: Record<string, unknown>) => row(payload, { currency: "USD" });
  const cells = (kind: "visits" | "vouchers" | "gifts" | "payments", r: MonitorRow) =>
    Object.fromEntries(MONITOR_COLUMNS[kind].map((c) => [c.group ? `${c.group} ${c.label}` : c.label, c.text(r, TZ)]));
  /** No amount in pesos, and no bare "$": every "$" follows "US". */
  const allUsd = (texts: string[]) => {
    const printed = texts.join(" | ");
    expect(printed).not.toContain("MX$");
    expect((printed.match(/\$/g) ?? []).length).toBe((printed.match(/US\$/g) ?? []).length);
    expect(printed).toContain("US$");
  };

  it("visits", () => {
    const paid = { status: "paid", ticket_status: "completed", bill_cents: 10_000, tip_cents: 1_500, outside_cents: 6_000, credit_cents: 4_000, cashback_cents: 500 };
    const c = cells("visits", usd(paid));
    expect([c["Bill Cash"], c["Bill Credit"], c.Tip, c.Total, c.Cashback]).toEqual(["US$60", "US$40", "US$15", "US$115", "US$5"]);
    expect(cells("visits", usd({ ticket_status: "completed", split: true, shares: 2, shares_total_cents: 20_050 })).Total).toBe("US$200.50");
    expect(rowAmount("visits", usd(paid))).toBe("US$115");
    allUsd([...Object.values(c), rowAmount("visits", usd(paid))]);
    // The same visit at a peso place reads MX$, as it always did.
    expect(cells("visits", row(paid)).Total).toBe("MX$115");
    expect(rowAmount("visits", row(paid))).toBe("MX$115");
  });

  it("vouchers", () => {
    const sold = { status: "partly_refunded", ticket_status: "refunded", voucher: "voucher_1000", amount_cents: 100_000, bonus_cents: 15_000, refunded_cents: 20_000, currency: "usd" };
    const c = cells("vouchers", usd(sold));
    expect([c.Paid, c.Bonus, c.Refunded, c.Status]).toEqual(["US$1,000", "US$150", "US$200", "Refunded US$200 of US$1,000"]);
    expect(rowAmount("vouchers", usd(sold))).toBe("US$1,000");
    expect(rowDetail("vouchers", usd(sold))).toBe("+US$150 bonus");
    allUsd([...Object.values(c), rowAmount("vouchers", usd(sold)), rowDetail("vouchers", usd(sold))!]);
    expect(cells("vouchers", row({ ...sold, currency: "mxn" })).Status).toBe("Refunded MX$200 of MX$1,000");
  });

  it("payments", () => {
    const charge = { status: "partly_refunded", amount_cents: 10_000, card_cents: 5_000, credit_cents: 2_050, outside_cents: 3_000, tip_cents: 500, refunded_cents: 1_000, credit_refunded_cents: 200, currency: "usd" };
    expect(cells("payments", usd(charge)).Amount).toBe("US$55");
    expect(rowAmount("payments", usd(charge))).toBe("US$135");
    expect(rowDetail("payments", usd(charge))).toBe("Card US$50 · Credit US$20.50 · Cash US$30 · Tip US$5 · US$12 refunded");
    allUsd([...Object.values(cells("payments", usd(charge))), rowAmount("payments", usd(charge)), rowDetail("payments", usd(charge))!]);
    expect(rowDetail("payments", row({ ...charge, currency: "mxn" }))).toBe("Card MX$50 · Credit MX$20.50 · Cash MX$30 · Tip MX$5 · MX$12 refunded");
  });

  it("gifts and the credit ledger", () => {
    const gift = { status: "claimed", ticket_status: "received", amount_cents: 2_000, currency: "cad" };
    expect(cells("gifts", row(gift, { currency: "CAD" })).Amount).toBe("CA$20");
    expect(rowAmount("gifts", usd(gift))).toBe("US$20");
    expect(rowAmount("credits", usd({ kind: "spend", amount_cents: -1_250 }))).toBe("−US$12.50");
    expect(rowAmount("credits", usd({ kind: "bonus", amount_cents: 10_000 }))).toBe("+US$100");
  });

  it("customers", () => {
    const guest: CustomerRow = { customer: "a".repeat(32), owed_cents: 4_000, last_seen: "2026-12-04T18:00:00Z", guest: "Ana", saved: true, visits: 2, spent_cents: 23_050, vouchers: 1, currency: "USD" };
    const c = Object.fromEntries(CUSTOMER_COLUMNS.map((col) => [col.label, col.text(guest, TZ)]));
    expect([c.Spent, c.Credit]).toEqual(["US$230.50", "US$40"]);
    allUsd(Object.values(c));
    const peso = Object.fromEntries(CUSTOMER_COLUMNS.map((col) => [col.label, col.text({ ...guest, currency: "MXN" }, TZ)]));
    expect([peso.Spent, peso.Credit]).toEqual(["MX$230.50", "MX$40"]);
  });

  it("an answer that names no currency is not shown: nothing guesses one", () => {
    expect(namesCurrency({ currency: "USD", rows: [{ currency: "USD" }, { currency: "MXN" }] })).toBe(true);
    expect(namesCurrency({ currency: "USD", rows: [] })).toBe(true);
    expect(namesCurrency({ rows: [{ currency: "USD" }] })).toBe(false);
    expect(namesCurrency({ currency: "USD", rows: [{ currency: "USD" }, {}] })).toBe(false);
    expect(namesCurrency({ currency: "", rows: [] })).toBe(false);
  });
});

// B6 (legal): the invoice is the restaurant's to give. MESITA-5876: the line
// is the stored wording, the guest's own; the constant only when none came.
describe("invoiceLine", () => {
  const stored = { en: "Invoices come from the restaurant.", es: "La factura la da el restaurante." };
  it("prints the stored line in the owner's language", () => {
    expect(invoiceLine({ invoice_note: stored }, "en-US")).toBe(stored.en);
    expect(invoiceLine({ invoice_note: stored }, "es-MX")).toBe(stored.es);
    expect(invoiceLine({ invoice_note: stored }, null)).toBe(stored.en);
  });
  it("an answer without it, or with a blank line, prints the default wording", () => {
    expect(invoiceLine({}, "en")).toBe(VOUCHER_INVOICE_LINE.en);
    expect(invoiceLine({ invoice_note: null }, "en-US")).toBe(VOUCHER_INVOICE_LINE.en);
    expect(invoiceLine({ invoice_note: null }, null)).toBe(VOUCHER_INVOICE_LINE.en);
    // A Spanish reader gets the Spanish default, never the English one (MESITA-5887).
    expect(invoiceLine({ invoice_note: null }, "es")).toBe(VOUCHER_INVOICE_LINE.es);
    expect(invoiceLine({ invoice_note: { en: "  ", es: "" } }, "es-MX")).toBe(VOUCHER_INVOICE_LINE.es);
  });
  it("the default is the server's own default, in English and Spanish, read from its source (MESITA-5887)", () => {
    expect(VOUCHER_INVOICE_LINE).toEqual(CHECKOUT_COPY_DEFAULTS.invoice);
  });
});
