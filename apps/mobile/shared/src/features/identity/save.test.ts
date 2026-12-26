import { setMyProfile, setSession, rereadMyProfile, type Profile } from "@/features/auth";
import { callEdge, EdgeError } from "@/lib/edge";

import { birthYears, checkDraft, checkSignUp, signUpDraftOf, type Details } from "./model";
import { createAccount, InstagramNotSaved, saveDetails } from "./queries";

jest.mock("@/lib/edge", () => ({ ...jest.requireActual("@/lib/edge"), callEdge: jest.fn() }));
jest.mock("@/features/auth", () => ({
  ...jest.requireActual("@/features/auth"),
  setMyProfile: jest.fn(),
  rereadMyProfile: jest.fn(),
  setSession: jest.fn(),
}));
const call = callEdge as jest.Mock;
const reread = rereadMyProfile as jest.Mock;

const ANA = { firstName: "Ana", lastName: "López", sex: "female", birthYear: 1990 } satisfies Details;
const saved: Profile = { id: "g1", phone: null,
  phoneVerified: false, instagramHandle: null, instagramProvedAt: null, instagramFollowers: null, fullName: null, avatarUrl: null, socialLevel: null, socialLock: null, usePhoto: false, instagramPhotoState: null, locale: null, ...ANA };
const noWait = async () => undefined;
const failure = (retry: EdgeError["retry"]) =>
  new EdgeError({ fn: "f", kind: "network", retry, code: "x", status: null, message: "m", body: {}, requestId: null });

beforeEach(() => jest.clearAllMocks());

test("a save whose answer is lost is sent once, and the re-read is the answer", async () => {
  call.mockRejectedValue(failure("reconcile-first"));
  reread.mockResolvedValueOnce({ ...saved, lastName: null }).mockResolvedValueOnce(saved);
  await saveDetails("g1", ANA, noWait);
  expect(call).toHaveBeenCalledTimes(1);
  expect(reread).toHaveBeenCalledTimes(2);
});

test("a save the re-reads never show is still unknown", async () => {
  call.mockRejectedValue(failure("reconcile-first"));
  reread.mockResolvedValue({ ...saved, lastName: null });
  await expect(saveDetails("g1", ANA, noWait)).rejects.toMatchObject({ retry: "reconcile-first" });
  expect(call).toHaveBeenCalledTimes(1);
  expect(reread).toHaveBeenCalledTimes(3);
});

test("a refusal re-reads nothing", async () => {
  call.mockRejectedValue(failure("after-fix"));
  await expect(saveDetails("g1", ANA, noWait)).rejects.toThrow();
  expect(reread).not.toHaveBeenCalled();
  call.mockResolvedValue({ consumer: saved });
  await saveDetails("g1", ANA, noWait);
  expect(setMyProfile).toHaveBeenCalledWith(saved);
});

test("a draft is checked field by field", () => {
  const now = new Date("2026-11-25");
  const draft = { firstName: " Ana  María ", lastName: "López", sex: "female", birthYear: "1990" };
  expect(checkDraft(draft, now).details).toEqual({ ...ANA, firstName: "Ana María" });
  expect(Object.keys(checkDraft({ firstName: " ", lastName: "", sex: "x", birthYear: "" }, now).errors!)).toEqual([
    "firstName", "lastName", "sex", "birthYear",
  ]);
  expect(checkDraft({ ...draft, birthYear: "2012" }, now).details).not.toBeNull();
  expect(checkDraft({ ...draft, birthYear: "2013" }, now).errors?.birthYear).toContain("14");
  for (const bad of ["90", "19900", "2030", "abcd"]) expect(checkDraft({ ...draft, birthYear: bad }, now).details).toBeNull();
});

// Sign-up (MESITA-6333): only the year of birth is asked and saved as
// birth_year; the floor is current year − year >= 14. Both names are asked
// (MESITA-7256).
test("sign-up saves both names and the year of birth alone", () => {
  const now = new Date(2026, 11, 7);
  const draft = { firstName: " Ana ", lastName: " López ", sex: "female", birthYear: "1999" };
  expect(checkSignUp(draft, now).details).toEqual({ firstName: "Ana", lastName: "López", sex: "female", birthYear: 1999 });
  expect(checkSignUp({ ...draft, birthYear: "2012" }, now).details?.birthYear).toBe(2012);
  expect(checkSignUp({ ...draft, birthYear: "2013" }, now).errors?.birthYear).toContain("14");
  expect(Object.keys(checkSignUp({ firstName: " ", lastName: "", sex: "x", birthYear: "" }, now).errors!)).toEqual(["firstName", "lastName", "sex", "birthYear"]);
  for (const bad of ["1999-03-14", "99", "1899", "2030", "abcd"]) {
    expect(checkSignUp({ ...draft, birthYear: bad }, now).details).toBeNull();
  }
  expect(signUpDraftOf({ firstName: "Ana", sex: "female", birthYear: 1999 } as never).birthYear).toBe("1999");
  expect(birthYears(now)[0]).toBe("2012");
});

// Create account (MESITA-5299): a handle that did not save must never mark
// the guest onboarded, or the gate drops the "Try again / Skip" choice.
describe("create account", () => {
  const IG = { handle: "ana", show: true };
  const byFn = (ig: () => Promise<unknown>) =>
    call.mockImplementation((fn: string) => (fn === "consumer-profile-update" ? Promise.resolve({ consumer: saved }) : ig()));

  test("details and handle saved: the profile is cached and the guest moves on", async () => {
    byFn(() => Promise.resolve({ handle: "ana", photo_saved: null }));
    reread.mockResolvedValue(saved);
    await createAccount("g1", ANA, IG, noWait);
    expect(call).toHaveBeenCalledWith(
      "consumer-instagram-claim",
      { action: "set", handle: "ana", show: true },
      expect.anything(),
      expect.anything(),
    );
    expect(setMyProfile).toHaveBeenCalledWith(saved);
    expect(setSession).toHaveBeenCalledWith({ onboarded: true });
  });

  for (const [name, err] of [
    ["refused", failure("after-fix")],
    ["answer lost", failure("reconcile-first")],
  ] as const) {
    test(`a handle ${name} stops before onboarding`, async () => {
      byFn(() => Promise.reject(err));
      await expect(createAccount("g1", ANA, IG, noWait)).rejects.toBeInstanceOf(InstagramNotSaved);
      expect(setMyProfile).not.toHaveBeenCalled();
      expect(setSession).not.toHaveBeenCalled();
    });
  }
});
