import { Fragment } from "react";

import { Text } from "@/components/text";
import type { businessColors } from "@/theme";

type Tone = keyof typeof businessColors;

/** "<b>…</b>" in a catalog sentence, drawn bold in its own ink. */
export function Bold({ text, tone = "ink", base = "ink", role = "body" }: { text: string; tone?: Tone; base?: Tone; role?: "body" | "small" }) {
  return (
    <Text role={role} tone={base}>
      {text.split(/<b>|<\/b>/).map((p, i) => (
        <Fragment key={i}>
          {i % 2 === 1 ? (
            <Text role={role} tone={tone} style={{ fontWeight: "700" }}>
              {p}
            </Text>
          ) : (
            p
          )}
        </Fragment>
      ))}
    </Text>
  );
}
