// Runs the real step of .github/workflows/closes.yml ("PR closes its issue", a required check)
// against PR bodies, so the Docs-line rule is tested where it lives, not in a copy (MESITA-6534).
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { parse } from "@std/yaml";
import { DIAGRAMS } from "./sync-rules.ts";

type Workflow = {
  jobs: { closes: { steps: { name?: string; run?: string }[] } };
};

const wf = parse(
  await Deno.readTextFile(
    new URL("../.github/workflows/closes.yml", import.meta.url),
  ),
) as Workflow;
const script = wf.jobs.closes.steps.find((s) => s.name?.startsWith("Body carries Closes"))!.run!;

async function check(
  body: string,
  head = "claude/MESITA-1-x",
  live?: string,
): Promise<{ ok: boolean; out: string }> {
  const { code, stdout, stderr } = await new Deno.Command("bash", {
    args: ["--noprofile", "--norc", "-eo", "pipefail", "-c", script],
    env: { BODY: body, HEAD: head, ...(live ? { LIVE: live } : {}) },
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return { ok: code === 0, out: dec.decode(stdout) + dec.decode(stderr) };
}

const pass = [
  "Docs: docs/guest-web/overview.md",
  "Docs: docs/apps/,docs/credits/,docs/identity/",
  "Docs: none — tooling only, no product knowledge changed",
  "Docs: none - the CI step only, no behaviour",
  "Docs: none — docs/guest-web/search.md already says where the key lives (MESITA-6484)",
  "Docs: none — no product knowledge changed; the repair-lobby rule is in rules/lifecycle.md",
  "Docs: none — four words exactly here",
  "Docs: notion:3bfa9bf37a52816eaa9dc2d7b8b74525",
  "Docs: handoff notion:3bfa9bf37a52816eaa9dc2d7b8b74525",
];

Deno.test("closes.yml: the live body wins over the one the event carried, in every step (MESITA-7665)", async () => {
  // A re-run replays its event's payload; #7300 failed twice on a body already corrected.
  const steps = wf.jobs.closes.steps;
  const fetchAt = steps.findIndex((s) => s.name === "Read the PR body as it is now");
  assertEquals(fetchAt, 0, "the live body is read before any step judges it");
  assertStringIncludes(steps[0].run!, '> "$RUNNER_TEMP/body.txt"');
  const judges = steps.filter((s) => s.run?.includes("$BODY"));
  assertEquals(judges.length, 3);
  for (const s of judges) assertStringIncludes(s.run!, 'if [ -n "${LIVE:-}" ] && [ -f "$LIVE" ]; then BODY=$(cat "$LIVE"); fi', s.name);
  // The stale body is valid and the live file (any tracked file with no Closes line) is not: the live one is judged.
  const stale = "Closes MESITA-1\nDocs: none — tooling only, no product knowledge changed";
  assert((await check(stale)).ok);
  const r = await check(stale, "claude/MESITA-1-x", new URL("../deno.json", import.meta.url).pathname);
  assert(!r.ok);
  assertStringIncludes(r.out, "CLOSES MISSING");
  // No live file: the payload is the fallback.
  assert((await check(stale, "claude/MESITA-1-x", "/nonexistent/body.txt")).ok);
});

Deno.test("closes.yml: every legitimate Docs form passes", async () => {
  for (const docs of pass) {
    for (const eol of ["\n", "\r\n"]) {
      const r = await check(
        ["Closes MESITA-1", docs, "", "body"].join(eol),
      );
      assert(
        r.ok,
        `${JSON.stringify(docs)} (${JSON.stringify(eol)}): ${r.out}`,
      );
    }
  }
});

Deno.test("closes.yml: a Docs: none reason under four words is refused (MESITA-6534)", async () => {
  for (
    const docs of [
      "Docs: none — wallet",
      "Docs: none — tooling",
      "Docs: none - copy only",
      "Docs: none — three words only",
      "Docs: none —   wallet  ",
    ]
  ) {
    const r = await check(`Closes MESITA-1\n${docs}\n\nbody`);
    assert(!r.ok, `${JSON.stringify(docs)} passed`);
    assertStringIncludes(r.out, "DOCS REASON TOO SHORT");
  }
});

Deno.test("closes.yml: a quoted short example under a valid Docs line still passes", async () => {
  for (
    const valid of [
      "Docs: docs/guest-web/overview.md",
      "Docs: none — tooling only, no product knowledge changed",
    ]
  ) {
    const r = await check(
      `Closes MESITA-1\n${valid}\n\nThe rule now refuses:\n\`\`\`\nDocs: none — wallet\n\`\`\``,
    );
    assert(r.ok, `${JSON.stringify(valid)}: ${r.out}`);
  }
});

Deno.test("closes.yml: the other refusals still fire", async () => {
  const cases: [string, string, string?][] = [
    ["Docs: docs/guest-web/overview.md", "CLOSES MISSING"],
    [
      "Closes MESITA-1\nCloses MESITA-2\nDocs: docs/a.md",
      "MORE THAN ONE CLOSES",
    ],
    ["Closes MESITA-1\nno docs line", "DOCS LINE MISSING"],
    ["Closes MESITA-1\nDocs: none", "DOCS LINE MISSING"],
    ["Closes MESITA-1\nDocs: apps/web-admin/src", "DOCS LINE MISSING"],
    [
      "Closes MESITA-1\nDocs: docs/a.md",
      "BRANCH ID MISMATCH",
      "claude/MESITA-12-x",
    ],
  ];
  for (const [body, what, head] of cases) {
    const r = await check(body, head);
    assert(!r.ok, `${JSON.stringify(body)} passed`);
    assertStringIncludes(r.out, what);
  }
  const ok = await check("Closes MESITA-1\nDocs: docs/a.md");
  assertEquals(ok.ok, true, ok.out);
  assertStringIncludes(ok.out, "ok: Closes MESITA-1");
});

async function withFiles(
  step: string,
  body: string,
  files: string[],
): Promise<{ ok: boolean; out: string }> {
  // The changed-file list arrives on stdin: test:rules may read and run bash, never write.
  const child = new Deno.Command("bash", {
    args: ["--noprofile", "--norc", "-eo", "pipefail", "-c", step],
    env: { BODY: body, CHANGED: "/dev/stdin" },
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const w = child.stdin.getWriter();
  await w.write(new TextEncoder().encode(files.join("\n") + "\n"));
  await w.close();
  const { code, stdout, stderr } = await child.output();
  const dec = new TextDecoder();
  return { ok: code === 0, out: dec.decode(stdout) + dec.decode(stderr) };
}

// THE BUSINESS TWIN (MESITA-7579, first MESITA-6845): the step that reads the PR's changed files.
const twin = wf.jobs.closes.steps.find((s) =>
  s.name?.startsWith("A Business change")
)!.run!;
const business = (body: string, files: string[]) =>
  withFiles(twin, body, files);

const WEB = "apps/web-business/src/app/(console)/places/[id]/activity/past-bids/page.tsx";
const PHONE = "apps/mobile/business/src/features/business/screens/past-bids-screen.tsx";

Deno.test("closes.yml: a PR on one Business surface needs its twin or a Business line", async () => {
  for (
    const files of [[WEB], [PHONE], [
      PHONE,
      "apps/mobile/business/src/app/business/places.tsx",
    ], ["apps/mobile/business/src/features/side-menu.tsx"]]
  ) {
    const r = await business("Closes MESITA-1\nDocs: docs/a.md", files);
    assert(!r.ok, `${files} passed`);
    assertStringIncludes(r.out, "BUSINESS TWIN MISSING");
  }
  const short = await business("Closes MESITA-1\nBusiness: none — copy only", [
    WEB,
  ]);
  assert(!short.ok, "a three-word reason passed");
  const prose = await business("Closes MESITA-1\nsee Business: MESITA-7577 later", [
    WEB,
  ]);
  assert(!prose.ok, "a Business line inside prose passed");
});

Deno.test("closes.yml: both surfaces, neither, tests only, or a valid Business line pass", async () => {
  const cases: [string, string[]][] = [
    ["Closes MESITA-1", [WEB, PHONE]],
    ["Closes MESITA-1", [WEB, "apps/mobile/shared/src/components/side-menu.tsx"]],
    ["Closes MESITA-1", [
      "apps/web-admin/src/app/page.tsx",
      "apps/mobile/consumer/src/app/(tabs)/pay/index.tsx",
    ]],
    ["Closes MESITA-1", ["apps/web-business/src/lib/money.test.ts"]],
    ["Closes MESITA-1", ["apps/mobile/business/src/generated/business/words.ts"]],
    // While the phone app catches up (MESITA-7577), web work names the catch-up.
    ["Closes MESITA-1\nBusiness: MESITA-7577", [WEB]],
    ["Closes MESITA-1\ntwin: MESITA-7577", [WEB]],
    ["Closes MESITA-1\r\nBusiness: none — the phone has no payouts page", [
      WEB,
    ]],
    ["Closes MESITA-1\nBusiness: none - a fix in phone-only push code", [
      PHONE,
    ]],
  ];
  for (const [body, files] of cases) {
    const r = await business(body, files);
    assert(r.ok, `${JSON.stringify(body)} ${files}: ${r.out}`);
  }
});

// THE DIAGRAMS (MESITA-7120): code behind a lifecycle drawn in docs/diagrams/ changes with its diagram.
const drawn = wf.jobs.closes.steps.find((s) =>
  s.name?.startsWith("A change to a drawn lifecycle")
)!.run!;
const diagrams = (body: string, files: string[]) =>
  withFiles(drawn, body, files);
const F = "supabase/supabase/functions/";
const MOVES: Record<string, string[]> = {
  place: [`${F}_shared/business/credit-line-accept.ts`, "sql:+alter table public.place_credit_lines add column x int;"],
  "commerce-account": [`${F}admin-commerce-account-open/index.ts`, "sql:+alter table public.commerce_accounts add column x int;"],
  memo: [`${F}_shared/discovery/chat-tools.ts`, `${F}consumer-memo-ask/index.ts`],
  money: [`${F}_shared/wallet/fee.ts`, `${F}_shared/payouts/payout.ts`, "sql:+alter table public.payout_config add column x int;"],
  reservation: [`${F}_shared/reservations/reservation-confirm.ts`, "sql:+update public.reservations set status = 'x';"],
  visit: [`${F}_shared/bills/pay-bill.ts`, `${F}service-sign-in/index.ts`, "sql:+create or replace function public.pay_bill_pay("],
  voucher: [`${F}consumer-voucher-buy/index.ts`, "sql:+alter table public.wallet_purchases"],
  bid: [`${F}_shared/wallet/bids.ts`, "sql:+alter table public.wallet_bids"],
  refund: [`${F}_shared/refunds/pay-refund.ts`, "sql:+alter table public.commerce_refunds add column x int;"],
  referral: [`${F}_shared/partners/commission.ts`, "sql:+alter table public.partner_commissions"],
};

Deno.test("closes.yml: every lifecycle in docs/diagrams/ is mapped to its code, and that code needs its own diagram", async () => {
  assertEquals(
    Object.keys(MOVES).sort(),
    DIAGRAMS.filter((d) => d !== "README").sort(),
    "a new lifecycle in docs/diagrams/ needs a row in closes.yml's MAP and here",
  );
  for (const [name, files] of Object.entries(MOVES)) {
    for (const f of files) {
      const alone = await diagrams("Closes MESITA-1", [f]);
      assert(!alone.ok, `${f} passed with no diagram`);
      assertStringIncludes(alone.out, `DIAGRAM NOT UPDATED: ${name} (`);
      const other = name === "bid" ? "visit" : "bid";
      const wrong = await diagrams("", [f, `docs/diagrams/${other}.mmd`]);
      assert(!wrong.ok, `${f} passed with ${other}'s diagram`);
      for (const d of [`docs/diagrams/${name}.mmd`, `docs/diagrams/${name}.md`]) {
        const r = await diagrams("", [f, d]);
        assert(r.ok, `${f} ${d}: ${r.out}`);
      }
    }
  }
  assert((await diagrams("", [MOVES.visit[0], "docs/diagrams/visit-paying.mmd"])).ok);
});

Deno.test("closes.yml: a Diagrams reason, tests and undrawn code pass; a short reason does not", async () => {
  const cases: [string, string[]][] = [
    ["Closes MESITA-1\r\nDiagrams: none — a log line, no state moved", [
      MOVES.visit[0],
      MOVES.bid[0],
    ]],
    ["", [`${F}_shared/bills/own-bill.test.ts`]],
    ["", ["apps/web-admin/src/app/page.tsx", "sql:+alter table public.profiles"]],
  ];
  for (const [body, files] of cases) {
    const r = await diagrams(body, files);
    assert(r.ok, `${JSON.stringify(body)} ${files}: ${r.out}`);
  }
  assert(!(await diagrams("Diagrams: none — copy only", [MOVES.visit[0]])).ok);
});
