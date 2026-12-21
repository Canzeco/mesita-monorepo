import type { Solution } from "@/components/landing/solutions";

// One card of numbered rows, the way Pato reads a product list: no tile grid.
// `start` numbers a second list on from the first (Modules runs two columns).
function SolutionList({
  items,
  start = 1,
}: {
  items: Solution[];
  start?: number;
}) {
  return (
    <ol className="border-border bg-card divide-border shadow-ds-card rounded-ds-xl divide-y overflow-hidden border">
      {items.map(({ name, body }, i) => (
        <li
          key={name}
          className="flex gap-4 px-5 py-5 md:gap-6 md:px-8 md:py-6"
        >
          <span
            className="font-display bg-pink-gradient text-ds-on-dark flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px]/5 font-semibold"
            aria-hidden
          >
            {start + i}
          </span>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="flex flex-wrap items-center gap-2 text-[17px]/[22px] font-semibold tracking-tight">
              {name}
            </h3>
            <p className="text-muted-foreground text-[15px] leading-relaxed">
              {body}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export { SolutionList };
