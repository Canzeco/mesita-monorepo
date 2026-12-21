import { Wallet, Receipt } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CardGroup, ConfigPageLayout, Notice, SectionCard, Spinner, Stat, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { money } from "@/lib/format";
import { getEnrichSettings, type RunSpend } from "../enricher-config/actions";
import { viewsLine } from "../enricher-config/crenup-steps";
import { UPRICH_PARENT } from "../enricher-config/nav";
import { CallCostCard, CallCostShell } from "./CallCostCard";
import {
  DEFAULT_SCHEDULE,
  first300Viewers,
  jobsIn,
  jobTotal,
  type CostGroup,
  type CostJob,
  type ViewSchedule,
} from "./prices";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Analysis › Cost (MESITA-4518). Static published rates; when each variable job
// runs is Updation's live schedule, read through admin-config-get, so the
// cadences and the 300-viewer counts follow whatever Updation saved.

// Provider rates go below a cent: three decimals, "US$0.004" (MESITA-5829).
const usd = (n: number) => money(n * 100, "USD", { digits: 3 });

const SECTIONS: { id: CostGroup; title: string; lede: string }[] = [
  {
    id: "fixed",
    title: "Fixed",
    lede: "Paid once per place. It does not depend on how many people open it.",
  },
  {
    id: "variable",
    title: "Variable",
    lede: "Paid again as unique viewers add up. The same person opening the place again does not count.",
  },
];

/** The job's cadence in Updation's own words, or null for Create. */
function cadence(job: CostJob, s: ViewSchedule): string | null {
  switch (job.id) {
    case "fast-update":
      return s.fastEnabled ? viewsLine("fast-update", s.fastFirst, s.fastEvery) : "Off";
    case "deep-update":
      return s.deepEnabled ? viewsLine("deep-update", s.deepFirst, s.deepEvery) : "Off";
    case "enrich":
      return viewsLine("rebuild", 0, s.enrichEvery);
    default:
      return null;
  }
}

/** Updation's schedule from the live config; null when the read fails. */
async function loadSchedule(): Promise<{ schedule: ViewSchedule; error: string | null; spend: RunSpend | null }> {
  const r = await getEnrichSettings(true);
  if (!r.ok) return { schedule: DEFAULT_SCHEDULE, error: r.error, spend: null };
  const d = r.data;
  return {
    schedule: {
      fastEnabled: d.updateEnabled !== false,
      fastFirst: d.updateFirstAfterViews ?? DEFAULT_SCHEDULE.fastFirst,
      fastEvery: d.updateEveryViews ?? DEFAULT_SCHEDULE.fastEvery,
      deepEnabled: d.reviewsUpdateEnabled !== false,
      deepFirst: d.reviewsUpdateFirstAfterViews ?? DEFAULT_SCHEDULE.deepFirst,
      deepEvery: d.reviewsUpdateEveryViews ?? DEFAULT_SCHEDULE.deepEvery,
      enrichEvery: d.enrichEveryViews ?? DEFAULT_SCHEDULE.enrichEvery,
    },
    error: null,
    spend: d.runSpend && !("error" in d.runSpend) ? d.runSpend : null,
  };
}

