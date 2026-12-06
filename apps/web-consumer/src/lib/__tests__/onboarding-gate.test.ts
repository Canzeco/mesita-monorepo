import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CONSUMER_SEXES,
  consumerCanBrowse,
  isConsumerSex,
  ONBOARD_FIELDS,
} from "../consumer-onboarding";
import { MIN_SIGNUP_AGE } from "../utils";
import { ageFromBirthYear, ageStep, type OnboardDraft } from "../../app/onboard/onboard-draft";

// The signup gate has hand-written copies in the Edge Functions and no shared
// module with them (the EFs are Deno). That is exactly the shape that let
// MESITA-1806 remove sex from /onboard while the Passport kept printing it for
// a week — a `.filter(Boolean)` display made the hole invisible and no test
// failed.
//
// So this file does two things. It pins the predicate's behaviour, and it
// greps the EF routing hint for the field names, which is the only check
// available across a runtime boundary. A source-text assertion is blunt, but
// a drifting copy here costs a user a redirect loop between /onboard and the
// shell, which is worse than blunt.

const REPO = join(__dirname, "..", "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

const complete = {
  first_name: "Ana",
  last_name: "Ruiz",
  birth_year: 1998,
  sex: "female",
};

describe("consumerCanBrowse — the signup gate", () => {
  it("passes only when first name, birth year AND sex are all present", () => {
    expect(consumerCanBrowse(complete)).toBe(true);
  });

  // MESITA-6256: onboarding no longer asks the last name; the booking does.
  // A gate that still required it would loop a new guest between /sign and
  // the shell.
  it("passes without a last name", () => {
    expect(consumerCanBrowse({ ...complete, last_name: null })).toBe(true);
    expect(consumerCanBrowse({ ...complete, last_name: "  " })).toBe(true);
  });

  // Each field gets its own case, so a predicate that silently stops checking
  // one of them fails here rather than passing on the strength of the others.
  it.each(["first_name", "birth_year", "sex"] as const)(
    "fails when %s is missing",
    (field) => {
      expect(consumerCanBrowse({ ...complete, [field]: null })).toBe(false);
      expect(consumerCanBrowse({ ...complete, [field]: "" })).toBe(false);
    },
  );

  it("fails on a whitespace-only first name", () => {
    expect(consumerCanBrowse({ ...complete, first_name: "  " })).toBe(false);
  });

  it("rejects a sex value the DB constraint would not store", () => {
    expect(consumerCanBrowse({ ...complete, sex: "unknown" })).toBe(false);
    expect(isConsumerSex("unknown")).toBe(false);
  });

  it("offers exactly the values the check constraint allows", () => {
    const migration = read(
      "supabase/supabase/migrations/20261124123000_sex_other.sql",
    );
    // The constraint is the source of truth; the UI list must not drift from
    // it in either direction.
    const constraint = /consumers_sex_check[\s\S]*?check \(([\s\S]*?)\);/.exec(
      migration,
    );
    expect(constraint).not.toBeNull();
    for (const { value } of CONSUMER_SEXES) {
      expect(constraint![1]).toContain(`'${value}'`);
    }
    expect(CONSUMER_SEXES).toHaveLength(3);
  });
});

describe("the onboarding fields (MESITA-6256)", () => {
  it("asks first name, then sex, then age", () => {
    expect(ONBOARD_FIELDS.map((s) => s.key)).toEqual([
      "first_name",
      "sex",
      "birth_year",
    ]);
  });

  it("gives every field a label", () => {
    for (const s of ONBOARD_FIELDS) expect(s.label.length).toBeGreaterThan(0);
  });

  it("interpolates the age floor instead of printing a literal", () => {
    const hint = ONBOARD_FIELDS.find((f) => f.key === "birth_year")?.hint ?? "";
    expect(hint).toContain(String(MIN_SIGNUP_AGE));
    expect(hint).not.toContain("13");
  });
});

// The typed age is the stored birth_year (MESITA-6256): a wrong conversion
// saves a wrong age on every new account, or lets an under-age guest in.
describe("the age step", () => {
  const now = new Date(2026, 11, 6);
  const draft = (age: string): OnboardDraft => ({ firstName: "Ana", sex: "female", age, instagram: "" });

  it("stores this year minus the age", () => {
    expect(ageStep(draft("27"), now)).toEqual({ birthYear: 1999, error: null });
    expect(ageStep(draft(` ${MIN_SIGNUP_AGE} `), now)).toEqual({ birthYear: 2026 - MIN_SIGNUP_AGE, error: null });
    expect(ageStep(draft("120"), now).birthYear).toBe(1906);
  });

  it("refuses an empty, under-age, too-old or non-numeric age", () => {
    expect(ageStep(draft(""), now)).toEqual({ birthYear: null, error: "Add your age." });
    expect(ageStep(draft(String(MIN_SIGNUP_AGE - 1)), now)).toEqual({
      birthYear: null,
      error: `Mesita is for ${MIN_SIGNUP_AGE} and over.`,
    });
    for (const bad of ["121", "999", "2a", "-5", "1999x"]) {
      expect(ageStep(draft(bad), now)).toEqual({ birthYear: null, error: "Check your age." });
    }
  });

  it("prefills a stored year as the age it saves back", () => {
    expect(ageFromBirthYear(1999, now)).toBe("27");
    expect(ageFromBirthYear(null, now)).toBe("");
    expect(ageStep(draft(ageFromBirthYear(1999, now)), now).birthYear).toBe(1999);
  });
});

describe("the gate's other copies", () => {
  // Not a behavioural test — a drift alarm. Each of these files re-implements
  // the predicate by hand and names all three fields when it is in lock-step.
  it.each([
    [
      "the Edge Function routing hint",
      // The predicate moved into signin.ts with MESITA-3777.
      "supabase/supabase/functions/consumer-phone-signin/signin.ts",
      "export function isOnboarded",
    ],
  ])(
    "%s checks first_name, birth_year and sex, not last_name",
    (_name, path, anchor) => {
      const source = read(path);
      const at = source.indexOf(anchor);
      expect(at, `${anchor} not found in ${path}`).toBeGreaterThan(-1);
      // Just the predicate body, so a mention in a nearby comment cannot make
      // this pass on its own.
      const body = source.slice(at, at + 400);
      for (const field of ["first_name", "birth_year", "sex"]) {
        expect(body, `${path} stopped checking ${field}`).toContain(field);
      }
      const predicate = body.slice(0, body.indexOf("\n}"));
      expect(predicate, `${path} still requires last_name`).not.toContain("last_name");
    },
  );

  it("asks for sex on the onboarding screen", () => {
    const path = "apps/web-consumer/src/app/onboard/OnboardForm.tsx";
    const source = read(path);
    // The gate requiring a field that no form collects is precisely the
    // failure this issue fixed; it must not come back.
    const at = source.indexOf('role="radiogroup"');
    expect(at, `${path} has no sex radiogroup`).toBeGreaterThan(-1);
    const group = source.slice(at, at + 1200);
    expect(group).toContain('aria-label="Sex"');
    expect(group).toContain("data-sex-option");
  });
});
