import { ImageResponse } from "next/og";

import { jpegResponse, loadGoogleFont } from "@/lib/og-draw";
import { displayReferralCode, referralCodeOf } from "@/lib/referral-code";
import { referralCodeState, referralOffer, referralPercent } from "@/lib/referral-link-card";
import { safeDecode } from "@/lib/safe-decode";

// /og/referral/<CODE>.jpg — a referral link's card, the image /r/<CODE>'s
// link tags name (Pato, 2026-12-14, MESITA-6906: an influencer sends the link
// to a restaurant's owner, and the card is the first thing the owner sees).
// Mesita's wine (assets/brand/brand.json pink.800) edge to edge: the logo,
// the code large on a white ticket, and what it takes off. No photo and no
// referrer: the check answers neither. A code that is unknown, ended or
// expired, or a string that could never be a code, gets the Mesita card.
// JPEG through sharp, like the place and gift cards, so WhatsApp keeps it.
//
// NOT BEHIND GUEST_WEB: it is only an image.

export const runtime = "nodejs";

const W = 1200;
const H = 630;
// assets/brand/brand.json: pink.800 (the header wine), pink.200, pink.950.
const WINE = "#940543";
const WINE_SOFT = "#ffccd6";
const WINE_DEEP = "#47071f";

/** The landing's own share card (app/opengraph-image.tsx). */
function mesitaCard(req: Request): Response {
  return Response.redirect(new URL("/opengraph-image", req.url), 302);
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const code = referralCodeOf(safeDecode(file).replace(/\.jpe?g$/i, ""));
  if (!code) return mesitaCard(req);

  const percent = referralPercent(await referralCodeState(code));
  if (percent === null) return mesitaCard(req);

  const [bold, medium, logoSvg] = await Promise.all([
    loadGoogleFont("family=Inter:wght@700"),
    loadGoogleFont("family=Inter:wght@500"),
    fetch(new URL("/brand/logo-horizontal-white.svg", req.url))
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null),
  ]);
  const logo = logoSvg ? `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString("base64")}` : null;
  const shown = displayReferralCode(code);
  // A chosen code is 3 to 6 letters; an older one runs to 15 and steps down.
  const codeSize = shown.length <= 6 ? 168 : shown.length <= 9 ? 128 : shown.length <= 12 ? 100 : 80;
  const family = bold || medium ? "Inter" : undefined;

  const png = new ImageResponse(
    (
      <div
        style={{
          width: W,
          height: H,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: WINE,
          color: "#fff",
          fontFamily: family,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" width={228} height={48} />
          ) : (
            <div style={{ fontSize: 44, fontWeight: 700 }}>Mesita</div>
          )}
          <div style={{ fontSize: 28, fontWeight: 500, color: WINE_SOFT }}>Referral code</div>
        </div>
        <div style={{ display: "flex" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              height: 232,
              padding: "0 56px",
              borderRadius: 36,
              background: "#fff",
              color: WINE_DEEP,
              fontSize: codeSize,
              fontWeight: 700,
              letterSpacing: "0.06em",
              lineHeight: 1,
            }}
          >
            {shown}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          {/* One string per line: next/og throws on a line of two text pieces. */}
          <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.1, whiteSpace: "nowrap" }}>
            {referralOffer(percent)}
          </div>
          <div style={{ fontSize: 28, fontWeight: 500, color: WINE_SOFT }}>mesita.ai</div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        ...(medium ? [{ name: "Inter", data: medium, weight: 500 as const, style: "normal" as const }] : []),
        ...(bold ? [{ name: "Inter", data: bold, weight: 700 as const, style: "normal" as const }] : []),
      ],
    },
  );
  const jpeg = await jpegResponse(png);
  if (!jpeg) return mesitaCard(req);
  // A code can end: an hour, not a day.
  jpeg.headers.set("Cache-Control", "public, max-age=3600, s-maxage=3600");
  return jpeg;
}
