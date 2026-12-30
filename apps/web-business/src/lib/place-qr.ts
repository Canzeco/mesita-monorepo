// The QR a place prints (MESITA-8190), as squares: the page draws them as an
// SVG and the PDF (lib/place-sheet.ts) as one path. Error correction Q, so a
// worn or stained sheet still reads.
import QRCode from "qrcode";

/** The QR's dark squares as one path on a grid of `size`, one unit a square. */
export function qrPath(url: string): { size: number; path: string } {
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
