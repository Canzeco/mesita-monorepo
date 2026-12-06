import assert from "node:assert/strict";
import test from "node:test";
import { EMBEDDING_DIMS, embeddingFacts, embeddingFields, vectorLiteral, writtenSubject } from "./embedding.ts";

test("facts keep name, place, and about, and skip an empty about", () => {
  assert.equal(
    embeddingFacts({
      name: "Casa Luminar",
      zone: "Condesa",
      city: "CDMX",
      address: "Av. Ámsterdam 1",
      description: "Cocina de mercado",
    }),
    "Name: Casa Luminar\nLocation: Condesa, CDMX\nAddress: Av. Ámsterdam 1\nAbout: Cocina de mercado",
  );
});

test("a vector is the pgvector literal", () => {
  assert.equal(vectorLiteral([0.1, 0.2]), "[0.100000,0.200000]");
});

test("a short vector is left off the place", () => {
  assert.equal(embeddingFields([0.1], "text"), null);
  const full = Array.from({ length: EMBEDDING_DIMS }, () => 0.1);
  const fields = embeddingFields(full, "text");
  assert.equal(fields?.embedding_source_text, "text");
  // The summary vector only: no name vector is written (MESITA-2900).
  assert.deepEqual(Object.keys(fields ?? {}).sort(), ["embedding", "embedding_source_text"]);
});

test("the vector reads the profile as written: Google's name, address and the run's description (MESITA-2801)", async () => {
  const subject = writtenSubject({
    google_name: "Strana",
    address: "Saved address 1",
    description: "The saved presentation.",
  });
  if (!subject) throw new Error("a named patch has a subject");
  assert.equal(subject.name, "Strana");
  assert.match(subject.facts, /^Name: Strana$/m);
  assert.match(subject.facts, /^Address: Saved address 1$/m);
  assert.match(subject.facts, /^About: The saved presentation\.$/m);
  // The stored text is the text the vector embeds.
  const fields = embeddingFields(new Array(EMBEDDING_DIMS).fill(0), subject.facts);
  assert.equal(fields?.embedding_source_text, subject.facts);
});

test("the facts name is Google's label, and a patch without one has no subject", () => {
  assert.equal(writtenSubject({ google_name: "C" })?.name, "C");
  assert.equal(writtenSubject({ description: "no name" }), null);
});
