/**
 * @vitest-environment happy-dom
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PlaceProfile } from "./components/PlaceProfile";
import { placeRowToDetail } from "./place-to-detail";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  document.body.innerHTML = "";
});

function review(author: string, rating: number, day: number) {
  return {
    author,
    rating,
    author_photo: `https://lh3.googleusercontent.com/${author}`,
    text: `Review ${author.slice(1)} liked the room.`,
    published: `2026-10-${String(day).padStart(2, "0")}`,
  };
}

function mount() {
  document.body.innerHTML = `<div id="host"></div>`;
  const host = document.getElementById("host");
  if (!host) throw new Error("missing host");
  root = createRoot(host);
  const story = "A short presentation that stays fully visible. ".repeat(8);
  const place = placeRowToDetail({
    id: "p-1",
    name: "Strana",
    enriched_at: "2026-01-01T00:00:00Z",
    description: story,
    google_stars_overall: 3.8,
    google_review_count: 484,
    instagram_followers_count: 4321,
    facebook_followers: 8900,
    google_reviews: [
      review("R1", 1, 7),
      review("R2", 2, 6),
      review("R3", 3, 5),
      review("R4", 4, 4),
      review("R5", 5, 3),
      review("R6", 1, 2),
      review("R7", 1, 1),
    ],
  });
  act(() => {
    root?.render(<PlaceProfile place={place} />);
  });
}

function clickNamed(label: string) {
  const button = [...document.querySelectorAll("button")].find((el) =>
    el.textContent?.includes(label),
  );
  if (!button) throw new Error(`missing button ${label}`);
  act(() => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("Reviews list", () => {
  it("shows a first batch, then Show more reveals the next reviews", () => {
    mount();
    clickNamed("Reviews");
    let text = document.body.textContent ?? "";
    for (const n of ["1", "2", "3", "4", "5"]) {
      expect(text).toContain(`Review ${n} liked`);
    }
    expect(text).not.toContain("Review 6 liked");
    expect(text).not.toContain("Review 7 liked");
    expect(text).toContain("Show more");

    clickNamed("Show more");
    text = document.body.textContent ?? "";
    expect(text).toContain("Review 6 liked");
    expect(text).toContain("Review 7 liked");
    expect(text).not.toContain("Show more");
  });

  it("never prints a reviewer's name or photo (MESITA-2916)", () => {
    mount();
    clickNamed("Reviews");
    clickNamed("Show more");
    const html =
      document.querySelector('section[aria-label="Reviews"]')?.outerHTML ?? "";
    for (const name of ["R1", "R2", "R3", "R4", "R5", "R6", "R7"]) {
      expect(html).not.toContain(name);
    }
    expect(html).not.toContain("googleusercontent");
    expect(html).toContain("Names hidden for privacy");
  });
});
