import assert from "node:assert/strict";
import test from "node:test";
import { vectorLiteral } from "./embedding.ts";

test("a vector is the pgvector literal", () => {
  assert.equal(vectorLiteral([0.1, 0.2]), "[0.100000,0.200000]");
});
