"use client";

// Credit lines › All places (split from CreditLinesClient.tsx, MESITA-7024):
// every place with a Stripe account and its limit, Mesita's two switches per
// place (PlaceActions.tsx), Close place, its Commerce account's end
// (CommerceAccountCell.tsx), its collection (CollectionPanel.tsx) and the
// Statement.

import { Fragment, useState } from "react";
import { StorefrontIcon } from "@phosphor-icons/react";
import { Button, Chip, EmptyState, SectionCard, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { money } from "@/lib/format";
import type { AdminCreditPlace, CreditLinesData } from "./actions";
import { meta } from "./CreditLineDetails";
import { CollectionPanel } from "./CollectionPanel";
import { CommerceAccountCell } from "./CommerceAccountCell";
import { ClosePlace, PlaceActions, PlaceStatement } from "./PlaceActions";

export function AllPlacesTab({
  data,
  statementOf,
  setStatementOf,
  changed,
}: {
  data: CreditLinesData;
  statementOf: string | null;
  setStatementOf: (placeId: string | null) => void;
  changed: (message: string) => Promise<void>;
}) {
  const [collectionOf, setCollectionOf] = useState<string | null>(null);
  const places = [...(data?.places ?? [])].sort((a, b) => b.outstanding_cents - a.outstanding_cents);
  const usedChip = (p: AdminCreditPlace) => {
    const used = p.limit_cents ? Math.round((p.outstanding_cents / p.limit_cents) * 100) : null;
    return used === null
      ? (p.outstanding_cents > 0 ? <Chip tone="danger">Over</Chip> : "—")
      : used >= 80 ? <Chip tone={used > 100 ? "danger" : "warning"}>{`${used}%`}</Chip> : `${used}%`;
  };
  const allows = (p: AdminCreditPlace) =>
    p.offers ? (
      <PlaceActions placeId={p.place_id} placeName={p.place_name || p.place_id} offers={p.offers} closed={!!p.closed} onChanged={changed} />
    ) : (
      <span className="text-muted-foreground text-sm">Not read</span>
    );
  // The server's own switch: while it is off, nothing of this is offered.
  const endedAccount = (p: AdminCreditPlace) =>
    data.can_terminate && p.commerce_account && p.commerce_account.status !== "open" ? p.commerce_account.id ?? null : null;
  const collection = (p: AdminCreditPlace) => {
    const id = collectionOf === p.place_id ? endedAccount(p) : null;
    return id ? (
      <CollectionPanel key={`${id}:${p.commerce_account?.status}`} placeId={p.place_id} placeName={p.place_name || p.place_id} accountId={id} onChanged={changed} />
    ) : null;
  };
  const closure = (p: AdminCreditPlace) => (
    <div className="flex flex-wrap items-start gap-2 md:flex-col">
      {p.closed === undefined ? null : (
        <ClosePlace
          placeId={p.place_id}
          placeName={p.place_name || p.place_id}
          outstandingCents={p.outstanding_cents}
          currency={p.currency}
          closed={p.closed}
          onChanged={changed}
        />
      )}
      <CommerceAccountCell place={p} canTerminate={data.can_terminate} onChanged={changed} />
      {endedAccount(p) ? (
        <Button tone="ghost" size="sm" className="md:-ml-3" onClick={() => setCollectionOf(collectionOf === p.place_id ? null : p.place_id)}>
          {collectionOf === p.place_id ? "Hide collection" : "Collection"}
        </Button>
      ) : null}
      <Button tone="ghost" size="sm" className="md:-ml-3" onClick={() => setStatementOf(statementOf === p.place_id ? null : p.place_id)}>
        {statementOf === p.place_id ? "Hide statement" : "Statement"}
      </Button>
    </div>
  );
  const statement = (p: AdminCreditPlace) => (
    <PlaceStatement key={`${p.place_id}:${p.closed?.at ?? "open"}:${p.outstanding_cents}`} placeId={p.place_id} />
  );

  return (
    <SectionCard icon={<StorefrontIcon aria-hidden />} title="All places" subtitle="Every place with a Stripe account in this mode: its limit (the sum of its live lines), the credit its guests hold (what it owes Mesita if it closes), Mesita's switches over its vouchers and Pay Bill (off stops new sales whatever the owner set; credit already sold stays honoured), Close place and its statement.">
      <div className="mt-4">
        {places.length === 0 ? (
          <EmptyState>No place has a Stripe account in this mode.</EmptyState>
        ) : (
          <>
            <ul className="divide-border flex flex-col divide-y md:hidden">
              {places.map((p) => (
                <li key={p.place_id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 font-semibold break-words">{p.place_name || p.place_id}</div>
                    <span className="text-sm tabular-nums">{usedChip(p)}</span>
                  </div>
                  {meta([
                    ["Limit", money(p.limit_cents, p.currency)],
                    ["Outstanding", money(p.outstanding_cents, p.currency)],
                  ])}
                  <div>
                    <div className="type-label text-muted-foreground mb-1">Mesita allows</div>
                    {allows(p)}
                  </div>
                  {closure(p)}
                  {collectionOf === p.place_id && endedAccount(p) ? <div className="bg-muted/40 rounded-xl p-4">{collection(p)}</div> : null}
                  {statementOf === p.place_id ? <div className="bg-muted/40 rounded-xl p-4">{statement(p)}</div> : null}
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table className="min-w-[900px]">
                <THead>
                  <Tr>
                    <Th>Place</Th>
                    <Th>Currency</Th>
                    <Th numeric>Limit</Th>
                    <Th numeric>Outstanding</Th>
                    <Th numeric>Used</Th>
                    <Th>Mesita allows</Th>
                    <Th>Closure</Th>
                  </Tr>
                </THead>
                <TBody>
                  {places.map((p) => (
                    <Fragment key={p.place_id}>
                      <Tr>
                        <Td className="align-top font-semibold break-words">{p.place_name || p.place_id}</Td>
                        <Td className="align-top">{p.currency}</Td>
                        <Td numeric className="align-top">{money(p.limit_cents, p.currency)}</Td>
                        <Td numeric className="align-top">{money(p.outstanding_cents, p.currency)}</Td>
                        <Td numeric className="align-top">{usedChip(p)}</Td>
                        <Td className="align-top">{allows(p)}</Td>
                        <Td className="align-top">{closure(p)}</Td>
                      </Tr>
                      {collectionOf === p.place_id && endedAccount(p) ? (
                        <Tr>
                          <Td colSpan={7} className="bg-muted/40">
                            <div className="max-w-[720px]">{collection(p)}</div>
                          </Td>
                        </Tr>
                      ) : null}
                      {statementOf === p.place_id ? (
                        <Tr>
                          <Td colSpan={7} className="bg-muted/40">
                            <div className="max-w-[560px]">{statement(p)}</div>
                          </Td>
                        </Tr>
                      ) : null}
                    </Fragment>
                  ))}
                </TBody>
              </Table>
            </div>
          </>
        )}
      </div>
    </SectionCard>
  );
}
