import { doorOf } from "./door";

// AUTH (the MVP test rule): who the Business side lets in.
describe("the Business door", () => {
  test("signed out goes to sign-in", () => {
    expect(doorOf({ signedIn: false, providers: ["google"], refusedGoogleOnly: false })).toBe("sign-in");
  });
  test("a Google identity enters, alone or beside another", () => {
    expect(doorOf({ signedIn: true, providers: ["google"], refusedGoogleOnly: false })).toBe("in");
    expect(doorOf({ signedIn: true, providers: ["phone", "google"], refusedGoogleOnly: false })).toBe("in");
  });
  test("an Apple or phone account is asked to link Google", () => {
    expect(doorOf({ signedIn: true, providers: ["apple"], refusedGoogleOnly: false })).toBe("google");
    expect(doorOf({ signedIn: true, providers: ["phone"], refusedGoogleOnly: false })).toBe("google");
    expect(doorOf({ signedIn: true, providers: [], refusedGoogleOnly: false })).toBe("google");
  });
  test("a google_only refusal wins over what the device believes", () => {
    expect(doorOf({ signedIn: true, providers: ["google"], refusedGoogleOnly: true })).toBe("google");
  });
});
