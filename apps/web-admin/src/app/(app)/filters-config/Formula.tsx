// One Discovery formula as a code line ("Score = Premier × Google × …"):
// the cards and the FAQs draw every formula the same way, wrapping inside
// their card instead of widening it.

export function Formula({ children }: { children: React.ReactNode }) {
  return (
    <code className="bg-muted text-foreground w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
      {children}
    </code>
  );
}
