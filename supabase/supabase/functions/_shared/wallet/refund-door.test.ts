// MESITA-6064 (Genesis A6.5, money): refunds are Mesita staff's alone. The
// place-facing business-payment-refund function is retired, so a place
// owner's refund request reaches nothing; admin-payment-refund is the one
// door and it answers only to staff.
import { assert, assertEquals } from "jsr:@std/assert@1";

const functionsDir = new URL("../../", import.meta.url);

Deno.test("no place-facing refund function exists, in the repo or in config.toml", async () => {
  let present = true;
  try {
    await Deno.stat(new URL("business-payment-refund", functionsDir));
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
    present = false;
  }
  assertEquals(present, false);
  const config = await Deno.readTextFile(new URL("../config.toml", functionsDir));
  assertEquals(config.includes("business-payment-refund"), false);
  const doors: string[] = [];
  for await (const e of Deno.readDir(functionsDir)) {
    if (e.isDirectory && /^(business|consumer|waiter)-.*refund/.test(e.name)) doors.push(e.name);
  }
  assertEquals(doors, []);
});

Deno.test("admin-payment-refund is the staff door: it requires an admin request before it reads the body", async () => {
  const src = await Deno.readTextFile(new URL("admin-payment-refund/index.ts", functionsDir));
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  const gate = code.indexOf("await requireAdminRequest(req)");
  assert(gate > 0, "the door asks for an admin");
  assert(gate < code.indexOf("await readJson("),"the admin check comes before the body is read");
});
