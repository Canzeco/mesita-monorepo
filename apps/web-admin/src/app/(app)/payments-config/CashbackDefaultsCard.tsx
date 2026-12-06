"use client";

// Admin › Offers › The package (MESITA-5134, Pato 2026-11-28: "only one
// package fits all"). ONE PACKAGE FOR EVERY PLACE: the five numbers every
// place with Offers on runs, Cashback and the voucher bonuses, saved
// for all places at once through admin-cashback-defaults-save (the
// `cashback_defaults` row; the place rows are no longer read). The rules are
// the server's (range CHECKs equal to the credits agreement's ceilings, and
// the ladder); RULES below only names them inline before a save, and the
// server's `invalid_package` sentence is shown as is. A save asks first with
// old → new for each number and the "I will update the landing" tick: the
// landing prints these numbers (apps/web-landing/src/lib/offer-numbers.ts).
// Vouchers already bought keep their bonus.
// A STALE TAB CANNOT UNDO A NEWER SAVE (MESITA-6016): the save sends only the
// numbers changed here, with the `package_stamp` this page read; when another
// admin saved the bonuses since, the server answers 409 and nothing is written.
// CASHBACK OFF IN THE MVP (MESITA-5145): the Cashback row reads "Off in the
// MVP" and is not editable; its stored rate rides along unchanged on a save
// (the row's 1–10% CHECK still holds), so bringing it back is one migration.
// The ladder still holds Small's bonus above that stored rate; packageRuleErrors
// names it on the Small row, the one that has an input (MESITA-6007).
// NO WELCOME IN THE MVP (MESITA-6212): no Welcome row; its stored bonus is
// never sent, so a save leaves it as it is.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { Button, Chip, ConfirmDialog, Notice, NumberCell, SectionCard, Switch, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { saveCashbackDefaults } from "./actions";
import { PACKAGE_FIELDS, packageRuleErrors, type CashbackDefaults, type PackageField } from "./package-rules";

const pct = (bps: number) => `${bps / 100}%`;

// In Business's words: the same rows its read-only table shows.
const LINES: { key: PackageField; name: string; who: string; plus: boolean }[] = [
  { key: "returning_bps", name: "Cashback", who: "Every bill, on the part paid outside credits", plus: false },
  { key: "small_bonus_bps", name: "Small", who: "", plus: true },
  { key: "medium_bonus_bps", name: "Medium", who: "", plus: true },
  { key: "big_bonus_bps", name: "Big", who: "", plus: true },
];

/** Each voucher's price in every selling currency ("MX$100 · US$5"),
 *  from the server's catalog: the prices are configuration (MESITA-5586), so
 *  none is written in this file. */
export type PackagePriceLabels = Partial<Record<PackageField, string>>;

export function CashbackDefaultsCard({
  initial,
  stamp: initialStamp,
  priceLabels = {},
}: {
  initial: CashbackDefaults | null;
  /** The stored bonuses' stamp (MESITA-6016), the next save's. */
  stamp: string | null;
  priceLabels?: PackagePriceLabels;
}) {
  const [saved, setSaved] = useState<CashbackDefaults | null>(initial);
  const [stamp, setStamp] = useState<string | null>(initialStamp);
  const [draft, setDraft] = useState<CashbackDefaults | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [asking, setAsking] = useState(false);
  const [landingTicked, setLandingTicked] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const dirty = !!draft && !!saved && PACKAGE_FIELDS.some((k) => draft[k] !== saved[k]);
  const ruleErrors = draft ? packageRuleErrors(draft) : {};
  const broken = Object.keys(ruleErrors).length > 0;

  const save = () =>
    start(async () => {
      if (!draft || !saved) return;
      if (!landingTicked) return setError("Tick “I will update the landing” first.");
      setError(null);
      setDone(false);
      const r = await saveCashbackDefaults(draft, saved, stamp);
      if (!r.ok) return setError(r.error);
      setSaved(r.cashback_defaults);
      setStamp(r.package_stamp);
      setDraft(r.cashback_defaults);
      setAsking(false);
      setLandingTicked(false);
      setDone(true);
      // Other cards on the page print these bonuses: re-read the page so they show the new ones.
      router.refresh();
    });

  return (
    <SectionCard
      icon={<ArrowsClockwiseIcon aria-hidden />}
      title="The package"
      subtitle="The same rates at every place on Mesita; each place switches each voucher on or off. Guests can spend what they paid right away; the bonus lands 3 hours later. Cashback is off in the MVP."
    >
      {!draft || !saved ? (
        <Notice className="mt-4">Couldn&apos;t load the package. Reload to edit it.</Notice>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {/* Two columns, so the card fits a 375 px phone with no sideways
              scroll: who it is for and its prices sit under the offer's name. */}
          <Table data-admin-cashback-lines>
            <THead>
              <Tr>
                <Th>Offer</Th>
                <Th numeric>Percent</Th>
              </Tr>
            </THead>
            <TBody>
              {LINES.map((l) => (
                <Tr key={l.key} data-cashback-line={l.key}>
                  <Td>
                    <span className="font-semibold">{l.name}</span>
                    {l.who || priceLabels[l.key] ? (
                      <span className="text-muted-foreground block text-sm">{[l.who, priceLabels[l.key]].filter(Boolean).join(" · ")}</span>
                    ) : null}
                    {ruleErrors[l.key] ? (
                      <span className="text-destructive mt-1 block text-sm font-medium" role="alert" data-package-rule={l.key}>
                        {ruleErrors[l.key]}
                      </span>
                    ) : null}
                  </Td>
                  <Td numeric>
                    {l.key === "returning_bps" ? (
                      <Chip data-cashback-off>
                        Off in the MVP
                      </Chip>
                    ) : (
                      <NumberCell
                        ariaLabel={`${l.name} percent`}
                        className="ml-auto"
                        value={draft[l.key] / 100}
                        min={0}
                        max={50}
                        disabled={pending}
                        onChange={(v) => setDraft({ ...draft, [l.key]: Math.round(v * 100) })}
                      />
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <div className="flex items-center justify-end gap-3">
            {done && !dirty ? <span className="text-muted-foreground text-sm">Saved. Every place runs it now.</span> : null}
            <Button
              size="sm"
              pending={pending}
              disabled={!dirty || broken}
              onClick={() => {
                setError(null);
                setLandingTicked(false);
                setAsking(true);
              }}
            >
              Save
            </Button>
          </div>
          {error && !asking ? <Notice>{error}</Notice> : null}
          <ConfirmDialog
            open={asking}
            title="Save the package?"
            confirmLabel="Save for every place"
            busy={pending}
            error={error}
            onCancel={() => {
              setAsking(false);
              setError(null);
            }}
            onConfirm={save}
            body={
              <div className="flex flex-col gap-3">
                <p>Applies to every place now. Vouchers already bought keep their bonus. Update the landing numbers too.</p>
                <ul className="flex flex-col gap-1" data-package-diff>
                  {LINES.filter((l) => draft[l.key] !== saved[l.key]).map((l) => (
                    <li key={l.key} className="tabular-nums">
                      <span className="text-foreground font-semibold">{l.name}</span>: {l.plus ? "+" : ""}
                      {pct(saved[l.key])} → {l.plus ? "+" : ""}
                      {pct(draft[l.key])}
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-3">
                  <Switch checked={landingTicked} onCheckedChange={setLandingTicked} pending={pending} label="I will update the landing" />
                  <span className="text-foreground">I will update the landing</span>
                </div>
              </div>
            }
          />
        </div>
      )}
    </SectionCard>
  );
}
