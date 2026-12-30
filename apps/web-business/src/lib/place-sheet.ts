// The sheet a place prints for its counter (MESITA-8190): one Letter page with
// the place's name and one QR. The browser draws it, and only when asked:
// PlaceSheet.tsx loads this file (and pdf-lib) on Download. It says nothing
// that a setting can change, so the paper never goes wrong
// (docs/business-app/payments.md, "QR").
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import { qrPath } from "@/lib/place-qr";

export type SheetLanguage = "en" | "es";

const WORDS: Record<SheetLanguage, { title: string; how: string }> = {
  en: { title: "Find us on Mesita", how: "Scan it with your camera." },
  es: { title: "Encuéntranos en Mesita", how: "Escanéalo con tu cámara." },
};

const PAGE = { width: 612, height: 792 };
const MARGIN = 54;
const CM = 72 / 2.54;
const QR_SIDE = 8 * CM;
const INK = rgb(0.078, 0.027, 0.047);

/** Letters whose stroke is not an accent, so nothing separates them. */
const PLAIN: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i" };

/** The name as this font can print it: a letter with an accent it lacks
 *  prints without it; emoji and other scripts drop out. pdf-lib throws on a
 *  letter its font does not have. */
function printable(font: PDFFont, text: string): string {
  const known = new Set(font.getCharacterSet());
  const has = (c: string) => known.has(c.codePointAt(0)!);
  const one = (c: string) => (has(c) ? c : (PLAIN[c] ?? [...c.normalize("NFD")].filter(has).join("")));
  return [...text.normalize("NFC").replace(/\s+/g, " ")].map(one).join("").replace(/ +/g, " ").trim();
}

/** The name on one or two lines, at the largest size that fits; the last
 *  size cuts what is left with an ellipsis. */
function nameLines(font: PDFFont, name: string, width: number): { size: number; lines: string[] } {
  const fits = (s: string, size: number) => font.widthOfTextAtSize(s, size) <= width;
  for (const size of [40, 34, 28, 24]) {
    const lines = [""];
    for (const word of name.split(" ")) {
      const last = lines[lines.length - 1];
      const next = last ? `${last} ${word}` : word;
      if (fits(next, size) || !last) lines[lines.length - 1] = next;
      else lines.push(word);
    }
    if (lines.length <= 2 && lines.every((l) => fits(l, size))) return { size, lines };
  }
  let cut = name;
  while (cut && !fits(`${cut}…`, 24)) cut = [...cut].slice(0, -1).join("");
  return { size: 24, lines: [`${cut.trim()}…`] };
}

export async function sheetPdf({ name, url, language }: { name: string; url: string; language: SheetLanguage }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const words = WORDS[language];
  const [bold, regular] = await Promise.all([doc.embedFont(StandardFonts.HelveticaBold), doc.embedFont(StandardFonts.Helvetica)]);
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const center = (text: string, font: PDFFont, size: number, y: number) =>
    page.drawText(text, { x: (PAGE.width - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color: INK });

  const shown = printable(bold, name);
  const head = shown ? nameLines(bold, shown, PAGE.width - MARGIN * 2) : { size: 0, lines: [] };
  const qrTop = PAGE.height - 270;
  // The words sit on the QR from below, so one line or two both end close to it.
  center(words.title, regular, 24, qrTop + 32);
  [...head.lines].reverse().forEach((line, i) => center(line, bold, head.size, qrTop + 80 + i * head.size * 1.15));

  const { size, path } = qrPath(url);
  page.drawSvgPath(path, { x: (PAGE.width - QR_SIDE) / 2, y: qrTop, scale: QR_SIDE / size, color: rgb(0, 0, 0) });
  center(words.how, regular, 18, qrTop - QR_SIDE - 48);

  doc.setTitle(`${shown || "Mesita"} · ${words.title}`);
  return await doc.save();
}
