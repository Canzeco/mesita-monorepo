import { onlyTested, testedAndInside } from "./names";

jest.mock("@/lib/mocked");
jest.mock("@/lib/gone", () => ({}));

const actual = jest.requireActual("./actual");
const typed: typeof import("./typed") = jest.requireMock("./typed");
const built = (name: string) => import(`./${name}`);

export const x = [onlyTested, testedAndInside, actual, typed, built];
