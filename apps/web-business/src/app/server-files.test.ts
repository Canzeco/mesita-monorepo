import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// A page, layout or loading screen runs on the server. A plain function or
// string it takes from a "use client" file is a stand-in there: Engagement
// crashed on every open (MESITA-7495) while typecheck, lint and build passed.
// Components are fine; so are types.
const SRC = path.resolve(__dirname, "..");
const isClient = (s: string) => /^(?:\s|\/\/.*\n|\/\*[\s\S]*?\*\/)*["']use client["']/.test(s);
const isComponent = (name: string) => /^[A-Z][A-Za-z0-9]*$/.test(name) && /[a-z]/.test(name);

function fileOf(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  return base ? ([".ts", ".tsx", "/index.ts", "/index.tsx"].map((e) => base + e).find(existsSync) ?? null) : null;
}

it("server files take only components from client files", () => {
  const files = readdirSync(__dirname, { recursive: true, encoding: "utf8" })
    .filter((f) => /(^|\/)(page|layout|loading|not-found)\.tsx$/.test(f))
    .map((f) => path.join(__dirname, f));
  expect(files.length).toBeGreaterThan(10);
  const bad: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (isClient(text)) continue;
    for (const [, names, spec] of text.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
      const target = fileOf(file, spec);
      if (!target || !isClient(readFileSync(target, "utf8"))) continue;
      for (const raw of names.split(",")) {
        const name = raw.trim().split(" as ")[0];
        if (name && !name.startsWith("type ") && !isComponent(name)) bad.push(`${path.relative(SRC, file)}: ${name}`);
      }
    }
  }
  expect(bad).toEqual([]);
});
