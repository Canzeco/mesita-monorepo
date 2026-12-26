// A test reads the module whole, with jest.requireActual.
const base = "https://mesita.ai";
export const url = (path: string) => base + path;
export const home = url("/");
// Named by no test: reading the module whole does not test it.
export const idle = 2;
