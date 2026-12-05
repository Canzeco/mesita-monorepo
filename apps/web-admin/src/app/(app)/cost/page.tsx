import { ConfigPageLayout, Notice, SectionCard, Stat, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { money } from "@/lib/format";
import { COST_JOBS, first300Viewers, jobTotal, type CostGroup, type CostJob } from "./prices";

// Extra › Cost (MESITA-4518). Static published rates. No Edge Function.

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

function JobCard({ job }: { job: CostJob }) {
  const total = jobTotal(job);
  return (
    <SectionCard
      title={job.alsoCalled ? `${job.title} · ${job.alsoCalled}` : job.title}
      subtitle={job.when}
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

export default function CostPage() {
  const window = first300Viewers();
  return (
    <ConfigPageLayout
      title="Cost"
      description="US dollars per place, after Google’s free cap. These are the published rates for the next call, not this month’s invoice."
    >
      <div className="flex flex-col gap-8">
        {SECTIONS.map((section) => (
          <section key={section.id} className="flex flex-col gap-4">
            <div>
              <h2 className="text-muted-foreground type-eyebrow">{section.title}</h2>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{section.lede}</p>
            </div>
            {COST_JOBS.filter((job) => job.group === section.id).map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </section>
        ))}
        <Notice tone="info">
          A page load pays nothing. Over the first 300 unique viewers the variable side is about{" "}
          {usd(window.fast)} of Fast Update, {usd(window.deepUpdate)} of Deep Update, and one Enrich at{" "}
          {usd(window.enrich)}. Create stays in Fixed.
        </Notice>
      </div>
    </ConfigPageLayout>
  );
}
