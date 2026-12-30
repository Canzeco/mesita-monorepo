import type { Icon } from "@phosphor-icons/react";

/** A page whose product is not here yet: Card, Capital, Google and Developers
 *  (MESITA-7758, MESITA-8162). It says so in two lines and offers nothing: no
 *  button, no date, no drawing of the product. */
export function ComingSoon({ icon: SoonIcon, title, body }: { icon: Icon; title: string; body: string }) {
  return (
    <div className="bg-ds-paper flex w-full flex-col items-center justify-center gap-ds-lg rounded-ds-xl px-ds-2xl py-ds-3xl text-center">
      <span className="bg-ds-tint-soft text-ds-tint-soft-text flex size-14 items-center justify-center rounded-ds-lg">
        <SoonIcon size={22} weight="bold" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-ds-xs">
        <h2 className="text-ds-title-3 font-semibold">{title}</h2>
        <p className="text-ds-muted text-ds-subhead">{body}</p>
      </div>
    </div>
  );
}
