import { ImageResponse } from "next/og";

import { DS_COLOR } from "@/generated/design-system";
import { fetchPlaceDetail, toCanonicalPlaceHrefOrNull } from "@/lib/load-place";
import { cardKey, jpegResponse, loadGoogleFont, mesitaCard } from "@/lib/og-draw";
import { PLACE_PREVIEW_SIZE, placePreviewLine } from "@/lib/place-preview";

// /og/place/<slug>.jpg — a shared place link's card (MESITA-4334): the place's first photo across the top, a
// white band with the name (Inter, bold), the line, and the Mesita mark. Drawn
// by next/og (PNG), then sent as JPEG: a photo PNG runs past 300 KB, where
// WhatsApp drops the preview. A place that is gone, or has no photo, gets
// the landing's own card (/opengraph-image) instead.
//
// NOT BEHIND GUEST_WEB: it is only an image, so the card can be checked on
// production before the switch goes on (J10, MESITA-6442).

export const runtime = "nodejs";

const PHOTO_HEIGHT = 440;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const slug = cardKey(file);
  if (!toCanonicalPlaceHrefOrNull(slug)) return mesitaCard(req);

  const place = await fetchPlaceDetail(slug.trim()).catch(() => null);
  const photo = place?.photos[0] ?? place?.profilePhoto ?? null;
  if (!place || !photo) return mesitaCard(req);

  const [font, sans, markSvg] = await Promise.all([
    loadGoogleFont("family=Inter:wght@700"),
    loadGoogleFont("family=Inter:wght@400"),
    fetch(new URL("/brand/mark-black.svg", req.url))
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null),
  ]);
  const mark = markSvg ? `data:image/svg+xml;base64,${Buffer.from(markSvg).toString("base64")}` : null;
  const line = placePreviewLine(place);
  // A long name steps down so it stays on one line in the band.
  const nameSize = place.name.length > 34 ? 44 : place.name.length > 24 ? 52 : 58;

  const png = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: DS_COLOR.paper }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo}
          alt=""
          width={PLACE_PREVIEW_SIZE.width}
          height={PHOTO_HEIGHT}
          style={{ width: "100%", height: PHOTO_HEIGHT, objectFit: "cover" }}
        />
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 56px",
            gap: 32,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontFamily: font ? "Inter" : undefined,
                fontSize: nameSize,
                fontWeight: 700,
                letterSpacing: "-0.02em",
                lineHeight: 1,
                color: DS_COLOR.ink,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {place.name}
            </div>
            {line ? (
              <div
                style={{
                  marginTop: 18,
                  fontSize: 28,
                  color: DS_COLOR.muted,
                  display: "flex",
                  alignItems: "center",
                  fontFamily: sans ? "Inter" : undefined,
                }}
              >
                {line}
              </div>
            ) : null}
          </div>
          {mark ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mark} alt="" width={80} height={80} style={{ width: 80, height: 80 }} />
          ) : null}
        </div>
      </div>
    ),
    {
      ...PLACE_PREVIEW_SIZE,
      emoji: "twemoji",
      fonts: [
        ...(sans ? [{ name: "Inter", data: sans, weight: 400 as const, style: "normal" as const }] : []),
        ...(font ? [{ name: "Inter", data: font, weight: 700 as const, style: "normal" as const }] : []),
      ],
    },
  );

  return (await jpegResponse(png)) ?? mesitaCard(req);
}
