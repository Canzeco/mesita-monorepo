// Operator-owned fields (MESITA-2829): the mark that keeps an operator's
// Presentation, tags, families or gallery through every Enrich. Guards against the one failure
// that matters — a run quietly writing over what a person typed.

import { assertEquals } from "jsr:@std/assert@1";
import {
  operatorFieldsInPatch,
  readOperatorFields,
  stripOperatorFields,
  withOperatorFields,
} from "./operator-fields.ts";

Deno.test("readOperatorFields: only the Basics fields, and junk reads as none", () => {
  // "name" left with MESITA-6669: a stored mark of it reads as none.
  assertEquals(readOperatorFields({ operator_fields: ["name", "hours", "tags"] }), ["tags"]);
  assertEquals(readOperatorFields({ operator_fields: ["family_keys"] }), ["family_keys"]);
  assertEquals(readOperatorFields({ operator_fields: "name" }), []);
  assertEquals(readOperatorFields(null), []);
  assertEquals(readOperatorFields({ pins: {} }), []);
});

Deno.test("operatorFieldsInPatch: a typed value is owned, a clearing is not", () => {
  assertEquals(
    operatorFieldsInPatch({ name: "La Cocina", description: "  ", tags: [], hours: {} }),
    ["description"],
  );
  assertEquals(operatorFieldsInPatch({ name: null, tags: ["cozy"] }), ["tags"]);
  // MESITA-6184: an owner who clears the Presentation or the gallery keeps it cleared.
  assertEquals(operatorFieldsInPatch({ description: null, photos: [] }), ["description", "photos"]);
  assertEquals(operatorFieldsInPatch({ phone: "+52" }), []);
  // Families (MESITA-2893): a picked list is owned, an emptied one is not.
  assertEquals(operatorFieldsInPatch({ family_keys: ["tacos", "mexican"] }), ["family_keys"]);
  assertEquals(operatorFieldsInPatch({ family_keys: [] }), []);
  assertEquals(operatorFieldsInPatch({ family_keys: null }), []);
  // The gallery (MESITA-3513): a saved list is owned, an emptied one is not.
  assertEquals(operatorFieldsInPatch({ photos: ["https://x.co/a.jpg"] }), ["photos"]);
  assertEquals(operatorFieldsInPatch({ photos: [] }), ["photos"]);
});

Deno.test("stripOperatorFields: an Enrich write skips the owned columns and reports them", () => {
  const { update, skipped } = stripOperatorFields(
    { description: "Machine prose", tags: ["a"], address: "X" },
    ["description", "tags"],
  );
  assertEquals(update, { address: "X" });
  assertEquals(skipped, ["description", "tags"]);
  // A column the run does not carry is not skipped.
  assertEquals(stripOperatorFields({ address: "X" }, ["tags"]).skipped, []);
});

Deno.test("withOperatorFields: carried through a rebuilt bag; none ⇒ no key", () => {
  const rebuilt = { synthesis: { ok: true }, operator_fields: ["tags"] };
  assertEquals(withOperatorFields(rebuilt, ["tags", "description"]), {
    synthesis: { ok: true },
    operator_fields: ["description", "tags"],
  });
  assertEquals(withOperatorFields(rebuilt, []), { synthesis: { ok: true } });
});

Deno.test("stripOperatorFields: an owned gallery is never written by Enrich (MESITA-3513)", () => {
  const { update, skipped } = stripOperatorFields(
    { photos: ["https://machine.example/1.jpg"], description: "Machine prose" },
    ["photos"],
  );
  assertEquals(update, { description: "Machine prose" });
  assertEquals(skipped, ["photos"]);
});
