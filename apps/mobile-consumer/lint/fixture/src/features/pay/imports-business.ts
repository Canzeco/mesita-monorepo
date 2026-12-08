// expect: import/no-restricted-paths
// A guest feature reaching into the Business side, which comes after it.
export { FN } from "../business/calls-business";
