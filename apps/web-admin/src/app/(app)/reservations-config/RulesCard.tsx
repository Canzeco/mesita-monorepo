import { ListChecks } from "lucide-react";
import { SectionCard } from "@/components/admin-ui";
import type { ReservationRules } from "./actions";

// Reservations › Rules (MESITA-7327): what the code enforces and no setting
// changes, printed from the server's own constants, so an operator can read
// why a booking was refused. Read-only.

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export function RulesCard({
  rules,
  placeCallsPerPlacePerDay,
  monthly,
}: {
  rules: ReservationRules;
  placeCallsPerPlacePerDay: number;
  /** The monthly limit as Limits holds it; null when it could not be read. */
  monthly: { max: number; enabled: boolean } | null;
}) {
  const rows: [string, string][] = [
    ["Largest party", `${rules.max_party_size} people`],
    ["How far ahead", rules.horizon_months === 1 ? "One month" : `${rules.horizon_months} months`],
    ["No tables between", `00:00 and ${clock(rules.no_reservations_before_minute)}, the place's clock`],
    ["Last table", `${rules.last_table_minutes} minutes before closing`],
    ["Calls to one place in a day", `${placeCallsPerPlacePerDay}, bookings and notices together`],
    [
      "Reservations a guest makes in a month",
      monthly ? (monthly.enabled ? `${monthly.max}, a change counts as one` : "No limit (switched off)") : "Not read",
    ],
  ];
  return (
    <SectionCard readOnly icon={<ListChecks />} title="Rules" subtitle="Fixed in the code. The monthly limit is set on Limits.">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 sm:text-right">{value}</dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  );
}
