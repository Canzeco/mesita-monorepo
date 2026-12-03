// The Logs page's Recent activity feed (admin-activity-summary-get).
// The counters it also carried left with Activity › Analytics (MESITA-3848).
export type ActivitySummary = {
  windowDays: number;
  recentFeed: Array<{ id: string; at: string; line: string }>;
};
