import { ConfigPageLayout } from "@/components/admin-ui";
import { listLimits } from "../security/actions";
import { RESERVATION_LIMITS } from "../security/security-format";
import { getReservationsConfig } from "./actions";
import { ReservationsConfigClient } from "./ReservationsConfigClient";
import { DEFAULT_CONFIG } from "./catalog";
import { reservationsFaqs } from "./faqs";

// Reservations: Calls, Tries and Limits (ReservationsConfigClient.tsx). Call
// cost is on Analysis › Cost (MESITA-7364).
export const dynamic = "force-dynamic";

export default async function ReservationsConfigPage() {
  const [res, limits] = await Promise.all([getReservationsConfig(), listLimits()]);
  const own = limits.ok ? limits.limits.filter((l) => RESERVATION_LIMITS.includes(l.key)) : [];
  return (
    <ConfigPageLayout
      save
      title="Reservations"
      faqs={reservationsFaqs(
        res.ok && res.rules
          ? {
              rules: res.rules,
              afterOpeningMinutes: res.config.retry.afterOpeningMinutes,
            }
          : null,
      )}
      description="Mesita's voice agent books tables by phone."
    >
      <ReservationsConfigClient
        initialConfig={res.ok ? res.config : DEFAULT_CONFIG}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
        limits={own}
        limitsError={limits.ok ? null : limits.error}
      />
    </ConfigPageLayout>
  );
}
