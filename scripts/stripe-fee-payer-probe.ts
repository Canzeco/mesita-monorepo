// Stripe fee-payer probe (MESITA-6699): can Mesita's platform create a Mexican
// Express account where Mesita pays Stripe's fees? Test mode only.
//
//   STRIPE_TEST_KEY=sk_test_... deno task stripe-probe
//
// Creates one MX account with the controller below under API 2026-11-18.endive,
// prints one PASS or FAIL line with Stripe's own words, then deletes the account.
// A key that does not start with sk_test_ is refused before any network call.

export const PROBE_API_VERSION = "2026-11-18.endive";

/** The controller Pato chose on 2026-12-11 (MESITA-6699), as Stripe's form fields. */
export const PROBE_FIELDS: ReadonlyArray<[string, string]> = [
  ["country", "MX"],
  ["controller[fees][payer]", "application"],
  ["controller[losses][payments]", "stripe"],
  ["controller[requirement_collection]", "stripe"],
  ["controller[stripe_dashboard][type]", "express"],
  ["capabilities[card_payments][requested]", "true"],
  ["capabilities[transfers][requested]", "true"],
  ["metadata[probe]", "MESITA-6699"],
];

/** The key the probe may use, or the reason it refuses. Pure. */
export function probeKey(raw: string | undefined): { key: string } | { refuse: string } {
  const key = (raw ?? "").trim();
  if (!key) return { refuse: "STRIPE_TEST_KEY is not set: run STRIPE_TEST_KEY=sk_test_... deno task stripe-probe" };
  if (!key.startsWith("sk_test_")) {
    return { refuse: "STRIPE_TEST_KEY must start with sk_test_: this probe never touches live mode" };
  }
  return { key };
}

/** The probe takes no arguments; any argument is refused. Pure. */
export function probeArgs(args: string[]): string | null {
  return args.length ? `unexpected argument ${args[0]}: the only input is STRIPE_TEST_KEY` : null;
}

type StripeAnswer = { id?: string; livemode?: boolean; error?: { message?: string; code?: string } };

async function stripe(key: string, method: string, path: string, body?: URLSearchParams): Promise<[number, StripeAnswer]> {
  const res = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": PROBE_API_VERSION,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body,
  });
  return [res.status, await res.json().catch(() => ({})) as StripeAnswer];
}

async function main(): Promise<number> {
  const bad = probeArgs(Deno.args);
  if (bad) return console.error(bad), 2;
  const k = probeKey(Deno.env.get("STRIPE_TEST_KEY"));
  if ("refuse" in k) return console.error(k.refuse), 2;

  const [status, made] = await stripe(k.key, "POST", "/v1/accounts", new URLSearchParams([...PROBE_FIELDS]));
  if (!made.id) {
    const why = made.error?.message ?? `HTTP ${status}`;
    console.log(`FAIL: Stripe refused an MX account with fees.payer=application (${PROBE_API_VERSION}): ${why}`);
    return 1;
  }
  if (made.livemode) console.error(`warning: ${made.id} reports livemode=true; deleting it now`);
  console.log(`PASS: Stripe created ${made.id}, an MX Express account with fees.payer=application (${PROBE_API_VERSION})`);
  const [delStatus, gone] = await stripe(k.key, "DELETE", `/v1/accounts/${made.id}`);
  if (delStatus !== 200) {
    console.error(`could not delete ${made.id}: ${gone.error?.message ?? `HTTP ${delStatus}`}; delete it in the Stripe test dashboard`);
    return 1;
  }
  console.log(`deleted ${made.id}`);
  return 0;
}

if (import.meta.main) Deno.exit(await main());
