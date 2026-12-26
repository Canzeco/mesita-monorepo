// A test reads the module whole, with jest.requireActual.
const base = "https://mesita.ai";
export const url = (path: string) => base + path;
export const home = url("/");