function JobCard({ job, schedule }: { job: CostJob; schedule: ViewSchedule }) {
  const total = jobTotal(job);
  const when = cadence(job, schedule);
  return (
    <SectionCard
      icon={<Receipt />}
      title={job.alsoCalled ? `${job.title} · ${job.alsoCalled}` : job.title}
      subtitle={when ? `${when}. ${job.when}` : job.when}
      right={<Stat label="Per place" value={usd(total)} />}
    >
      {/* Below sm one stacked row per call, so nothing scrolls sideways at
          375 px: the call wraps on its own line, the amount stays on the right. */}
      <ul className="divide-ds-separator border-ds-separator mt-ds-lg divide-y border-t sm:hidden">
        {job.lines.map((line) => (
          <li key={`${job.id}-${line.what}`} className="flex items-start justify-between gap-ds-md py-ds-md">
            <div className="min-w-0">
              <p className="text-ds-ink text-ds-subhead leading-relaxed">{line.what}</p>
              <p className="text-ds-muted text-ds-caption-2 mt-0.5">
                {line.vendor} · Count {line.count}
              </p>
            </div>
            <span className="text-ds-ink shrink-0 text-ds-subhead tabular-nums">{usd(line.usd)}</span>
          </li>
        ))}
      </ul>
      <Table className="mt-ds-lg hidden sm:table">
        <THead>
          <Tr>
            <Th>Vendor</Th>
            <Th>Call</Th>
            <Th numeric>Count</Th>
            <Th numeric>Cost</Th>
          </Tr>
        </THead>
        <TBody>
          {job.lines.map((line) => (
            <Tr key={`${job.id}-${line.what}`}>
              <Td className="whitespace-nowrap">{line.vendor}</Td>
              <Td>{line.what}</Td>
              <Td numeric>{line.count}</Td>
              <Td numeric className="whitespace-nowrap">{usd(line.usd)}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      {job.note ? <p className="text-ds-muted mt-ds-md text-ds-subhead leading-relaxed">{job.note}</p> : null}
    </SectionCard>
  );
}

/** Updation's and Create's trigger keys in the page's words. */
const TRIGGER_NAMES: Record<string, string> = {
  on_create: "Create",
  on_update: "Update",
  on_schedule: "Schedule",
  on_visit: "Clicks",
  manual: "Run now",
};

// What builds really cost (MESITA-7329): Render's recorded estimate per run,
// beside the published rates below. Hidden when the runs could not be read.
function SpendCard({ spend }: { spend: RunSpend }) {
  return (
    <SectionCard
      icon={<Wallet />}
      title="What builds really cost"
      subtitle={`The last ${spend.days} days, as each run recorded it. It leaves out Google and the final OpenAI write, so it reads lower than the rates below.`}
      right={<Stat label="Average per build" value={spend.avgSucceededUsd === null ? "No builds" : usd(spend.avgSucceededUsd)} />}
    >
      {spend.runs === 0 ? (
        <p className="text-ds-muted mt-ds-lg text-ds-subhead">No run recorded a cost in this window.</p>
      ) : (
        <ul className="divide-ds-separator border-ds-separator mt-ds-lg divide-y border-t text-ds-subhead">
          <li className="flex justify-between gap-ds-md py-ds-md">
            <span>
              All runs: {spend.runs}, {spend.succeeded} finished{spend.partial ? " (the newest 10,000)" : ""}
            </span>
            <span className="shrink-0 tabular-nums">{usd(spend.totalUsd)}</span>
          </li>
          {spend.byTrigger.map((t) => (
            <li key={t.trigger} className="text-ds-muted flex justify-between gap-ds-md py-ds-md">
              <span>
                {TRIGGER_NAMES[t.trigger] ?? t.trigger}: {t.runs}
              </span>
              <span className="shrink-0 tabular-nums">{usd(t.totalUsd)}</span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export default async function CostPage() {
  const { schedule, error, spend } = await loadSchedule();
  const first300 = first300Viewers(schedule);
  const times = (n: number) => (n === 1 ? "once" : `${n} runs`);
  return (
    <ConfigPageLayout
      faqs={PAGE_FAQS.cost}
      title="Cost"
      description="What a place costs to build and keep fresh, and what a reservation call costs."
    >
      <div className="flex flex-col gap-ds-2xl">
        {error ? (
          <Notice tone="warning">
            Couldn&apos;t read Updation&apos;s schedule ({error}). The cadences and counts below are the defaults, not
            what <Link className="font-semibold underline" href={UPRICH_PARENT.href}>Updation</Link> has saved.
          </Notice>
        ) : null}
        {spend ? <SpendCard spend={spend} /> : null}
        {SECTIONS.map((section) => (
          <CardGroup key={section.id} id={`cost-${section.id}`} title={section.title} lede={section.lede}>
            {jobsIn(section.id).map((job) => (
              <JobCard key={job.id} job={job} schedule={schedule} />
            ))}
          </CardGroup>
        ))}
        <Notice tone="info">
          A page load pays nothing. On{" "}
          <Link className="font-semibold underline" href={UPRICH_PARENT.href}>Updation</Link>&apos;s schedule, over the first 300 unique
          viewers the variable side is about {usd(first300.fast)} of Fast Update ({times(first300.runs.fast)}),{" "}
          {usd(first300.deepUpdate)} of Deep Update ({times(first300.runs.deepUpdate)}), and{" "}
          {usd(first300.enrich)} of Rebuild on a place with no owner ({times(first300.runs.enrich)}). Create stays in Fixed.
        </Notice>
        <CardGroup id="cost-reservations" title="Reservations" lede="Paid per phone call the voice agent makes or answers.">
          <Suspense
            fallback={
              <CallCostShell>
                <div className="mt-ds-sm">
                  <Spinner label="Reading ElevenLabs" />
                </div>
              </CallCostShell>
            }
          >
            <CallCostCard />
          </Suspense>
        </CardGroup>
      </div>
    </ConfigPageLayout>
  );
}
