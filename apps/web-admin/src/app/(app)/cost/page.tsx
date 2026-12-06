import Link from "next/link";
import { ConfigPageLayout, Notice, SectionCard, Stat, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { money } from "@/lib/format";
import { getAtlasSettings } from "../enricher-config/actions";
import { viewsLine } from "../enricher-config/crenup-steps";
import { UPRICH_PARENT } from "../enricher-config/nav";
import {
  DEFAULT_SCHEDULE,
  first300Viewers,
  jobsIn,
  jobTotal,
  type CostGroup,
  type CostJob,
  type ViewSchedule,
} from "./prices";

// Extra › Cost (MESITA-4518). Static published rates; when each variable job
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
      return viewsLine("deep-enrich", s.enrichFirst, s.enrichEvery);
    default:
      return null;
  }
}

/** Updation's schedule from the live config; null when the read fails. */
async function loadSchedule(): Promise<{ schedule: ViewSchedule; error: string | null }> {
  const r = await getAtlasSettings();
  if (!r.ok) return { schedule: DEFAULT_SCHEDULE, error: r.error };
  const d = r.data;
  return {
    schedule: {
      fastEnabled: d.updateEnabled !== false,
      fastFirst: d.updateFirstAfterViews ?? DEFAULT_SCHEDULE.fastFirst,
      fastEvery: d.updateEveryViews ?? DEFAULT_SCHEDULE.fastEvery,
      deepEnabled: d.reviewsUpdateEnabled !== false,
      deepFirst: d.reviewsUpdateFirstAfterViews ?? DEFAULT_SCHEDULE.deepFirst,
      deepEvery: d.reviewsUpdateEveryViews ?? DEFAULT_SCHEDULE.deepEvery,
      enrichFirst: d.enrichRequestThreshold ?? DEFAULT_SCHEDULE.enrichFirst,
      enrichEvery: d.enrichEveryViews ?? DEFAULT_SCHEDULE.enrichEvery,
    },
    error: null,
  };
}

function JobCard({ job, schedule }: { job: CostJob; schedule: ViewSchedule }) {
  const total = jobTotal(job);
  const when = cadence(job, schedule);
  return (
    <SectionCard
      title={job.alsoCalled ? `${job.title} · ${job.alsoCalled}` : job.title}
      subtitle={when ? `${when}. ${job.when}` : job.when}
      right={<Stat label="Per place" value={usd(total)} />}
    >
      {/* Below sm one stacked row per call, so nothing scrolls sideways at
          375 px: the call wraps on its own line, the amount stays on the right. */}
      <ul className="divide-border border-border mt-4 divide-y border-t sm:hidden">
        {job.lines.map((line) => (
          <li key={`${job.id}-${line.what}`} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-foreground text-sm leading-relaxed">{line.what}</p>
              <p className="text-muted-foreground type-meta mt-0.5">
                {line.vendor} · Count {line.count}
              </p>
            </div>
            <span className="text-foreground shrink-0 text-sm tabular-nums">{usd(line.usd)}</span>
          </li>
        ))}
      </ul>
      <Table className="mt-4 hidden sm:table">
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
      {job.note ? <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{job.note}</p> : null}
    </SectionCard>
  );
}

export default async function CostPage() {
  const { schedule, error } = await loadSchedule();
  const first300 = first300Viewers(schedule);
  const times = (n: number) => (n === 1 ? "once" : `${n} runs`);
  return (
    <ConfigPageLayout
      title="Cost"
      description="US dollars per place, after Google’s free cap. These are the published rates for the next call, not this month’s invoice."
    >
      <div className="flex flex-col gap-8">
        {error ? (
          <Notice tone="warning">
            Couldn&apos;t read Updation&apos;s schedule ({error}). The cadences and counts below are the defaults, not
            what <Link className="font-medium underline" href={UPRICH_PARENT.href}>Updation</Link> has saved.
          </Notice>
        ) : null}
        {SECTIONS.map((section) => (
          <section key={section.id} className="flex flex-col gap-4">
            <div>
              <h2 className="text-muted-foreground type-eyebrow">{section.title}</h2>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{section.lede}</p>
            </div>
            {jobsIn(section.id).map((job) => (
              <JobCard key={job.id} job={job} schedule={schedule} />
            ))}
          </section>
        ))}
        <Notice tone="info">
          A page load pays nothing. On{" "}
          <Link className="font-medium underline" href={UPRICH_PARENT.href}>Updation</Link>&apos;s schedule, over the first 300 unique
          viewers the variable side is about {usd(first300.fast)} of Fast Update ({times(first300.runs.fast)}),{" "}
          {usd(first300.deepUpdate)} of Deep Update ({times(first300.runs.deepUpdate)}), and{" "}
          {usd(first300.enrich)} of Enrich ({times(first300.runs.enrich)}). Create stays in Fixed.
        </Notice>
      </div>
    </ConfigPageLayout>
  );
}
