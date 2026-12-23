import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument, StandardFonts } from "npm:pdf-lib@1.17.1";
import { printable, qrSvg, sheetPdf } from "./sheet.ts";

const url = "https://rewards.mesita.ai/11111111-1111-4111-8111-111111111111";

// A character the font cannot draw throws in pdf-lib: the owner would get no sheet.
Deno.test("the sheet draws whatever a place is called", async () => {
  for (const name of ["Café Ñandú 🍕", "寿司", "", null, "W".repeat(200), `${"The Very Long Restaurant ".repeat(8)}`]) {
    const doc = await PDFDocument.load(await sheetPdf({ name, url, language: "es", poweredBy: true }));
    assertEquals(doc.getPageCount(), 1);
    assert(!doc.getTitle()!.includes("🍕"));
  }
});

Deno.test("a name keeps its words and letters on paper", async () => {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold);
  for (const [name, printed] of [["Casa\nMaría", "Casa María"], ["Phở 24", "Pho 24"], ["Łódź Café", "Lódz Café"], ["Taco 🌮 Bar", "Taco Bar"]]) {
    assertEquals(printable(font, name), printed);
  }
});

Deno.test("the SVG is one QR with its quiet edge", () => {
  assert(/^<svg [^>]*viewBox="0 0 (\d+) \1"/.test(qrSvg(url)));
});
