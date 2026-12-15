// Monitor's plain linked lists (MESITA-4538, Pato: "SIMPLE LISTS … the lists
// have ids and those ids redirect to other tickets across the Monitor
// subpages"). The words, formats and links every list shares. A plain module:
// the server sends raw values, this says them.
//
// One import for every Monitor screen; the code lives beside it, one module
// per concern: monitor-types.ts (the shapes the server sends),
// monitor-format.ts (money, times, ids), monitor-status.ts (status words and
// amounts), monitor-voucher.ts (the voucher ticket and its notes) and
// monitor-links.ts (links and search params).
export * from "@/lib/monitor-types";
export * from "@/lib/monitor-format";
export * from "@/lib/monitor-status";
export * from "@/lib/monitor-voucher";
export * from "@/lib/monitor-links";
