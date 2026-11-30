import type { Faq } from "@/components/admin-ui";
import { HowItWorks } from "./PipelineBox";

// Discovery's FAQs (MESITA-5232). Every number here is the code's:
// review-growth.ts (the schedule), discovery_growth_bases (the 90 days, the 8
// peers), pipeline-signals.ts foursquareBoost (factor fixed at 1).

const MIX: readonly [string, string, string][] = [
  ["Under 7 days", "0%", "100%"],
  ["7 days", "34%", "66%"],
  ["15 days", "50%", "50%"],
  ["30 days or more", "80%", "20%"],
];

// Timing's x at 13:00 (MESITA-5266, local-time.ts availability).
const TIMING_X: readonly [string, string][] = [
  ["Open until 23:45 or later", "1"],
  ["Lunch place, closes 17:00", "0.89"],
  ["Opens in 30 min", "0.71"],
  ["Open now, closes in 2h", "0.58"],
  ["Opens in 90 min", "0.35"],
  ["Dinner place, opens 19:00", "0.02"],
  ["Closed, or closes within 45 min", "0"],
];

// Peak's family fallback (MESITA-5287, peak-hours.ts PEAK_FAMILY_PROFILES):
// x = 1 in the right hours, ½ at the edges, 0 otherwise.
const PEAK_FAMILY_HOURS: readonly [string, string, string][] = [
  ["Breakfast", "07–12", "06, 12"],
  ["Brunch", "09–14", "08, 14"],
  ["Coffee", "07–19", "06, 19–21"],
  ["Dinner", "19–23", "18, 23"],
  ["Tacos", "19–02", "07–11, 18, 02"],
  ["Bar", "18–02", "13–18, 02"],
  ["Club", "22–04", "21, 04"],
];

// Which screen reads which lane (the How ranking works card's list until
// MESITA-5280).
const USES: readonly [string, string][] = [
  ["Home › Nearby", "Nearby Organic + Nearby Inorganic"],
  ["Home › Popular", "Popular Organic + Popular Inorganic"],
  ["Home › a family chip", "The bar's feed (Nearby or Popular), inside that family."],
  ["Chat", "Nearby Organic, inside its 15 km circle. No Inorganic lane, no shuffle."],
  ["The place screen's score", "Popular Organic"],
  ["Search map", "Map Organic + Map Inorganic with no distance in the score. A family chip only filters."],
  ["Pay and Prepay", "Paypage Inorganic. The list still orders by distance."],
];

/** HOW RANKING WORKS, AS QUESTIONS (Pato, 2026-11-30, MESITA-5280: "break how
 *  ranking works and write them as FAQs"). The card's text, one question per
 *  part; Google popularity and Foursquare already had their own. */
