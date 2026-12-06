// Business › Views analytics (MESITA-4675). Never stored: counted from the raw
// view events on every load, by one SQL aggregate (place_views_summary,
// MESITA-6170) instead of every event paged to the Edge Function. Signed-out
// opens are views and anonymous, never guests (MESITA-4678); a guest's
// returning days are UTC dates.

/** One row of place_views_summary(place). */
export type ViewsSummaryRow = {
  views: number;
  anonymous: number;
  viewers: number;
  returning_viewers: number;
  views_7d: number;
  views_30d: number;
  viewers_30d: number;
};

export type ViewsAnalytics = {
  /** Every open, all time. */
  views: number;
  /** Opens by signed-out visitors, all time (MESITA-4678): never customers. */
  anonymous: number;
  /** Distinct guests who opened it, all time. */
  viewers: number;
  /** Guests who opened it on two or more different days. */
  returning: number;
  views7d: number;
  views30d: number;
  viewers30d: number;
};

/** The summary row as Business › Views shows it; zeros when the place has no row. */
export function viewsAnalytics(row: Partial<ViewsSummaryRow> | null | undefined): ViewsAnalytics {
  return {
    views: Number(row?.views ?? 0),
    anonymous: Number(row?.anonymous ?? 0),
    viewers: Number(row?.viewers ?? 0),
    returning: Number(row?.returning_viewers ?? 0),
    views7d: Number(row?.views_7d ?? 0),
    views30d: Number(row?.views_30d ?? 0),
    viewers30d: Number(row?.viewers_30d ?? 0),
  };
}
