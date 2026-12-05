// The last line of every feedback row (MESITA-5738): who sent it, then when,
// muted. The two parts wrap as units at 375 px, so the time never splits
// across lines; `at` is the ISO time for <time dateTime>.

export function WhoWhen({ who, at, when }: { who: string; at: string; when: string }) {
  return (
    <p className="text-muted-foreground type-meta flex flex-wrap gap-x-1.5">
      <span className="break-words">{who}</span>
      <span aria-hidden>·</span>
      <time dateTime={at} className="whitespace-nowrap tabular-nums">
        {when}
      </time>
    </p>
  );
}
