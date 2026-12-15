"use client";

import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { Chip, SectionCard, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import type { Closure } from "./actions";
import { count, STACK_CLASS, STACK_ROW_CLASS } from "./security-format";

/** Tickets closed against a guest: shown only while there are some, since
 *  no waiter code closes a ticket any more (MESITA-5464). */
export function ClosuresCard({ closures, cap }: { closures: Closure[]; cap: number | null }) {
  return (
    <SectionCard
      icon={<ClockCounterClockwiseIcon aria-hidden />}
      title="Closed tickets"
      subtitle={cap ? `The last ${cap} closed tickets.` : "The latest closed tickets."}
      right={
        <Chip>{count(closures.length, "ticket", "tickets")}</Chip>
      }
    >
      <div className="mt-4">
        <ul className={STACK_CLASS}>
          {closures.map((c) => (
            <li key={c.id} className={STACK_ROW_CLASS}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 font-semibold break-words">
                  {c.guest}
                </span>
                <span className="text-muted-foreground whitespace-nowrap">
                  {formatShortDate(c.created_at)}
                </span>
              </div>
              <span className="text-muted-foreground break-words">
                {c.place ?? "No restaurant"}
              </span>
            </li>
          ))}
        </ul>
        <div className="hidden md:block">
          <Table>
            <THead>
              <Tr>
                <Th>Guest</Th>
                <Th>Restaurant</Th>
                <Th>Closed</Th>
              </Tr>
            </THead>
            <TBody>
              {closures.map((c) => (
                <Tr key={c.id}>
                  <Td className="font-semibold">{c.guest}</Td>
                  <Td>{c.place ?? "—"}</Td>
                  <Td className="whitespace-nowrap">
                    {formatShortDate(c.created_at)}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      </div>
    </SectionCard>
  );
}
