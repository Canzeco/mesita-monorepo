import { Receipt } from "lucide-react";
import { EmptyState, Notice, SectionCard, Stat } from "@/components/admin-ui";
import { money as moneyText } from "@/lib/format";
import { getCallCost } from "../reservations-config/actions";

// Analysis › Cost › Call cost (on Settings › Reservations until MESITA-7364; MESITA-4043, Pato: "a section
// calculating how much a one minute call of eleven labs reservation costs on
// average"). A server component under its own Suspense: ElevenLabs is read
// on page load, and a slow read never holds up the Testing card.
// Money reads in pesos first (MESITA-4235, Pato: "use pesos not only eleven
// labs credits"), dollars as the hint; credits are the last stat.

// Both through the console's one format (MESITA-5829); dollars under one keep
// three decimals, a fraction of a cent being the point of a per-minute price.
const usd = (n: number) => moneyText(n * 100, "USD", { digits: n < 1 ? 3 : undefined });

const mxn = (n: number) => moneyText(n * 100, "MXN");

/** Pesos when the rate is known, else dollars; "—" without a price. */
function money(usdAmount: number | null, rate: number | null): string {
  if (usdAmount == null) return "—";
  return rate != null ? mxn(usdAmount * rate) : usd(usdAmount);
}

function callLength(seconds: number): string {
  // Round first, then split, so 119.6 s reads "2m 0s", never "1m 60s".
  const t = Math.round(seconds);
  const m = Math.floor(t / 60);
  const s = t % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function CallCostShell({ children }: { children: React.ReactNode }) {
  return (
    <SectionCard
      icon={<Receipt />}
      title="Call cost"
      subtitle="What the agent's phone calls cost on ElevenLabs, the voice service, over the last 30 days."
    >
      {children}
    </SectionCard>
  );
}

export async function CallCostCard() {
  const res = await getCallCost(30);
  if (!res.ok) {
    return (
      <CallCostShell>
        <Notice className="mt-ds-xl">{res.error}</Notice>
      </CallCostShell>
    );
  }
  const c = res.cost;
  if (c.calls === 0) {
    return (
      <CallCostShell>
        <EmptyState className="mt-ds-sm">No reservation calls in the last 30 days yet.</EmptyState>
      </CallCostShell>
    );
  }
  const rate = c.mxnPerUsd ?? null;
  const priceHint =
    c.priceSource === "invoice"
      ? c.plan
        ? `${c.plan} plan`
        : "Invoice price"
      : c.priceSource === "list"
        ? `At the ${c.plan} list price`
        : c.plan
          ? "Unknown: no price for this ElevenLabs plan"
          : "ElevenLabs plan unknown";
  const perCallUsd =
    c.usdPerMinute != null && c.avgCallSeconds != null ? (c.usdPerMinute * c.avgCallSeconds) / 60 : null;
  const usdHint = (n: number | null) => (rate != null && n != null ? `${usd(n)} · ` : "");
  // What the period cost in all (MESITA-6303): the calls' credits at the
  // plan's price. A capped read lists the newest calls only, so it is a floor.
  const spentUsd = c.usdPerCredit != null ? c.credits * c.usdPerCredit : null;
  const creditsLeft = typeof c.creditsLeft === "number" ? c.creditsLeft : null;
  return (
    <CallCostShell>
      <div className="mt-ds-xl grid grid-cols-2 gap-ds-lg sm:grid-cols-3">
        <Stat label="Per minute" value={money(c.usdPerMinute, rate)} hint={`${usdHint(c.usdPerMinute)}${priceHint}`} />
        <Stat
          label="Per call"
          value={money(perCallUsd, rate)}
          hint={c.avgCallSeconds != null ? `${usdHint(perCallUsd)}${callLength(c.avgCallSeconds)} on average` : undefined}
        />
        <Stat
          label="Calls"
          value={c.calls.toLocaleString("en-US")}
          hint={`${Math.round(c.minutes).toLocaleString("en-US")} min in all${c.truncated ? " · newest only" : ""}`}
        />
        <Stat
          label={`Last ${c.days} days`}
          value={spentUsd != null ? `${c.truncated ? "≥ " : ""}${money(spentUsd, rate)}` : "—"}
          hint={c.truncated ? "At least: newest calls only" : rate != null && spentUsd != null ? usd(spentUsd) : undefined}
        />
        <Stat
          label="Credits left"
          value={creditsLeft != null ? creditsLeft.toLocaleString("en-US") : "—"}
          hint="On ElevenLabs. At zero the agent stops calling, unless auto top-up is on there"
        />
        <Stat
          label="Credits per minute"
          value={c.creditsPerMinute != null ? Math.round(c.creditsPerMinute).toLocaleString("en-US") : "—"}
          hint="Credits one minute of calling uses"
        />
      </div>
      <p className="text-ds-muted text-ds-caption-2 mt-ds-lg">
        This is the ElevenLabs bill only (the voice, the listening and the AI). The phone line is billed separately, by Twilio.{" "}
        {rate != null
          ? `Pesos at ${moneyText(100, "USD")} = ${moneyText(rate * 100, "MXN", { digits: 2 })} (today's ECB rate).`
          : "The peso rate could not be read, so amounts are in dollars."}
      </p>
    </CallCostShell>
  );
}
