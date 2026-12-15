"use client";

// Single Place › Find › the pager under the last row.

import { Button } from "@/components/admin-ui";

/** Previous · "51–100 of 240" · Next, under the last row. */
export function Pager({
  page,
  pages,
  first,
  count,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  first: number;
  count: number;
  total: number;
  onPage: (page: number) => void;
}) {
  return (
    // Pinned to the frame's left edge, so on a phone the pager stays in view
    // however far the state columns have scrolled.
    <nav aria-label="Pages" className="sticky left-0 flex w-fit items-center gap-4">
      <Button tone="ghost" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="text-muted-foreground type-label tabular-nums">
        {first + 1}–{first + count} of {total}
      </span>
      <Button tone="ghost" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}
