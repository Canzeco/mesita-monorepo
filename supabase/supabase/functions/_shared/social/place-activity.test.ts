import { assertEquals } from "jsr:@std/assert@1";
import {
  type ActivityRow,
  anonymousFeedEvents,
  anonymousPerson,
  coarseAt,
  feedEvents,
  isActivityKind,
  isMesitaPlaceId,
  toPerson,
} from "./place-activity.ts";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

function row(over: Partial<ActivityRow>): ActivityRow {
  return {
    consumer_id: "a",
    place_id: P1,
    kind: "saved",
    created_at: "2026-10-19T10:00:00Z",
    first_name: "Perdón",
    ...over,
  };
}

Deno.test("only the two kinds, only Mesita place ids (MESITA-2567: no went)", () => {
  assertEquals(["saved", "viewed", "went", "liked"].map(isActivityKind), [
    true,
    true,
    false,
    false,
  ]);
  assertEquals(isMesitaPlaceId(P1), true);
  assertEquals(isMesitaPlaceId("g:ChIJ123"), false);
});

// MESITA-8233 (Pato, 2027-01-02: "REMOVE INSTAGRAM FOR GUESTS."). The readers'
// SQL still has the columns, so the row here leaks every one of them.
const LEAK = {
  avatar_url: "https://x/y.jpg", instagram_handle: "perdon", instagram_followers_count: 9000,
  anonymous: false, instagram: true, instagram_verified: true, birth_year: 1990, sex: "female",
};

Deno.test("a person is a first name, age, sex and plan: no Instagram and no photo, whatever the row holds", () => {
  const person = toPerson(row({ ...LEAK, plan: "premium" } as Partial<ActivityRow>), "z");
  assertEquals(person, {
    name: "Perdón",
    sex: "female",
    age: new Date().getUTCFullYear() - 1990,
    avatarUrl: null,
    isYou: false,
    plan: "premium",
  });
  assertEquals(toPerson(row({ first_name: null }), "z").name, "Mesita member");
  assertEquals(toPerson(row({}), "a").isYou, true);
});

// MESITA-2532: one person, one place, one verb per row — never collapsed.
Deno.test("every row is its own event, newest first, never collapsed", () => {
  const events = feedEvents(
    [
      row({ consumer_id: "a", created_at: "2026-10-19T09:00:00Z" }),
      row({
        consumer_id: "b",
        first_name: "Ana",
        created_at: "2026-10-19T11:00:00Z",
      }),
      row({
        consumer_id: "c",
        place_id: P2,
        created_at: "2026-10-18T08:00:00Z",
      }),
      row({ consumer_id: "a", kind: "liked" }),
      row({ consumer_id: "a", place_id: undefined }),
    ],
    "z",
  );
  assertEquals(events.map((e) => e.person.name), ["Ana", "Perdón", "Perdón"]);
  assertEquals(events.map((e) => e.at), [
    "2026-10-19T11:00:00Z",
    "2026-10-19T09:00:00Z",
    "2026-10-18T08:00:00Z",
  ]);
  assertEquals(events.map((e) => e.placeId), [P1, P1, P2]);
  assertEquals(Object.keys(events[0]).sort(), [
    "at",
    "kind",
    "person",
    "placeId",
  ]);
});

// MESITA-2460: a member's account id never goes on the wire; the client
// needs only isYou.
Deno.test("toPerson carries no account id", () => {
  const person = toPerson(
    {
      consumer_id: "11111111-1111-1111-1111-111111111111",
      kind: "saved",
      created_at: "2026-10-19T09:00:00Z",
      first_name: "Ana",
    },
    "11111111-1111-1111-1111-111111111111",
  );
  assertEquals(Object.keys(person).sort(), [
    "age",
    "avatarUrl",
    "isYou",
    "name",
    "plan",
    "sex",
  ]);
  assertEquals(person.isYou, true);
});

// MESITA-2553: Plan rides on the person, plain by default. Class left with
// VIP (MESITA-5455).
Deno.test("a person carries Plan, plain unless set", () => {
  assertEquals(toPerson(row({}), "z").plan, "free");
  assertEquals(toPerson(row({ plan: "premium" }), "z").plan, "premium");
  // Old words and unknown values never show a status the member lacks.
  assertEquals(toPerson(row({ plan: "pro" }), "z").plan, "free");
});

// MESITA-4246: an anonymous visitor sees the day.
Deno.test("an anonymous visitor sees age and sex, never a name (MESITA-4850)", () => {
  const p = anonymousPerson(
    row({ ...LEAK, birth_year: undefined, sex: undefined, plan: "premium" } as Partial<ActivityRow>),
  );
  assertEquals(p, {
    name: "Guest",
    sex: null,
    age: null,
    avatarUrl: null,
    isYou: false,
    plan: "free",
  });
});

Deno.test("an anonymous feed carries the day, never the minute", () => {
  assertEquals(coarseAt("2026-10-19T23:59:59Z"), "2026-10-19T00:00:00.000Z");
  const events = anonymousFeedEvents([
    row({ created_at: "2026-10-19T10:00:00Z" }),
    row({ created_at: "2026-10-20T08:30:00Z", kind: "went" }),
  ]);
  assertEquals(events.length, 1);
  assertEquals(events[0].at, "2026-10-19T00:00:00.000Z");
});

Deno.test("a Public member is their first name, age and sex (MESITA-4854)", () => {
  const year = new Date().getUTCFullYear() - 25;
  const open = toPerson(row({ first_name: null, birth_year: year, sex: "other" }), "z");
  assertEquals([open.name, open.sex, open.age], ["Guest", "other", 25]);
  const named = toPerson(row({ first_name: "Sofia", birth_year: year, sex: "female" }), "z");
  assertEquals([named.name, named.age], ["Sofia", 25]);
  assertEquals(anonymousPerson(row({ first_name: "Sofia", birth_year: year, sex: "female" })).name, "Guest");
  const minor = toPerson(row({ first_name: null, birth_year: year + 10, sex: "male" }), "z");
  assertEquals([minor.name, minor.sex, minor.age], ["Guest", null, null]);
});
