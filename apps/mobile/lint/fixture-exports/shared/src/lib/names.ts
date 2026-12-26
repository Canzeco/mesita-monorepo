// One export per way an export is, or is not, used.
export const read = 1;
export const nobody = 2;
export const inside = 3;
export const KINDS = ["a", "b"] as const;
export const onlyTested = 4;
export const testedAndInside = inside + 5;
export const kept = { nobody: testedAndInside };
export type Kind = (typeof KINDS)[number];
export const { pulled, apart } = { pulled: 6, apart: 7 };
