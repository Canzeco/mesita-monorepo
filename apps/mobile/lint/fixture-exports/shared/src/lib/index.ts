// Two kinds of re-export, each with one name nobody imports from here.
import { member, stray } from "./space";

export { read, nobody as passed } from "./names";
export { member, stray };
export * from "./star";
