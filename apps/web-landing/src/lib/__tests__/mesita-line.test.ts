import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MESITA_LINE, MESITA_LINE_SHOWN } from "../mesita-line";

// A wrong digit sends guests to a stranger's phone.
it("dials and shows the number the server's agents answer", () => {
  const server = readFileSync(
    join(
      __dirname,
      "../../../../../supabase/supabase/functions/_shared/integrations/elevenlabs/elevenlabs.ts",
    ),
    "utf8",
  );
  expect(server).toContain(`export const MESITA_LINE = "${MESITA_LINE}";`);
  expect(MESITA_LINE_SHOWN.replaceAll(" ", "")).toBe(MESITA_LINE);
});
