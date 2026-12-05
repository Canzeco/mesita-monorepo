"use client";

import { useState, useTransition } from "react";
import { ShieldCheck, Trash2, UserPlus } from "lucide-react";
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  TextField,
} from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import { grantAdmin, revokeAdmin, type AdminRow } from "./actions";

// Two cards under the page band: adding a person, then the allowlist itself.
// The page chrome lives in page.tsx.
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
      // match admin-list-admins.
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

  const onlyOne = admins.length <= 1;

  return (
    <>
      <SectionCard
        icon={<UserPlus />}
        title="Add an admin"
        subtitle="By email. The account doesn't need to exist yet."
      >
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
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
          <Button
            className="w-full sm:w-auto"
            pending={adding}
            disabled={email.trim().length === 0}
            icon={<UserPlus className="h-3.5 w-3.5" />}
            onClick={add}
          >
            Add
          </Button>
        </div>
        {addError ? (
          <Notice tone="error" className="mt-4">
            {addError}
          </Notice>
        ) : null}
        {added ? (
          <Notice tone="success" className="mt-4">
            <span className="break-all">{added}</span> is an admin now.
          </Notice>
        ) : null}
      </SectionCard>

      <SectionCard
        icon={<ShieldCheck />}
        title="Who has access"
        subtitle="Everyone on this list can operate the whole console."
        right={
          loadError ? null : (
            <Chip>
              <span className="tabular-nums">{admins.length}</span>{" "}
              {admins.length === 1 ? "admin" : "admins"}
            </Chip>
          )
        }
      >
        {loadError ? (
          <Notice tone="error" className="mt-4">
            {`Couldn't load the admins: ${loadError}`}
          </Notice>
        ) : null}
        {removed ? (
          <Notice tone="success" className="mt-4">
            <span className="break-all">{removed}</span> is no longer an admin.
          </Notice>
        ) : null}

        {admins.length === 0 ? (
          <EmptyState className="mt-2">
            {loadError
              ? "The list didn't load. Reload the page."
              : "Nobody is on the list yet."}
          </EmptyState>
        ) : (
          <ul className="border-border divide-border mt-5 divide-y rounded-xl border">
            {admins.map((a) => {
              const isSelf = !!self && a.email === self;
              const locked = isSelf || onlyOne;
              return (
                <li key={a.email} className="flex items-start gap-3 px-4 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-foreground min-w-0 text-sm font-medium break-all">
                        {a.email}
                      </p>
                      {isSelf ? <Chip>You</Chip> : null}
                    </div>
                    {a.note ? (
                      <p className="text-muted-foreground text-sm break-words">
                        {a.note}
                      </p>
                    ) : null}
                    <p className="text-muted-foreground type-meta">
                      Added {formatShortDate(a.created_at)}
                    </p>
                  </div>
                  <Button
                    tone="danger-ghost"
                    size="icon"
                    className="shrink-0"
                    disabled={locked}
                    title={
                      isSelf
                        ? "You can't remove yourself"
                        : onlyOne
                          ? "Can't remove the last admin"
                          : "Remove admin"
                    }
                    aria-label={`Remove admin ${a.email}`}
                    onClick={() => {
                      setRemoved(null);
                      setAsking(a.email);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {admins.length === 1 ? (
          <p className="text-muted-foreground type-meta mt-3">
            The last admin can&apos;t be removed.
          </p>
        ) : self && admins.some((a) => a.email === self) ? (
          <p className="text-muted-foreground type-meta mt-3">
            You can&apos;t remove yourself.
          </p>
        ) : null}
      </SectionCard>

      <ConfirmDialog
        open={asking !== null}
        danger
        title="Remove this admin?"
        body={
          asking ? (
            <p>
              <span className="text-foreground font-medium break-all">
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
