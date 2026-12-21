import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";
import { Notice, SectionCard, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import type { AddFunnel } from "../payments/pricing-rules";

// PLACES ADDED PER WEEK (MESITA-6390): the add-a-place funnel's last eight
// weeks, counted by admin-pricing-get from the raw funnel_events on every
// load. Four weeks of "Added" before paid adds go live are the baseline the
// 50% alarm compares against. Nothing here writes.

const weekLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function AddsPerWeekCard({ funnel }: { funnel: AddFunnel | null }) {
  return (
    <SectionCard
      icon={<ChartBarIcon aria-hidden />}
      title="Places added per week"
      subtitle="Every add, by week (Monday, UTC), this week first. Four weeks of these before paid adds are the baseline."
      id="adds-per-week"
    >
      {!funnel ? (
        <Notice className="mt-ds-lg">Couldn&apos;t count the adds this time. Reload the page.</Notice>
      ) : (
        <div className="mt-ds-lg flex flex-col gap-ds-md text-ds-subhead">
          {funnel.capped ? <Notice tone="warning">The count hit its ceiling: these numbers are a floor.</Notice> : null}
          <Table>
            <THead>
              <Tr>
                <Th>Week of</Th>
                <Th numeric>Added</Th>
                <Th numeric>Guests</Th>
                <Th numeric>Business</Th>
                <Th numeric>Checkouts</Th>
                <Th numeric>Paid</Th>
                <Th numeric>Abandoned</Th>
              </Tr>
            </THead>
            <TBody>
              {funnel.weeks.map((w) => (
                <Tr key={w.week_start}>
                  <Td className="whitespace-nowrap">{weekLabel(w.week_start)}</Td>
                  <Td numeric>{w.steps.place_added}</Td>
                  <Td numeric>{w.added.consumer}</Td>
                  <Td numeric>{w.added.business}</Td>
                  <Td numeric>{w.steps.checkout_started}</Td>
                  <Td numeric>{w.steps.add_paid}</Td>
                  <Td numeric>{w.steps.add_abandoned}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </SectionCard>
  );
}
