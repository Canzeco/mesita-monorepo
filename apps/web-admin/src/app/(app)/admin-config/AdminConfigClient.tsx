"use client";

import { useState, useTransition } from "react";
import { ShieldCheckIcon, UserPlusIcon } from "@phosphor-icons/react";
import { Button, ConfirmDialog, Notice, SectionCard, TextField } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { formatShortDate } from "@/lib/format";
import { grantAdmin, revokeAdmin, type AdminRow } from "./actions";

const words = (a: AdminRow) => [a.email, a.note];

// Objects › Admins: the allowlist in the one Objects table, then a card that
// adds a person.
export function AdminConfigClient({
  initialAdmins,
  self,
  loadError,
}: {
  initialAdmins: AdminRow[];
  self: string | null;
  loadError: string | null;
}) {
  const [admins, setAdmins] = useState<AdminRow[]>(initialAdmins);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [adding, startAdd] = useTransition();

  const add = () => {
    const e = email.trim().toLowerCase();
    if (!e || adding) return;
    setAddError(null);
    setAdded(null);
    setRemoved(null);
    startAdd(async () => {
      const r = await grantAdmin(e, note.trim());
      if (!r.ok) {
        setAddError(r.error);
        return;
      }
      // Reconcile from the row the EF actually wrote (authoritative note,
      // created_at, added_by), then keep the list in created_at order to
      // match admin-admins-list.
      const row = r.admin;
      setAdmins((prev) =>
        [...prev.filter((a) => a.email !== row.email), row].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        ),
      );
      setAdded(row.email);
      setEmail("");
      setNote("");
    });
  };

  // Runs inside the confirm dialog: a failure throws, so the dialog keeps
  // the error and offers the retry; success closes it.
  const remove = async () => {
    const target = asking;
    if (!target) return;
    const r = await revokeAdmin(target);
    if (!r.ok) throw new Error(r.error);
    setAdmins((prev) => prev.filter((a) => a.email !== target));
    setAdded(null);
    setRemoved(target);
    setAsking(null);
  };

  // The server refuses both as well: yourself, and the last admin.
  const locked = (a: AdminRow) => a.email === self || admins.length <= 1;

  const columns: readonly ObjectColumn<AdminRow>[] = [
    { label: "Admin", cell: (a) => a.email },
    { label: "Note", wrap: true, cell: (a) => a.note || null },
    { label: "Added", cell: (a) => formatShortDate(a.created_at) },
    {
      label: "Access",
      cell: (a) => (
        <Button
          tone="secondary"
          size="sm"
          disabled={locked(a)}
          title={a.email === self ? "You can't remove yourself" : locked(a) ? "Can't remove the last admin" : undefined}
          aria-label={a.email === self ? "This is you" : `Remove admin ${a.email}`}
          onClick={() => {
            setRemoved(null);
            setAsking(a.email);
          }}
        >
          {a.email === self ? "You" : "Remove"}
        </Button>
      ),
    },
  ];

  return (
    <>
      <ObjectTable
        icon={<ShieldCheckIcon aria-hidden />}
        title="Admins"
        rows={admins}
        rowKey={(a) => a.email}
        columns={columns}
        words={words}
        placeholder="Email or note"
        empty="Nobody is on the list yet."
        loadError={loadError}
      />

      {loadError ? null : (
      <SectionCard icon={<UserPlusIcon aria-hidden />} title="Add an admin" subtitle="By email. The account doesn't need to exist yet.">
        <div className="flex flex-col gap-ds-md sm:flex-row sm:items-end">
          <TextField
            className="min-w-0 sm:flex-1"
            label="Email"
            type="email"
            value={email}
            onChange={setEmail}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="name@example.com"
            autoComplete="off"
            spellCheck={false}
          />
          <TextField
            className="min-w-0 sm:flex-1"
            label="Note (optional)"
            value={note}
            onChange={setNote}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="Who they are, why they need it"
            maxLength={280}
          />
          <Button className="w-full sm:w-auto" pending={adding} disabled={email.trim().length === 0} onClick={add}>
            Add
          </Button>
        </div>
        {addError ? (
          <Notice tone="error" className="mt-ds-lg">
            {addError}
          </Notice>
        ) : null}
        {added ? (
          <Notice tone="success" className="mt-ds-lg">
            <span className="break-all">{added}</span> is an admin now.
          </Notice>
        ) : null}
        {removed ? (
          <Notice tone="success" className="mt-ds-lg">
            <span className="break-all">{removed}</span> is no longer an admin.
          </Notice>
        ) : null}
      </SectionCard>
      )}

      <ConfirmDialog
        open={asking !== null}
        danger
        title="Remove this admin?"
        body={
          asking ? (
            <p>
              <span className="text-ds-ink font-semibold break-all">
                {asking}
              </span>{" "}
              can no longer operate the console. You can add them back here.
            </p>
          ) : null
        }
        confirmLabel="Remove"
        onConfirm={remove}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
