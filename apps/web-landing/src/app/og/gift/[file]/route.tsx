import { ImageResponse } from "next/og";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { getGiftPreview } from "@/lib/gift-preview";
import { jpegResponse, loadGoogleFont } from "@/lib/og-draw";
import { safeDecode } from "@/lib/safe-decode";
import { serverSupabase } from "@/lib/supabase/server";

// /og/gift/<token>.jpg — a gift link's card, the image /g/<token>'s link tags
// name (brought to mesita.ai by MESITA-6439 from the old guest web; the read
// is consumer-gift-preview-get, run here on the server; the token is never
// logged) (Pato, 2026-11-18, MESITA-4363:
// "the image must be the actual gift card and place … profile and place and
// credits and gift box"; "Yes, show sender"). The Mesita card's split: an
// ink panel at the left with a gift-box mark, the amount, the place, and
// the sender's photo and first name; the place's photo at the right. A link
// that is taken back, gone or has no photo gets the Mesita card. Drawn here,
// not by an outside image service: nothing about the gift leaves Mesita.
//
// A CLAIMED GIFT (Pato, 2026-11-18, MESITA-4367: "if the gift gets claimed,
// that preview must change … he will preview claimed right?"): the same card,
// a "Claimed" pill over the amount, the amount struck through, and the photo
// dimmed under a "Claimed" stamp. WhatsApp keeps a link's first preview, so
// only a chat that unfurls the link after the claim sees it.

export const runtime = "nodejs";

const W = 1200;
const H = 630;
const PANEL = 560;

/** The gift box, drawn: a font glyph would need an emoji font. */
function GiftBox() {
  return (
    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13" />
      <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </svg>
  );
}

/** The landing's own share card (app/opengraph-image.tsx). */
function mesitaCard(req: Request): Response {
  return Response.redirect(new URL("/opengraph-image", req.url), 302);
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const token = safeDecode(file).replace(/\.jpe?g$/i, "");
  if (!token) return mesitaCard(req);

  const read = await getGiftPreview(serverSupabase(), token, 4000).catch(() => null);
  if (!read || (read.kind !== "open" && read.kind !== "claimed")) return mesitaCard(req);
  const gift = read;
  if (!gift.placePhoto) return mesitaCard(req);

  const [fraunces, inter] = await Promise.all([
    loadGoogleFont("family=Fraunces:opsz,wght@144,600"),
    loadGoogleFont("family=Inter:wght@500"),
  ]);
  const amount = moneyLabel(gift.amount_cents, gift.currency);
  const sender = gift.senderName ?? "a friend";
  const nameSize = (gift.placeName?.length ?? 0) > 26 ? 34 : 40;
  const claimed = gift.kind === "claimed";

  const png = new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", background: "#0b0b0b" }}>
        <div
          style={{
            width: PANEL,
            height: H,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "52px 48px 48px",
            color: "#fff",
            fontFamily: inter ? "Inter" : undefined,
          }}
        >
          <GiftBox />
          <div style={{ display: "flex", flexDirection: "column" }}>
            {claimed ? (
              <div style={{ display: "flex" }}>
                <div
                  style={{
                    display: "flex",
                    fontSize: 24,
                    color: "#0b0b0b",
                    background: "#fff",
                    borderRadius: 999,
                    padding: "6px 18px",
                  }}
                >
                  Claimed
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 26, color: "rgba(255,255,255,0.7)" }}>Gift card</div>
            )}
            <div
              style={{
                marginTop: claimed ? 14 : 6,
                fontFamily: fraunces ? "Fraunces" : undefined,
                fontSize: 84,
                fontWeight: 600,
                letterSpacing: "-0.02em",
                lineHeight: 1,
                ...(claimed ? { textDecoration: "line-through", color: "rgba(255,255,255,0.55)" } : {}),
              }}
            >
              {amount}
            </div>
            {gift.placeName ? (
              <div style={{ marginTop: 16, fontSize: nameSize, lineHeight: 1.15, display: "flex" }}>
                {`at ${gift.placeName}`}
              </div>
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {gift.senderPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={gift.senderPhoto}
                alt=""
                width={56}
                height={56}
                style={{ width: 56, height: 56, borderRadius: 28, objectFit: "cover", border: "2px solid rgba(255,255,255,0.85)" }}
              />
            ) : (
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  background: "rgba(255,255,255,0.15)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 26,
                }}
              >
                {sender.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              {/* One string per line (MESITA-4365): next/og throws on a
                  line of two text pieces that is not a flex box. */}
              <div style={{ fontSize: 26 }}>{`From ${sender}`}</div>
              <div style={{ fontSize: 20, color: "rgba(255,255,255,0.6)" }}>on Mesita</div>
            </div>
          </div>
        </div>
        <div style={{ width: W - PANEL, height: H, display: "flex", position: "relative" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={gift.placePhoto}
            alt=""
            width={W - PANEL}
            height={H}
            style={{ width: W - PANEL, height: H, objectFit: "cover" }}
          />
          {claimed ? (
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: W - PANEL,
                height: H,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "rgba(0,0,0,0.55)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  border: "6px solid #fff",
                  borderRadius: 18,
                  padding: "10px 34px",
                  color: "#fff",
                  fontSize: 76,
                  fontFamily: fraunces ? "Fraunces" : undefined,
                  fontWeight: 600,
                  letterSpacing: "0.04em",
                  transform: "rotate(-10deg)",
                }}
              >
                CLAIMED
              </div>
            </div>
          ) : null}
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        ...(inter ? [{ name: "Inter", data: inter, weight: 500 as const, style: "normal" as const }] : []),
        ...(fraunces ? [{ name: "Fraunces", data: fraunces, weight: 600 as const, style: "normal" as const }] : []),
      ],
    },
  );
  const jpeg = await jpegResponse(png);
  if (!jpeg) return mesitaCard(req);
  // A gift changes when someone takes it: a short cache, not a day.
  jpeg.headers.set("Cache-Control", "public, max-age=300, s-maxage=300");
  return jpeg;
}
