// brand-check.ts — the two readings scripts/sync-brand.ts makes before it
// writes anything, kept here so its test can call them without running it.
//
//   validate()      holds assets/brand/brand.json to assets/brand/brand.schema.json.
//                   The schema requires every key the generator reads, so a
//                   missing key stops the run by its path instead of writing
//                   the literal `undefined` into every app (MESITA-5854).
//   nextFontLoads() reads the families a source file loads from
//                   next/font/google, the custom property each one is given
//                   and whether the file applies it.

type Schema = Record<string, unknown>;

/** The keywords brand.schema.json may use. Any other one is refused, so the
 *  schema can never say something this validator does not hold. */
const KEYWORDS = new Set([
  "$schema", "$id", "$defs", "$ref", "title", "description",
  "type", "required", "properties", "additionalProperties", "propertyNames",
  "items", "minItems", "uniqueItems", "enum", "const", "pattern",
  "minimum", "maximum", "exclusiveMinimum", "multipleOf", "anyOf",
]);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const at = (path: string, key: string | number) => (path === "" ? String(key) : `${path}.${key}`);

function typeOk(type: string, v: unknown): boolean {
  switch (type) {
    case "object": return isObject(v);
    case "array": return Array.isArray(v);
    case "string": return typeof v === "string";
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "integer": return Number.isInteger(v);
    case "boolean": return typeof v === "boolean";
    default: throw new Error(`brand.schema.json: unknown type "${type}"`);
  }
}

/** Every way `value` breaks `schema`, each as "<path>: <what>", where the path
 *  is the key's dotted path in brand.json (e.g. `type.display.tracking`). */
export function validate(root: Schema, value: unknown): string[] {
  const defs = (root.$defs ?? {}) as Record<string, Schema>;
  const errors: string[] = [];

  function walk(s: Schema, v: unknown, path: string, out: string[]): void {
    for (const k of Object.keys(s)) {
      if (!KEYWORDS.has(k)) throw new Error(`brand.schema.json: the keyword "${k}" is not one sync-brand holds`);
    }
    const name = path === "" ? "brand.json" : path;
    if (typeof s.$ref === "string") {
      const ref = /^#\/\$defs\/([\w-]+)$/.exec(s.$ref)?.[1];
      if (ref === undefined || defs[ref] === undefined) throw new Error(`brand.schema.json: unknown $ref ${s.$ref}`);
      walk(defs[ref], v, path, out);
    }
    if (typeof s.type === "string" && !typeOk(s.type, v)) {
      out.push(`${name}: not a ${s.type}`);
      return;
    }
    if ("const" in s && v !== s.const) out.push(`${name}: must be ${JSON.stringify(s.const)}`);
    if (Array.isArray(s.enum) && !s.enum.includes(v)) out.push(`${name}: ${JSON.stringify(v)} is not one of ${s.enum.join(", ")}`);
    if (typeof v === "string" && typeof s.pattern === "string" && !new RegExp(s.pattern, "u").test(v)) {
      out.push(`${name}: "${v}" does not match ${s.pattern}`);
    }
    if (typeof v === "number") {
      if (typeof s.minimum === "number" && v < s.minimum) out.push(`${name}: ${v} is under ${s.minimum}`);
      if (typeof s.maximum === "number" && v > s.maximum) out.push(`${name}: ${v} is over ${s.maximum}`);
      if (typeof s.exclusiveMinimum === "number" && !(v > s.exclusiveMinimum)) out.push(`${name}: ${v} is not over ${s.exclusiveMinimum}`);
      if (typeof s.multipleOf === "number" && v % s.multipleOf !== 0) out.push(`${name}: ${v} is not a multiple of ${s.multipleOf}`);
    }
    if (Array.isArray(v)) {
      if (typeof s.minItems === "number" && v.length < s.minItems) out.push(`${name}: fewer than ${s.minItems} items`);
      if (s.uniqueItems === true && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) out.push(`${name}: repeats an item`);
      if (isObject(s.items)) v.forEach((x, i) => walk(s.items as Schema, x, at(path, i), out));
    }
    if (isObject(v)) {
      for (const key of (s.required ?? []) as string[]) {
        if (!(key in v)) out.push(`${at(path, key)}: required, and missing`);
      }
      const props = (s.properties ?? {}) as Record<string, Schema>;
      for (const [key, x] of Object.entries(v)) {
        const names = s.propertyNames as Schema | undefined;
        if (names !== undefined) walk(names, key, `${at(path, key)} (the name)`, out);
        if (key in props) walk(props[key], x, at(path, key), out);
        else if (s.additionalProperties === false) out.push(`${at(path, key)}: not a key of the schema`);
        else if (isObject(s.additionalProperties)) walk(s.additionalProperties, x, at(path, key), out);
      }
    }
    if (Array.isArray(s.anyOf)) {
      const tries = (s.anyOf as Schema[]).map((alt) => {
        const o: string[] = [];
        walk(alt, v, path, o);
        return o;
      });
      if (!tries.some((o) => o.length === 0)) {
        out.push(`${name}: none of ${tries.map((o) => `[${o.join("; ")}]`).join(" or ")}`);
      }
    }
  }

  walk(root, value, "", errors);
  return errors;
}

/** One family a file loads from next/font/google. */
export type FontLoad = {
  /** The family's import name: its Google Fonts name, spaces as underscores. */
  family: string;
  /** The custom property its options give it (`variable: "--font-body"`). */
  variable: string | null;
  /** Whether the file puts that property on an element (`x.variable`). */
  applied: boolean;
};

/** The families a source file loads from next/font/google. Imports in single
 *  or double quotes, `X as Y` aliases, one call per binding. */
export function nextFontLoads(source: string): FontLoad[] {
  const imports = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*(["'])next\/font\/google\2/g)]
    .flatMap((m) => m[1].split(","))
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => {
      const [family, local] = n.split(/\s+as\s+/);
      return { family: family.trim(), local: (local ?? family).trim() };
    });
  return imports.map(({ family, local }) => {
    const call = new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*=\\s*${local}\\(\\s*\\{([\\s\\S]*?)\\}\\s*\\)`).exec(source);
    const variable = call ? (/variable\s*:\s*(["'])(--[\w-]+)\1/.exec(call[2])?.[2] ?? null) : null;
    const applied = call !== null && new RegExp(`\\b${call[1]}\\.variable\\b`).test(source);
    return { family, variable, applied };
  });
}
