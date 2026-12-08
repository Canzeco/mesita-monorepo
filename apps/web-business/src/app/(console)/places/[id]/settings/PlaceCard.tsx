"use client";

// Settings' Place card (MESITA-3171): whether guests see the place, and your
// role on it with how you proved it. Visibility is a status box: green while
// guests see the place, amber when Mesita hid it. MESITA-6301: General's one
// card pattern (SettingsRows); Mesita staff read "Mesita staff" as their role,
// so the card is never one lonely row.

import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { SettingsCard, SettingsRow } from "@/components/place-manage/SettingsRows";
import { useT } from "@/i18n/useT";

const METHODS = new Set(["phone_match", "phone_code", "review"]);

export function PlaceCard({
  listed,
  staff,
  manager,
}: {
  listed: boolean;
  staff: boolean;
  manager: { role: "owner" | "editor"; method: string } | null;
}) {
  const t = useT();
  return (
    <SettingsCard title="Place">
      <SettingsRow label="Visibility">
        <StatusBox label={listed ? t("general.visible") : t("general.hidden")} color={listed ? "green" : "amber"} dot />
      </SettingsRow>
      {manager ? (
        <SettingsRow label="Your role">
          <span className="font-medium">{manager.role === "editor" ? "Editor" : "Owner"}</span>
          <span className="text-muted-foreground">
            {" · "}
            {t("general.because", { how: t(`general.method_${METHODS.has(manager.method) ? manager.method : "other"}`) })}
          </span>
        </SettingsRow>
      ) : staff ? (
        <SettingsRow label="Your role">
          <span className="font-medium">Mesita staff</span>
        </SettingsRow>
      ) : null}
    </SettingsCard>
  );
}
