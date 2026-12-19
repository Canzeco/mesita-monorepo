"use client";

// Admin › Etcetera › Checkout copy (MESITA-5653, Pato 2026-12-04, Genesis B6:
// "legal copy lives in configuration so the lawyer's wording goes in without
// a deploy"). The `checkout_copy` section of admin-config-get /
// admin-config-update, for every place at once:
//
//   no_refund      the statement that credits are not refundable
//   invoice        the invoice line
//   staff_refund   what a place's owner reads where a refund of a voucher
//                  purchase would be (MESITA-5649)
//   place_no_refund   the no-refunds line for what a place pays Mesita:
//                     adding a place, Premier (MESITA-5670)
//
// each in English and Spanish. Every rule about a line is the server's: the
// length bound printed is the one it sent (`maxChars`), and a refusal (an
// empty line, an over-long one, a line break, a hidden or text-direction
// character) is shown as the server wrote it, under the box it names. The
// card holds no copy of those rules, so it never stops a save the server
// would take, nor passes one it would refuse.
//
// Save sends only the boxes that changed, with the `updatedAt` this card
// loaded. That stamp is the whole configuration's: a save of the Money card
// or the flags in between answers 409. Nothing was written; the card reads
// the section again, shows what is stored in the boxes the admin did not
// touch, keeps the text the admin typed, and says to check and save again.
// A card that holds no stamp sends nothing: it says to reload (MESITA-5887).

import { useState, useTransition } from "react";
import { ScalesIcon } from "@phosphor-icons/react";
import { Button, Notice, SectionCard, TextAreaField } from "@/components/admin-ui";
import { SaveRow } from "@/components/admin-ui/config";
import { updateCheckoutCopy, type CheckoutCopyLoaded } from "./checkout-copy";
import {
  COPY_LANGS,
  COPY_LINES,
  afterConflict,
  checkoutCopyChanges,
  copyLength,
  noStampRefusal,
  refusedField,
  type CheckoutCopy,
  type CopyField,
  type CopyLang,
  type CopyLine,
} from "./checkout-copy-rules";

const LINE_TITLE: Record<CopyLine, string> = {
  no_refund: "No-refund statement",
  invoice: "Invoice line",
  staff_refund: "Owner's refund line",
  place_no_refund: "No-refund line for places",
};

const LANG_NAME: Record<CopyLang, string> = { en: "English", es: "Spanish" };

export function CheckoutCopyCard({ initial, loadError }: { initial: CheckoutCopyLoaded | null; loadError: string | null }) {
  const [saved, setSaved] = useState<CheckoutCopy | null>(initial?.config ?? null);
  const [draft, setDraft] = useState<CheckoutCopy | null>(initial?.config ?? null);
  const [maxChars, setMaxChars] = useState<number | null>(initial?.maxChars ?? null);
  // The stamp of the lines `saved` holds: the load's, then each save's or re-read's.
  const [stamp, setStamp] = useState<string | null>(initial?.updatedAt ?? null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  // The box the server's last refusal named, with its sentence.
  const [refused, setRefused] = useState<{ field: CopyField; error: string } | null>(null);
  // Boxes whose stored line someone else changed while this admin was typing in them.
  const [moved, setMoved] = useState<CopyField[]>([]);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const dirty = !!draft && !!saved && Object.keys(checkoutCopyChanges(draft, saved)).length > 0;

  const adopt = (r: CheckoutCopyLoaded) => {
    setSaved(r.config);
    setStamp(r.updatedAt);
    if (r.maxChars) setMaxChars(r.maxChars);
  };

  const edit = (line: CopyLine, lang: CopyLang, text: string) => {
    setDraft((d) => (d ? { ...d, [line]: { ...d[line], [lang]: text } } : d));
    setDone(false);
    if (refused?.field === `${line}.${lang}`) setRefused(null);
  };

  const save = () =>
    start(async () => {
      if (!draft || !saved) return;
      setError(null);
      setConflict(false);
      setRefused(null);
      setDone(false);
      // No stamp, no save (MESITA-5887): sent without one it would land
      // unguarded over whatever is stored.
      const noStamp = noStampRefusal(stamp);
      if (noStamp) {
        setConflict(true);
        setError(noStamp);
        return;
      }
      const r = await updateCheckoutCopy(checkoutCopyChanges(draft, saved), stamp);
      if (r.ok) {
        adopt(r);
        setDraft(r.config);
        setMoved([]);
        setDone(true);
        return;
      }
      if (r.code === "config_conflict") {
        setConflict(true);
        setError(r.error);
        if (r.fresh) {
          const next = afterConflict(draft, saved, r.fresh.config);
          adopt(r.fresh);
          setDraft(next.draft);
          setMoved(next.moved);
        }
        return;
      }
      const field = refusedField(r.error);
      if (field) setRefused({ field, error: r.error });
      else setError(r.error);
    });

  return (
    <SectionCard
      icon={<ScalesIcon aria-hidden />}
      title="Checkout copy"
      id="checkout-copy"
    >
      {!draft || !saved ? (
        <Notice className="mt-4">Couldn&apos;t load the checkout copy{loadError ? `: ${loadError}` : ""}. Reload to edit it.</Notice>
      ) : (
        <div className="mt-5 flex flex-col gap-6" data-admin-checkout-copy>
          {COPY_LINES.map((line) => (
            <div key={line} className="flex flex-col gap-3" data-copy-line={line}>
              <p className="text-sm font-semibold">{LINE_TITLE[line]}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {COPY_LANGS.map((lang) => {
                  const field: CopyField = `${line}.${lang}`;
                  const length = copyLength(draft[line][lang]);
                  const problem = refused?.field === field ? refused.error : null;
                  return (
                    <TextAreaField
                      key={lang}
                      label={LANG_NAME[lang]}
                      labelRight={
                        <span
                          className={
                            maxChars && length > maxChars
                              ? "text-destructive type-meta font-medium tabular-nums"
                              : "text-muted-foreground type-meta tabular-nums"
                          }
                          data-copy-length={field}
                        >
                          {maxChars ? `${length} / ${maxChars}` : length}
                        </span>
                      }
                      rows={2}
                      lang={lang}
                      value={draft[line][lang]}
                      disabled={pending}
                      aria-invalid={problem ? true : undefined}
                      onChange={(text) => edit(line, lang, text)}
                      hint={
                        problem ? (
                          <span className="text-destructive font-medium" role="alert" data-copy-refused={field}>
                            {problem}
                          </span>
                        ) : moved.includes(field) ? (
                          <span data-copy-moved={field}>
                            Someone saved this line while you typed. Stored now: “{saved[line][lang]}”. Save writes your text over it.
                          </span>
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
            </div>
          ))}
          <div>
            <SaveRow pending={pending} dirty={dirty} ok={done} onClick={save} />
            {error ? (
              <Notice className="mt-4">
                <span className="flex flex-wrap items-center justify-between gap-3">
                  <span>{error}</span>
                  {conflict ? (
                    <Button size="sm" tone="secondary" onClick={() => window.location.reload()}>
                      Reload
                    </Button>
                  ) : null}
                </span>
              </Notice>
            ) : null}
          </div>
        </div>
      )}
    </SectionCard>
  );
}
