"use client";

// Objects › Consumers (MESITA-5386): every guest, in the one Objects table.
// An open account that is not the test guest ends in Delete account (MESITA-7377).

import { UsersIcon } from "@phosphor-icons/react";
import { Chip } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { formatShortDate } from "@/lib/format";
import type { Consumer } from "./actions";
import { DeleteConsumerButton } from "./DeleteConsumerButton";

const SIGN_IN: Record<string, string> = { apple: "Apple", google: "Google", phone: "Phone", email: "Email" };

const COLUMNS: readonly ObjectColumn<Consumer>[] = [
  { label: "Consumer", cell: (c) => c.name },
  { label: "Number", cell: (c) => (c.code ? `#${c.code}` : null) },
  { label: "Email", cell: (c) => c.email },
  { label: "Phone", cell: (c) => c.phone },
  { label: "Instagram", cell: (c) => (c.instagram ? `@${c.instagram}` : null) },
  // A dash for an account Auth no longer holds.
  { label: "Signs in with", cell: (c) => (c.signIn ?? []).map((m) => SIGN_IN[m] ?? m).join(" · ") || null },
  { label: "Joined", cell: (c) => formatShortDate(c.createdAt) },
  {
    label: "State",
    cell: (c) =>
      c.closedAt ? <Chip tone="warning">{`Closed ${formatShortDate(c.closedAt)}`}</Chip> : c.isTest ? <Chip>Test</Chip> : <Chip tone="success">Open</Chip>,
  },
];

/** Delete account: open accounts only; the test guest keeps its account. */
const action = (c: Consumer) => (c.closedAt || c.isTest ? null : <DeleteConsumerButton consumer={c} />);

const words = (c: Consumer) => [c.name, c.code, c.code?.replace("-", ""), c.email, c.phone, c.instagram, c.closedAt ? "closed" : null];

export function ConsumersClient({ consumers, loadError }: { consumers: Consumer[]; loadError: string | null }) {
  return (
    <ObjectTable
      icon={<UsersIcon aria-hidden />}
      title="Consumers"
      rows={consumers}
      rowKey={(c) => c.id}
      columns={COLUMNS}
      action={action}
      words={words}
      placeholder="Name, number, email, phone or Instagram"
      empty="No consumers yet."
      loadError={loadError}
    />
  );
}
