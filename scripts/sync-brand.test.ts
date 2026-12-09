// The brand source cannot generate a broken token (MESITA-5854). Removing
// `type.display.tracking` from brand.json once passed the schema and wrote the
// literal `undefined` into every app's tokens; an app could leave the
// wordmark's custom property unset and pass. Both are the loss guarded here:
// a broken value shipped to every app as generated, unreviewed output.

import { assert, assertEquals } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import { nextFontLoads, validate } from "./brand-check.ts";

const root = dirname(dirname(fromFileUrl(import.meta.url)));
const SCRIPT = join(root, "scripts", "sync-brand.ts");
const brandText = await Deno.readTextFile(join(root, "assets", "brand", "brand.json"));
const schema = JSON.parse(await Deno.readTextFile(join(root, "assets", "brand", "brand.schema.json")));
const brand = () => JSON.parse(brandText);

/** Every key path of brand.json, objects only (an array is removed whole). */
function keyPaths(v: unknown, path: string[] = []): string[][] {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return [];
  return Object.entries(v).flatMap(([k, x]) => [[...path, k], ...keyPaths(x, [...path, k])]);
}

function without(path: string[]): Record<string, unknown> {
  const b = brand();
  let node = b;
  for (const k of path.slice(0, -1)) node = node[k];
  delete node[path.at(-1)!];
  return b;
}

/** Runs the generator on `source`, writing every generated file under a fresh
 *  folder; returns its exit code, its errors and that folder. */
async function run(source: unknown, ...args: string[]) {
  const dir = await Deno.makeTempDir({ prefix: "MESITA-5854-sync-brand-" });
  const brandFile = join(dir, "brand.json");
  await Deno.writeTextFile(brandFile, JSON.stringify(source));
  const out = join(dir, "out");
  const { code, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-read", "--allow-write", SCRIPT, "--brand", brandFile, "--out", out, ...args],
    stdout: "null",
    stderr: "piped",
  }).output();
  return { code, stderr: new TextDecoder().decode(stderr), out };
}

/** How often `undefined` and `NaN` appear in each generated file. The logo
 *  component has two `undefined`s of its own; a missing value adds more. */
async function holes(dir: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  async function walk(d: string) {
    for await (const e of Deno.readDir(d)) {
      const p = join(d, e.name);
      if (e.isDirectory) await walk(p);
      else counts.set(p.slice(dir.length), (await Deno.readTextFile(p)).match(/\bundefined\b|\bNaN\b/g)?.length ?? 0);
    }
  }
  await walk(dir);
  return counts;
}

Deno.test("brand.json as it stands passes the schema", () => {
  assertEquals(validate(schema, brand()), []);
});

Deno.test("type.display.tracking is required: the generator writes it into every app", () => {
  assertEquals(validate(schema, without(["type", "display", "tracking"])), ["type.display.tracking: required, and missing"]);
});

Deno.test("removing any key either fails the schema by its path or generates no undefined", async () => {
  const baseline = await run(brand());
  assertEquals(baseline.code, 0, baseline.stderr);
  const expected = await holes(baseline.out);
  // A file the baseline does not write for one app (targets.components gives
  // it fewer brand components) is held to the same file of another app.
  const anyApp = (file: string) => file.replace(/^\/apps\/[^/]+\//, "/apps/*/");
  const expectedAnyApp = new Map([...expected].map(([file, n]) => [anyApp(file), n]));

  const optional: string[][] = [];
  for (const path of keyPaths(brand())) {
    if (path[0] === "$schema") continue;
    const errors = validate(schema, without(path));
    if (errors.length === 0) optional.push(path);
    else assert(errors.some((e) => e.includes(path.join("."))), `removing ${path.join(".")} fails as ${errors.join(" | ")}`);
  }
  assert(optional.length > 0);

  // A key the schema lets go is one the generator does without: it either
  // refuses by name (no crash) or writes no `undefined` and no `NaN`.
  for (let i = 0; i < optional.length; i += 8) {
    await Promise.all(optional.slice(i, i + 8).map(async (path) => {
      const name = path.join(".");
      const r = await run(without(path));
      try {
        if (r.code !== 0) {
          assert(r.stderr.trim() !== "" && !/Uncaught|TypeError/.test(r.stderr), `removing ${name} crashed: ${r.stderr}`);
          return;
        }
        for (const [file, n] of await holes(r.out)) {
          assertEquals(n, expected.get(file) ?? expectedAnyApp.get(anyApp(file)) ?? 0,`removing ${name} writes undefined or NaN into ${file}`);
        }
      } finally {
        await Deno.remove(dirname(r.out), { recursive: true });
      }
    }));
  }
  await Deno.remove(dirname(baseline.out), { recursive: true });
});

Deno.test("an app of type.wordmark.apps whose layout does not set --font-wordmark fails the check", async () => {
  const b = brand();
  b.type.wordmark.apps.push("web-service");
  const r = await run(b, "--check");
  assertEquals(r.code, 1);
  assert(
    r.stderr.includes("apps/web-service/src/app/layout.tsx: does not load Outfit from next/font/google, the wordmark family"),
    r.stderr,
  );
});

Deno.test("a layout that loads the family without its variable is refused by the same rule", () => {
  const [load] = nextFontLoads(`import { Outfit } from 'next/font/google';\nconst o = Outfit({ subsets: ['latin'] });\n<html className={o.className}>`);
  assertEquals(load, { family: "Outfit", variable: null, applied: false });
});

Deno.test("next/font imports are read in single and double quotes, aliases included", () => {
  const source = `import { Inter, Outfit as Word } from 'next/font/google';\n` +
    `const inter = Inter({ variable: '--font-body', subsets: ['latin'] });\n` +
    `const word = Word({\n  variable: "--font-wordmark",\n  weight: "700",\n});\n` +
    `<html className={\`\${inter.variable} \${word.variable}\`}>`;
  assertEquals(nextFontLoads(source), [
    { family: "Inter", variable: "--font-body", applied: true },
    { family: "Outfit", variable: "--font-wordmark", applied: true },
  ]);
});

Deno.test("a nested brace in the options does not hide the variable", () => {
  const source = `import { Outfit } from "next/font/google";\n` +
    `const o = Outfit({\n  axes: {},\n  fallback: pick({ a: "}" }),\n  // variable: "--font-wrong"\n  variable: "--font-wordmark",\n  preload: false,\n});\n` +
    `<html className={o.variable}>`;
  assertEquals(nextFontLoads(source), [{ family: "Outfit", variable: "--font-wordmark", applied: true }]);
});

// `--out` or `--brand` with no value once fell through to the default and
// wrote into the repo (MESITA-5902). The run may write only into a temp
// folder, so a regression fails on permission instead of touching the repo.
for (const args of [["--out"], ["--out", "--check"], ["--brand"]]) {
  Deno.test(`sync-brand ${args.join(" ")} with no value exits non-zero and writes nothing`, async () => {
    const dir = await Deno.makeTempDir({ prefix: "MESITA-5902-sync-brand-" });
    const { code, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ["run", "--allow-read", `--allow-write=${dir}`, SCRIPT, ...args],
      stdout: "null",
      stderr: "piped",
    }).output();
    const err = new TextDecoder().decode(stderr);
    assertEquals(code, 2, err);
    assert(err.includes(`${args[0]} needs a value`), err);
    assertEquals([...Deno.readDirSync(dir)], []);
    await Deno.remove(dir, { recursive: true });
  });
}
