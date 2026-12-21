import { FunnelIcon } from "@phosphor-icons/react/dist/ssr";
import { Chip, EmptyState, Notice, SectionCard, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatDateTime } from "@/lib/format";
import { businessPlaceHref } from "@/lib/business-url";
import { ADD_STEP_LABELS, type FunnelCounts, type PricingFunnel, shareOf, UPGRADE_STEP_LABELS, waitedFor } from "./funnel-rules";

// ADD AND UPGRADE FUNNELS (MESITA-6474, pricing plan step 12): counted by
// admin-pricing-funnel from the raw funnel_events and stripe_platform_events
// on every load. Of the flows started in the last 30 days, how many reached
// each step of the add and the upgrade; the upgrade flows waiting at the
// claim; the webhook events Stripe delivered that did not land cleanly, with
// what each names. Nothing here writes.

function StepsTable({ title, counts, labels }: { title: string; counts: FunnelCounts; labels: Array<[string, string]> }) {
  return (
    <Table>
      <THead>
        <Tr>
          <Th>{title}</Th>
          <Th numeric>Flows</Th>
          <Th numeric>Of started</Th>
        </Tr>
      </THead>
      <TBody>
        {labels.map(([step, label]) => (
          <Tr key={step}>
            <Td>{label}</Td>
            <Td numeric>{counts.steps[step] ?? 0}</Td>
            <Td numeric>{shareOf(counts.steps[step] ?? 0, counts.flows)}</Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

export function FunnelCard({ funnel, error }: { funnel: PricingFunnel | null; error: string | null }) {
  // The server's clock at the read: since + the window.
  const nowMs = funnel ? new Date(funnel.since).getTime() + funnel.window_days * 86_400_000 : 0;
  const f = funnel?.funnels ?? null;
  const failed = funnel?.failed_events ?? null;
  return (
    <SectionCard
      icon={<FunnelIcon aria-hidden />}
      title="Add and upgrade funnels"
      subtitle="Of the flows started in the last 30 days, how many reached each step; the upgrades waiting at the claim; and the Stripe webhook events that did not land cleanly."
      id="funnels"
    >
      {!funnel ? (
        <Notice className="mt-ds-lg">Couldn&apos;t read the funnels: {error ?? "unknown error"}. Reload the page.</Notice>
      ) : (
        <div className="mt-ds-lg flex flex-col gap-ds-2xl text-ds-subhead">
          {!f ? (
            <Notice>Couldn&apos;t count the funnels this time. Reload the page.</Notice>
          ) : (
            <>
              {f.capped ? <Notice tone="warning">The count hit its ceiling: these numbers are a floor.</Notice> : null}
              <div className="grid gap-ds-lg lg:grid-cols-2">
                <StepsTable title={`Add a place · ${f.add.flows} started`} counts={f.add} labels={ADD_STEP_LABELS} />
                <StepsTable title={`Upgrade · ${f.upgrade.flows} started`} counts={f.upgrade} labels={UPGRADE_STEP_LABELS} />
              </div>
              <div className="flex flex-col gap-ds-sm">
                <h3 className="font-sans font-semibold">Waiting at the claim · {f.stuck_total}</h3>
                {f.stuck.length === 0 ? (
                  <EmptyState>No upgrade is waiting at the claim.</EmptyState>
                ) : (
                  <Table>
                    <THead>
                      <Tr>
                        <Th>Place</Th>
                        <Th>Claim started</Th>
                        <Th numeric>Waiting</Th>
                        <Th>Flow</Th>
                      </Tr>
                    </THead>
                    <TBody>
                      {f.stuck.map((s) => (
                        <Tr key={s.flow_id}>
                          <Td>
                            {s.place_id ? (
                              <a className="underline-offset-2 hover:underline" href={businessPlaceHref(s.place_id, "admin")} target="_blank" rel="noreferrer">
                                {s.place_name ?? s.place_id.slice(0, 8)}
                              </a>
                            ) : (
                              "—"
                            )}
                          </Td>
                          <Td>{formatDateTime(s.claim_started_at)}</Td>
                          <Td numeric>{waitedFor(s.claim_started_at, nowMs)}</Td>
                          <Td className="text-ds-caption-1 text-ds-muted">{s.flow_id.slice(0, 8)}</Td>
                        </Tr>
                      ))}
                    </TBody>
                  </Table>
                )}
              </div>
            </>
          )}
          <div className="flex flex-col gap-ds-sm">
            <h3 className="font-sans font-semibold">Failed webhook events · {failed ? failed.total : "—"}</h3>
            {!failed ? (
              <Notice>Couldn&apos;t read the webhook events this time. Reload the page.</Notice>
            ) : failed.events.length === 0 ? (
              <EmptyState>No webhook event failed in the last 30 days.</EmptyState>
            ) : (
              <>
                <p className="text-ds-caption-1 text-ds-muted">Fix: correct what the code names.</p>
                <Table>
                  <THead>
                    <Tr>
                      <Th>Received</Th>
                      <Th>Code</Th>
                      <Th>Event</Th>
                      <Th>Ids</Th>
                    </Tr>
                  </THead>
                  <TBody>
                    {failed.events.map((e) => (
                      <Tr key={e.id}>
                        <Td>{formatDateTime(e.received_at)}</Td>
                        <Td>
                          <Chip tone="danger">{e.error_code}</Chip>
                        </Td>
                        <Td className="text-ds-caption-1">
                          <span className="block">{e.type}</span>
                          <span className="text-ds-muted">{e.id}</span>
                        </Td>
                        <Td className="text-ds-caption-1 break-all">{e.detail ? JSON.stringify(e.detail) : "—"}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </>
            )}
          </div>
        </div>
      )}
    </SectionCard>
  );
}
