import { expect, it } from "vitest";
import type { OrganizationSetup } from "@/lib/api/organization";
import { reachOf } from "./confirm-team";

const setup: OrganizationSetup = {
  places: [],
  organizations: [],
  people: [
    { consumer_id: "luis", name: "Luis", email: "l@x.mx" },
    { consumer_id: "marta", name: null, email: "m@x.mx" },
  ],
  seats: [
    { consumer_id: "luis", place_id: "roma", role: "editor" },
    { consumer_id: "luis", place_id: "polanco", role: "viewer" },
    { consumer_id: "marta", place_id: "condesa", role: "editor" },
  ],
};

// Access: the owner must see every place a person would gain, and only people
// on the chosen places.
it("names each person's new places and offers the weaker role", () => {
  expect(reachOf(setup, ["roma", "polanco", "condesa"])).toEqual([
    { consumer_id: "luis", label: "Luis", has: ["roma", "polanco"], gains: ["condesa"], role: "viewer" },
    { consumer_id: "marta", label: "m@x.mx", has: ["condesa"], gains: ["roma", "polanco"], role: "editor" },
  ]);
  expect(reachOf(setup, ["roma"])).toEqual([{ consumer_id: "luis", label: "Luis", has: ["roma"], gains: [], role: "editor" }]);
});
