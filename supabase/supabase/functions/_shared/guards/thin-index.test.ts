// A function's index.ts is its door, not its body (MESITA-5448): method,
// authenticate, validate, ONE call into a domain module under _shared/, and
// the reply. The work lives in the domain module, where the next caller can
// share it and phase 4 can switch its tables in one place.
//
// The header comment is the function's documentation and is not counted;
// code lines are. Over the limit, move the body into _shared/<domain>/.

import { assertEquals } from "jsr:@std/assert@1";
import { fromFileUrl, join } from "jsr:@std/path@1";

const FUNCTIONS = fromFileUrl(new URL("../../", import.meta.url));
const MAX_CODE_LINES = 60;

function codeLines(src: string): number {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, "");
  return noBlock.split("\n").filter((l) => {
    const t = l.trim();
    return t !== "" && !t.startsWith("//");
  }).length;
}

Deno.test(`THIN INDEX: every index.ts holds at most ${MAX_CODE_LINES} lines of code`, () => {
  const fat: string[] = [];
  for (const e of Deno.readDirSync(FUNCTIONS)) {
    if (!e.isDirectory || e.name.startsWith("_")) continue;
    let src: string;
    try {
      src = Deno.readTextFileSync(join(FUNCTIONS, e.name, "index.ts"));
    } catch {
      continue;
    }
    const n = codeLines(src);
    if (n > MAX_CODE_LINES) fat.push(`${e.name} (${n})`);
  }
  assertEquals(fat.sort(), [], "move the body into a _shared/<domain>/ module; index.ts keeps the door, the checks, one call and the reply");
});
