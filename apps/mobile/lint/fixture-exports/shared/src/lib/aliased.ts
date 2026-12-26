// Used in its own file only through `export default` or an alias.
const base = 1;
export const main = base;
export const named = base;
export default main;
export { named as renamed };
