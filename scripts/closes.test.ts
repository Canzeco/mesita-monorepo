// Runs the real step of .github/workflows/closes.yml ("PR closes its issue", a required check)
// against PR bodies, so the Docs-line rule is tested where it lives, not in a copy (MESITA-6534).
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { parse } from "@std/yaml";

type Workflow = {
  jobs: { closes: { steps: { run?: string }[] } };
};

const wf = parse(
  await Deno.readTextFile(
    new URL("../.github/workflows/closes.yml", import.meta.url),
  ),
) as Workflow;
const script = wf.jobs.closes.steps.find((s) => s.run)!.run!;

async function check(
  body: string,
  head = "claude/MESITA-1-x",
): Promise<{ ok: boolean; out: string }> {
  const { code, stdout, stderr } = await new Deno.Command("bash", {
    args: ["--noprofile", "--norc", "-eo", "pipefail", "-c", script],
    env: { BODY: body, HEAD: head },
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
