import { ImageResponse } from "next/og";

import { DS_COLOR } from "@/generated/design-system";

// The share card, drawn at build time so it says what the page says. It
// replaced a San Francisco photo when the launch city became Monterrey
// (MESITA-3106).
export const alt = "Mesita: enjoy more and pay less. Find a place, book a table, get extra to spend.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 80,
        color: DS_COLOR["on-dark"],
        background: DS_COLOR["pink-600"],
      }}
    >
      <div style={{ fontSize: 44, fontWeight: 700 }}>Mesita</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1.05 }}>
          Enjoy more
        </div>
        <div
          style={{
            fontSize: 84,
            fontWeight: 700,
            lineHeight: 1.05,
            opacity: 0.85,
          }}
        >
          and pay less.
        </div>
      </div>
      <div style={{ fontSize: 30, opacity: 0.9 }}>
        Find a place · book a table · get extra to spend
      </div>
    </div>,
    size,
  );
}