export const RANKING_FAQS: readonly Faq[] = [
  {
    q: "How is a place's score worked out?",
    a: (
      <>
        <code className="bg-muted text-foreground w-fit max-w-full rounded-md px-2 py-1 text-xs break-words whitespace-normal">
          Score = Premier × Google × Foursquare × Offers × Timing × Peak × Proximity
        </code>
        <p>
          Each lane multiplies these, with its own numbers from the Lanes box. A place with no reviews or no
          stars scores 0 and ranks last; it is never hidden.
        </p>
      </>
    ),
  },
  {
    q: "What is Proximity?",
    a: (
      <>
        <p>
          Proximity = 1 ÷ (1 + (distance ÷ Half distance) ^ Distance exponent): 1 at the guest, ½ at the Half
          distance. With no location it counts as 1.
        </p>
        <p>The Map has no Proximity: the visible circle decides who is on it, never the order.</p>
      </>
    ),
  },
  {
    q: "What does Premier do to the score?",
    a: (
      <p>
        Premier is the place&apos;s plan: 1 with no plan, 2 for Pro, 3 for Max. Its weight in the score is
        Premier ^ Premier exponent, so exponent 2 reads 1 · 4 · 9. The Organic lanes keep exponent 0, so a plan
        never moves them.
      </p>
    ),
  },
  {
    q: "What do Offers do to the score?",
    a: (
      <p>
        Offers = offer points ^ Offers exponent. The points are the percents the place has on, added once: small,
        medium and big bonus, plus welcome, returning, welcome VIP and returning VIP. Exponent 0 means × 1;
        above 0 with no points, the score is 0. Home and the Map stay at 0; Paypage Inorganic edits it.
      </p>
    ),
  },
  {
    q: "What are Organic and Inorganic lanes?",
    a: (
      <>
        <p>
          A lane is one ranked list. Every feed has two: an Organic lane and an Inorganic lane, its ad slots.
          Nearby Organic is close, Popular Organic is well known in a wider circle, Map Organic is the Search
          map&apos;s order.
        </p>
        <p>
          The Inorganic lanes rank every place, Premier first. Every place can take an inorganic slot; guests see
          &ldquo;Ad&rdquo; only on a Pro or Max place there.
        </p>
      </>
    ),
  },
  {
    q: "How are lanes woven into a feed?",
    a: (
      <>
        <p>
          Lanes holds each lane&apos;s numbers, its Batch size first. Feeds holds how two lanes become what a guest
          sees. A weave takes the organic batch, with one inorganic place after every N organic places (N = places
          between ads), up to the inorganic batch. Weaves repeat until the lanes run out; a place appears once.
        </p>
        <p>
          Home and the Map weave the same way. The first weave is Home&apos;s first screen. On the Map, Most pins
          shown and Most marks shown (Feeds › Map) cut the woven feed into pins and dots.
        </p>
      </>
    ),
  },
  {
    q: "Which screen reads which lane?",
    a: (
      <table className="w-fit text-xs">
        <tbody>
          {USES.map(([screen, lane]) => (
            <tr key={screen}>
              <td className="text-foreground pr-6 align-top font-medium">{screen}</td>
              <td>{lane}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ),
  },
  {
    q: "How do Home and Chat rank, in full?",
    a: (
      <>
        <p>
          Home ranks every Mesita place for the guest&apos;s location in its lanes, weaves them, then shuffles
          every batch, ads fixed, with places the guest hasn&apos;t seen first. The server keeps no feed: each
          reload is a new one. There is no radius: a far place is never cut, only lowered.
        </p>
        <HowItWorks pipeline="catalog" summary="Sources, signals and gates" explanation="Home and Chat, from the model." />
      </>
    ),
  },
  {
    q: "How does the Search map rank, in full?",
    a: (
      <>
        <p>
          Every Mesita place inside the visible circle, ranked by the Map lanes. Distance only decides who is on
          the map, never the order. Never shuffled.
        </p>
        <HowItWorks pipeline="map" summary="Sources, signals and gates" explanation="The Search map, from the model." />
      </>
    ),
  },
];

export const DISCOVERY_FAQS: readonly Faq[] = [
  ...RANKING_FAQS,
  {
    q: "How is Google popularity worked out?",
    a: (
      <>
        <p>
          It mixes two numbers. <strong>Lifetime</strong> is stars × reviews: everything the place has ever
          earned. <strong>Recent</strong> is how fast it is getting new reviews now. The mix is
        </p>
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Google popularity = ((1 − w) × lifetime + w × recent) ^ Google exponent
        </code>
        <p>
          w is the recent share. It grows with how many days of review history we have: 20% plus 2% for every
          day, from day 7 on, and it stops at 80%.
        </p>
        <table className="w-fit text-xs tabular-nums">
          <thead>
            <tr className="text-foreground">
              <th className="pr-6 text-left font-medium">History</th>
              <th className="pr-6 text-left font-medium">Recent</th>
              <th className="text-left font-medium">Lifetime</th>
            </tr>
          </thead>
          <tbody>
            {MIX.map(([days, recent, lifetime]) => (
              <tr key={days}>
                <td className="pr-6">{days}</td>
                <td className="pr-6">{recent}</td>
                <td>{lifetime}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>So a place with a month of history ends at 20% lifetime and 80% recent, and stays there.</p>
      </>
    ),
  },
  {
    q: "What is the recent number, exactly?",
    a: (
      <>
        <p>
          The place&apos;s new reviews per day, over the review counts we saved in the last 90 days. That speed is
          ranked against similar places: same city and same family when at least 8 of them are gaining
          reviews, otherwise the whole city.
        </p>
        <p>
          The rank is then put on the lifetime scale of those same places. A place that grows faster than 90% of
          its peers gets the lifetime score that 90% of its peers sit under. That keeps recent and lifetime
          comparable, so the mix is fair.
        </p>
        <p>
          A place we watched that gained no reviews has recent 0. A city with fewer than 8 growing places uses
          lifetime only.
        </p>
      </>
    ),
  },
  {
    q: "When is it updated?",
    a: (
      <>
        <p>
          Every Fast Update saves the place&apos;s review count with the date. Those saved counts are the history
          above; Fast Update runs on the views set on Configurations › Updation.
        </p>
        <p>
          The score itself is never stored. It is worked out again every time a guest loads a feed, from the
          latest saved counts.
        </p>
      </>
    ),
  },
  {
    q: "How does Foursquare change the score?",
    a: (
      <>
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Foursquare boost = 1 + Foursquare popularity ^ Foursquare exponent
        </code>
        <p>
          Foursquare popularity runs from 0 to 1. The boost multiplies Google popularity and is at most 2×. A high
          exponent (the default is 20) leaves most places near 1× and gives the boost only to the very top. A
          place with no Foursquare score gets 1×.
        </p>
      </>
    ),
  },
  {
    q: "What does the Google exponent do?",
    a: (
      <p>
        It flattens popularity. At 1, a place with ten times the reviews scores ten times higher. Lower
        exponents shrink that gap, so popularity stops drowning out distance and the other parts of the score.
      </p>
    ),
  },
  {
    q: "How does Timing work?",
    a: (
      <>
        <p>
          Timing asks how usable a place is over the <strong>next 10 hours</strong>, read from its opening hours
          on its own clock. That gives x, from 0 (closed the whole time) to 1 (usable the whole time):
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>A place counts as open until 45 minutes before it closes: time to sit down and order.</li>
          <li>Sooner counts more: each hour weighs half the one before, so the next hour is half of everything.</li>
          <li>Hours that touch join across midnight, so a 24-hour place or a bar open past 2am is one stretch.</li>
          <li>A place with no hours reads x = ½.</li>
        </ul>
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Timing = (0.5 + 0.5 × x) ^ Timing exponent
        </code>
        <p>The score is multiplied by Timing. At 13:00, x is:</p>
        <table className="w-fit text-xs tabular-nums">
          <thead>
            <tr className="text-foreground">
              <th className="pr-6 text-left font-medium">Place</th>
              <th className="text-left font-medium">x</th>
            </tr>
          </thead>
          <tbody>
            {TIMING_X.map(([place, x]) => (
              <tr key={place}>
                <td className="pr-6">{place}</td>
                <td>{x}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    ),
  },
  {
    q: "What does the Timing exponent do?",
    a: (
      <>
        <p>
          It sets how hard Timing hits. Open the whole window is always × 1. Closed the whole window halves the
          score once per step: 1 is × ½, 3 is × ⅛. 0 turns Timing off. The exponent never changes which of two
          places is more available, only how far apart their scores end up.
        </p>
        <p>
          Nearby is 3: a closed place next door ranks like an open one about 800 m away. Popular and the Map are
          1, so a great dinner place still shows at lunch. Paypage is 0: guests often pay right before closing,
          and Timing would push the place they are sitting in down.
        </p>
      </>
    ),
  },
  {
    q: "How does Peak work?",
    a: (
      <>
        <p>
          Peak asks whether this is the place&apos;s <strong>busy time</strong>, even when it is open: tacos at noon
          are weird. It reads x on the place&apos;s own clock, from the first source the place has:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Foursquare&apos;s busiest hours</strong>, per weekday (about half our places). Inside a busy
            window x = 1; it slides to 0 over the hour before it starts and the hour after it ends.
          </li>
          <li>
            <strong>Else its family</strong>: the fixed hours below. A place with several takes the best one.
          </li>
          <li>Else x = ½ (Restaurants, Pizza, Sushi… with no Foursquare hours).</li>
        </ul>
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Peak = (0.5 + 0.5 × x) ^ Peak exponent
        </code>
        <table className="w-fit text-xs tabular-nums">
          <thead>
            <tr className="text-foreground">
              <th className="pr-6 text-left font-medium">Family</th>
              <th className="pr-6 text-left font-medium">x = 1</th>
              <th className="text-left font-medium">x = ½</th>
            </tr>
          </thead>
          <tbody>
            {PEAK_FAMILY_HOURS.map(([family, full, half]) => (
              <tr key={family}>
                <td className="pr-6">{family}</td>
                <td className="pr-6">{full}</td>
                <td>{half}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          The exponent sets how hard it hits: at 2, a taquería at noon keeps ¼ of its score. Nearby is 2, Popular
          and the Map 1, Paypage 0. 0 turns Peak off.
        </p>
      </>
    ),
  },
  {
    q: "Where can I see one place's numbers?",
    a: (
      <p>
        In the Business app, on the place&apos;s score card: Mesita popularity, recent, lifetime, the mix, the
        Foursquare boost and the Premier boost.
      </p>
    ),
  },
];
