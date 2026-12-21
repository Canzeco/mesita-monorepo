// One Discovery formula as a code line ("Score = Premier × Google × …"):
// the cards and the FAQs draw every formula the same way, wrapping inside
// their card instead of widening it.

export function Formula({ children }: { children: React.ReactNode }) {
  return (
    <code className="bg-ds-fill text-ds-ink w-fit max-w-full rounded-ds-md px-ds-sm py-ds-xs text-ds-caption-1 break-words whitespace-normal">
      {children}
    </code>
  );
}
