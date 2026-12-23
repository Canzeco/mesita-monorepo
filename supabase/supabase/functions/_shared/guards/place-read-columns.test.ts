// MESITA-7736: readPlaces takes the code names of a place's columns (`state`,
// `boost_tier`) and throws on any other, the database's names (`status`)
// included. The select is a string, so no type check sees a wrong one: the
// function answers 500 on every call. This runs every select written at its
// call through the real reader. A select held in a constant is not read here;
// of a template, the names written in it are.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "../places/place-read.ts";

const FUNCTIONS_DIR = new URL("../../", import.meta.url);

/** A readPlaces( call and its first argument: a name, or a call such as `anonClient(env)`. */
const CALL = /\breadPlaces\(\s*[\w.]+(?:\([^()]*\))?\s*,\s*/g;
const LITERAL = /^(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/;

function literalSelects(src: string): string[] {
  const found: string[] = [];
  for (const m of src.matchAll(CALL)) {
    const lit = LITERAL.exec(src.slice(m.index + m[0].length));
    if (lit) found.push((lit[1] ?? lit[2] ?? lit[3]).replace(/\$\{[^}]*\}/g, ""));
  }
  return found;
}

/** What the real reader says of a select, or null when it takes it. */
function refusal(select: string): string | null {
  try {
    void readPlaces({} as SupabaseClient, select).select;
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

async function* sources(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isDirectory) yield* sources(new URL(`${entry.name}/`, dir));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) yield new URL(entry.name, dir);
  }
}

Deno.test("the scan reads every way a select is written at its call, and the reader refuses a database name", () => {
  const src = 'readPlaces(admin, "id, status"); readPlaces(\n  anonClient(env),\n  `id, ${ZONE}, state`,\n); readPlaces(admin, COLUMNS)';
  assertEquals(literalSelects(src), ["id, status", "id, , state"]);
  assertEquals(literalSelects(src).map(refusal), ["place-read: unknown place column status", null]);
});

Deno.test("every select written at a readPlaces call names columns the reader knows", async () => {
  const refused: string[] = [];
  let read = 0;
  for await (const file of sources(FUNCTIONS_DIR)) {
    for (const select of literalSelects(await Deno.readTextFile(file))) {
      read++;
      const why = refusal(select);
      if (why) refused.push(`${file.pathname.slice(FUNCTIONS_DIR.pathname.length)}: ${why}`);
    }
  }
  assertEquals(refused.sort(), []);
  // A scan that stopped matching would pass on nothing.
  assertEquals(read > 50, true, `only ${read} selects found`);
});
