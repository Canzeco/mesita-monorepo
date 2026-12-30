// The sheet a place prints for its Rewards card (MESITA-7708): one Letter
// page with the place's name and one QR to rewards.mesita.ai/<place id>, which forwards to mesita.ai/w/. It
// never says how many visits or what the reward is, so changing them never
// makes the paper wrong (docs/rewards/business-page.md).

import { PDFDocument, type PDFFont, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import QRCode from "npm:qrcode@1.5.4";

export type SheetLanguage = "en" | "es";
export type SheetInput = { name: string | null; url: string; language: SheetLanguage; poweredBy: boolean };

const WORDS: Record<SheetLanguage, { title: string; how: string }> = {
  en: { title: "Your visits card", how: "Scan it with your camera. No app needed." },
  es: { title: "Tu tarjeta de visitas", how: "Escanéalo con tu cámara. No necesitas app." },
};

const PAGE = { width: 612, height: 792 };
const MARGIN = 54;
const CM = 72 / 2.54;
const QR_SIDE = 8 * CM;
const INK = rgb(0.078, 0.027, 0.047);

/** The QR's dark squares as one path on a grid of `size`, one unit a square. */
function qrPath(url: string): { size: number; path: string } {
  const { size, data } = QRCode.create(url, { errorCorrectionLevel: "Q" }).modules;
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y * size + x]) continue;
      let run = 1;
      while (x + run < size && data[y * size + x + run]) run++;
      path += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { size, path };
}

/** The same QR as an SVG, with the four empty squares a camera needs around it. */
export function qrSvg(url: string): string {
  const { size, path } = qrPath(url);
  const side = size + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${side}v${side}H0z"/><path transform="translate(4 4)" d="${path}"/></svg>`;
}

/** Letters whose stroke is not an accent, so nothing separates them. */
const PLAIN: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i" };

/** The name as this font can print it: a letter with an accent it lacks
 *  prints without it; emoji and other scripts drop out. */
export function printable(font: PDFFont, text: string): string {
  const known = new Set(font.getCharacterSet());
  const has = (c: string) => known.has(c.codePointAt(0)!);
  const one = (c: string) => has(c) ? c : PLAIN[c] ?? [...c.normalize("NFD")].filter(has).join("");
  return [...text.normalize("NFC").replace(/\s+/g, " ")].map(one).join("").replace(/ +/g, " ").trim();
}

/** The name on one or two lines, at the largest size that fits; the last
 *  size cuts what is left with an ellipsis. */
function nameLines(font: PDFFont, name: string, width: number): { size: number; lines: string[] } {
  const fits = (s: string, size: number) => font.widthOfTextAtSize(s, size) <= width;
  for (const size of [40, 34, 28, 24]) {
    const lines = [""];
    for (const word of name.split(" ")) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (fits(next, size) || !lines[lines.length - 1]) lines[lines.length - 1] = next;
      else lines.push(word);
    }
    if (lines.length <= 2 && lines.every((l) => fits(l, size))) return { size, lines };
  }
  let cut = name;
  while (cut && !fits(`${cut}…`, 24)) cut = [...cut].slice(0, -1).join("");
  return { size: 24, lines: [`${cut.trim()}…`] };
}

export async function sheetPdf({ name, url, language, poweredBy }: SheetInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const words = WORDS[language];
  const [bold, regular] = await Promise.all([doc.embedFont(StandardFonts.HelveticaBold), doc.embedFont(StandardFonts.Helvetica)]);
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const center = (text: string, font: PDFFont, size: number, y: number) =>
    page.drawText(text, { x: (PAGE.width - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color: INK });

  const shown = printable(bold, name ?? "");
  const head = shown ? nameLines(bold, shown, PAGE.width - MARGIN * 2) : { size: 0, lines: [] };
  const qrTop = PAGE.height - 270;
  // The words sit on the QR from below, so one line or two both end close to it.
  center(words.title, regular, 24, qrTop + 32);
  head.lines.toReversed().forEach((line, i) => center(line, bold, head.size, qrTop + 80 + i * head.size * 1.15));

  const { size, path } = qrPath(url);
  page.drawSvgPath(path, { x: (PAGE.width - QR_SIDE) / 2, y: qrTop, scale: QR_SIDE / size, color: rgb(0, 0, 0) });
  center(words.how, regular, 18, qrTop - QR_SIDE - 48);
  if (poweredBy) center("Powered by Mesita", regular, 12, MARGIN);

  doc.setTitle(`${shown || "Mesita"} · ${words.title}`);
  return await doc.save();
}
