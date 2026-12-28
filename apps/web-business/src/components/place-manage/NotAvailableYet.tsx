import type { Icon } from "@phosphor-icons/react";

/** A page whose product isn't available yet (Card, MESITA-7758; Loyalty while
 *  the Rewards capability is off, MESITA-8091): one panel that says so and
 *  offers nothing. No sign-up, no numbers, no drawing. */
export function NotAvailableYet({ icon: PanelIcon, title, body }: { icon: Icon; title: string; body: string }) {
  return (
    <div className="bg-ds-paper flex w-full flex-col items-center justify-center gap-ds-lg rounded-ds-xl px-ds-2xl py-ds-3xl text-center">
      <span className="bg-ds-tint-soft text-ds-tint-soft-text flex size-14 items-center justify-center rounded-ds-lg">
        <PanelIcon size={22} weight="bold" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-ds-xs">
        <h2 className="text-ds-title-3 font-semibold">{title}</h2>
        <p className="text-ds-muted text-ds-subhead">{body}</p>
      </div>
    </div>
  );
}
