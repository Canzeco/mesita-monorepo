"use client";

// Manage › Consumers (MESITA-5386). One card: every guest (email, phone,
// plan, places managed), searchable here because the list is whole.

import { useMemo, useState } from "react";
import { UsersIcon } from "@phosphor-icons/react";
import {
  Chip,
  EmptyState,
  Notice,
  SearchField,
  SectionCard,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import type { Consumer } from "./actions";

const date = (iso: string | null) => (iso ? formatShortDate(iso) : "—");
const count = (n: number) => n.toLocaleString("en-US");

function guestLabel(g: { name: string; code: string | null }): string {
  return g.code ? `${g.name} · #${g.code}` : g.name;
}

/** Lower-cased haystack a search matches against. */
const haystack = (c: Consumer) =>
  [c.name, c.code, c.code?.replace("-", ""), c.email, c.phone, c.instagram].filter(Boolean).join(" ").toLowerCase();

export function ConsumersClient({
  initialConsumers,
  loadError,
}: {
  initialConsumers: Consumer[] | null;
  loadError: string | null;
}) {
  const consumers = initialConsumers;
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.replace(/^[@#]/, "").trim().toLowerCase();
    if (!consumers || !needle) return consumers;
    return consumers.filter((c) => haystack(c).includes(needle));
  }, [consumers, q]);

  if (loadError) {
    return <Notice>Couldn&apos;t load consumers: {loadError}. Reload the page to try again.</Notice>;
  }

  return (
    <SectionCard
      icon={<UsersIcon aria-hidden />}
      title="Consumers"
      subtitle={consumers ? `${count(consumers.length)} ${consumers.length === 1 ? "guest" : "guests"}, closed accounts left out.` : undefined}
    >
      <div className="mt-4 flex flex-col gap-4">
        <SearchField
          label="Search"
          value={q}
          onChange={setQ}
          placeholder="Name, member number, email, phone or Instagram"
        />
        {shown === null || shown.length === 0 ? (
          <EmptyState>{q.trim() ? "No consumer matches that search." : "No consumers yet."}</EmptyState>
        ) : (
          <Table className="min-w-[960px]" data-admin-consumers>
            <THead>
              <Tr>
                <Th>Consumer</Th>
                <Th>Email</Th>
                <Th>Phone</Th>
                <Th>Instagram</Th>
                <Th>Plan</Th>
                <Th numeric>Manages</Th>
                <Th>Joined</Th>
              </Tr>
            </THead>
            <TBody>
              {shown.map((c) => (
                <Tr key={c.id}>
                  <Td className="font-semibold">
                    {guestLabel(c)}
                    {c.isTest ? (
                      <>
                        {" "}
                        <Chip tone="neutral">Test</Chip>
                      </>
                    ) : null}
                  </Td>
                  <Td>{c.email ?? "—"}</Td>
                  <Td className="whitespace-nowrap">{c.phone ?? "—"}</Td>
                  <Td>{c.instagram ? `@${c.instagram}` : "—"}</Td>
                  <Td>{c.plan === "premium" ? "Premium" : "Free"}</Td>
                  <Td numeric>{c.managesPlaces > 0 ? count(c.managesPlaces) : "—"}</Td>
                  <Td className="whitespace-nowrap">{date(c.createdAt)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </div>
    </SectionCard>
  );
}
