import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

// THE FACE OF A PERSON ON THE WEB (MESITA-6440), ported from the old guest
// web's SexFace.tsx, with the phone's colours (apps/mobile theme.ts
// faceFemale, faceMale, faceOther): the sex's colour with the age in it; with
// no age, a grey disc. Never a photo: the web draws no picture of a person,
// whatever the server sends (docs/consumers).

const SEX_COLOUR = {
  female: "#db2777",
  male: "#2563eb",
  other: "#000000",
} as const;

export function SocialFace({
  sex,
  age,
  className,
}: {
  sex: "female" | "male" | "other" | null | undefined;
  age: number | null | undefined;
  className?: string;
}) {
  const t = useT();
  const label = `${sex === "female" ? t("common.label.woman") : sex === "male" ? t("common.label.man") : t("common.label.guest")}${age != null ? `, ${age}` : ""}`;
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "text-ds-on-dark flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px]/5 font-semibold tabular-nums",
        age == null && "bg-muted",
        className,
      )}
      style={
        age != null
          ? { backgroundColor: SEX_COLOUR[sex ?? "other"] }
          : undefined
      }
      data-sex-face={sex ?? "undisclosed"}
    >
      {age ?? null}
    </span>
  );
}
