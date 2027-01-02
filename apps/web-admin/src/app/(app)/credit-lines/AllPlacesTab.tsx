"use client";

// Approvals › All places (split from CreditLinesClient.tsx, MESITA-7024):
// every place with a Stripe account and its limit, in one table. Manage opens
// what Mesita may do to a place under its row (MESITA-7449): its two switches (PlaceActions.tsx), Close place, its Partner account's end
// (CommerceAccountCell.tsx), its collection (CollectionPanel.tsx) and the
// Statement. While the Mesita Capital door is on, its advances too
// (AdvancesPanel.tsx, MESITA-7725).

import { Fragment, useState } from "react";
import { StorefrontIcon } from "@phosphor-icons/react";
import { Button, Chip, EmptyState, SectionCard, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { money } from "@/lib/format";
import type { AdminCreditPlace, CreditLinesData } from "./actions";
import { AdvancesPanel } from "./AdvancesPanel";
import { CollectionPanel } from "./CollectionPanel";
import { CommerceAccountCell } from "./CommerceAccountCell";
import { ClosePlace } from "./ClosePlace";
import { PlaceActions } from "./PlaceActions";
import { PlaceStatement } from "./PlaceStatement";

export function AllPlacesTab({
  data,
  changed,
}: {
  data: CreditLinesData;
  changed: (message: string) => Promise<void>;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [statementOf, setStatementOf] = useState<string | null>(null);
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
      <span className="text-ds-muted text-ds-subhead">Not read</span>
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
    <div className="flex flex-wrap items-start gap-ds-sm">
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
        <Button tone="ghost" size="sm" onClick={() => setCollectionOf(collectionOf === p.place_id ? null : p.place_id)}>
          {collectionOf === p.place_id ? "Hide collection" : "Collection"}
        </Button>
      ) : null}
      <Button tone="ghost" size="sm" onClick={() => setStatementOf(statementOf === p.place_id ? null : p.place_id)}>
        {statementOf === p.place_id ? "Hide statement" : "Statement"}
      </Button>
    </div>
  );
  const statement = (p: AdminCreditPlace) => (
    <PlaceStatement key={`${p.place_id}:${p.closed?.at ?? "open"}:${p.outstanding_cents}`} placeId={p.place_id} />
  );

  const manage = (p: AdminCreditPlace) => (
    <div className="flex max-w-[720px] flex-col gap-ds-lg whitespace-normal">
      <div>
        <div className="text-ds-caption-2 text-ds-muted mb-ds-xs">Mesita allows</div>
        {allows(p)}
      </div>
      {closure(p)}
      {data.special ? (
        <div>
          <div className="text-ds-caption-2 text-ds-muted mb-ds-xs">Advances</div>
          <AdvancesPanel placeId={p.place_id} placeName={p.place_name || p.place_id} currency={p.currency} onChanged={changed} />
        </div>
      ) : null}
      {collection(p)}
      {statementOf === p.place_id ? statement(p) : null}
    </div>
  );

  return (
    <SectionCard icon={<StorefrontIcon aria-hidden />} title="All places">
      {places.length === 0 ? (
        <EmptyState>No place has a Stripe account in this mode.</EmptyState>
      ) : (
        <Table>
          <THead>
            <Tr>
              <Th sticky>Place</Th>
              <Th>State</Th>
              <Th numeric>Limit</Th>
              <Th numeric>Guests hold</Th>
              <Th numeric>Used</Th>
              <Th numeric>
                <span className="sr-only">Action</span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {places.map((p) => {
              const open = openId === p.place_id;
              return (
                <Fragment key={p.place_id}>
                  <Tr>
                    <Td sticky className="min-w-36 font-semibold [overflow-wrap:anywhere]">{p.place_name || p.place_id}</Td>
                    <Td className="whitespace-nowrap">{p.closed ? <Chip>Closed</Chip> : <Chip tone="success">Open</Chip>}</Td>
                    <Td numeric className="whitespace-nowrap">{money(p.limit_cents, p.currency)}</Td>
                    <Td numeric className="whitespace-nowrap">{money(p.outstanding_cents, p.currency)}</Td>
                    <Td numeric>{usedChip(p)}</Td>
                    <Td numeric>
                      <Button tone="secondary" size="sm" aria-expanded={open} onClick={() => setOpenId(open ? null : p.place_id)}>
                        {open ? "Close" : "Manage"}
                      </Button>
                    </Td>
                  </Tr>
                  {open ? (
                    <Tr>
                      <Td colSpan={6} className="bg-ds-fill">{manage(p)}</Td>
                    </Tr>
                  ) : null}
                </Fragment>
              );
            })}
          </TBody>
        </Table>
      )}
    </SectionCard>
  );
}
