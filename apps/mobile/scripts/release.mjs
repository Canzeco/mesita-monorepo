// The release workflow's step. Before store release 1 it holds: it publishes
// nothing and leaves MOBILE_MIN_CONTRACT unset. After it, planRelease decides,
// and it is handed no install count (nothing reads one from Expo yet), so it
// refuses and exits 1: the slow order applies and the minimum is not raised.

import { readFileSync } from "node:fs";

import { planRelease, readContract } from "./release-order.mjs";

const source = readFileSync(new URL("../shared/src/lib/build.ts", import.meta.url), "utf8");
const decision = planRelease({
  storeReleased: process.env.MOBILE_STORE_RELEASE === "1",
  contract: readContract(source),
  updateId: process.env.MOBILE_STORE_RELEASE === "1" ? process.env.RELEASE_UPDATE_ID ?? null : null,
  reachable: null,
  total: null,
});

console.log(decision.reason);
process.exit(decision.action === "hold" ? 0 : 1);
