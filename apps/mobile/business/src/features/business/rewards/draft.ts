import { draftStore } from "../drafts";

// The number and the reward as typed, not saved yet (MESITA-7708): one per
// place, kept while the owner moves between menu pages, gone on save or
// Discard. Leaving the place asks first (profile/leave.ts).

/** `dirty`: a save would change something. A space typed at the end of the
 *  line is kept, but it is no change. */
export type RewardsDraft = { visits: number; line: string; dirty: boolean };

export const rewardsDrafts = draftStore<RewardsDraft>();

/** The places whose Rewards draft would be lost by leaving. */
export const dirtyRewards = (): string[] => rewardsDrafts.ids().filter((id) => rewardsDrafts.get(id)?.dirty);
