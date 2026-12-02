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

// Rush on a Wednesday at 13:00, no Visiting hours table: the place's 1,680
// units split evenly over its open hours, read one week ahead through the
// hour weights (MESITA-5408, local-time.ts availability), and the Timing it
// gives at Popular's exponent (4) and Nearby's (8, MESITA-5417).
const TIMING_X: readonly [string, string, string, string][] = [
  ["Lunch place, open 12:00–17:00", "12.2", "× 2.05", "× 4.21"],
  ["Opens 14:00, closes 23:00", "11.0", "× 1.40", "× 1.96"],
  ["Open 09:00–15:00", "10.5", "× 1.20", "× 1.44"],
  ["Open 08:00–24:00", "10.4", "× 1.16", "× 1.35"],
  ["Open around the clock", "10.0", "× 1.00", "× 1.00"],
  ["Dinner place, opens 19:00", "9.7", "× 0.90", "× 0.81"],
  ["Club, Friday and Saturday nights only", "9.4", "× 0.80", "× 0.64"],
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
  ["Buy Credits", "Buy Credits Inorganic: its Batch size is how many places one load brings."],
  ["Pay Bill", "Pay Bill Inorganic: its Batch size is how many places one load brings."],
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
          Score = Premier × Google × Foursquare × Offers × Timing × Proximity
        </code>
        <p>
          Each lane multiplies these, with its own numbers from the Lanes box. A place with no reviews or no
          stars scores 0 and ranks last; it is never hidden. Buy Credits and Pay Bill are not scored
          (MESITA-5155): they rank by credit, or a seller, then distance, and read only their lane&apos;s
          Batch size — the Lanes box marks their other numbers Not wired.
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
        above 0 with no points, the score is 0. Home and the Map stay at 0. Buy Credits and Pay Bill show the
        field but are Not wired: neither reads a score, so Offers exponent changes nothing there.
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
        {/* RUSH (Pato, 2026-12-01, MESITA-5364: "all places have … units of
            Rush per week … 1680 Rush Units. one per hour"). */}
        <p>
          Every place has the same <strong>1,680 Rush units a week</strong>: 10 for each of the week&apos;s 168 hours.
          All of them land on the hours it is open: its Visiting hours table (Google&apos;s Popular Times, else an LLM
          estimate) spreads them over the open hours by when guests actually come, and with no table they split evenly
          over the open hours. A club open four nights holds all 1,680 on those nights; a place open around the clock
          reads 10 an hour.
        </p>
        <p>
          Timing then reads that table from <strong>this hour, one whole week ahead</strong>, on the place&apos;s own
          clock. Each hour&apos;s Rush is multiplied by that hour&apos;s weight (the Timing hour weights box), and the
          sum is divided by the sum of the weights:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>A closed hour counts 0. An open hour counts its Rush units.</li>
          <li>Sooner counts more: this hour weighs 1.00, four hours ahead 0.53, a day ahead 0.28.</li>
          <li>The rest of the week always counts a little: the last hour still weighs 0.15.</li>
          <li>It reads by the hour: a place counts as open for the whole of any hour it is open in.</li>
          <li>A place with no opening hours reads Rush 0, closed all the time.</li>
        </ul>
        <code className="bg-muted text-foreground w-fit rounded-md px-2 py-1 text-xs">
          Timing = ((1 + Rush) / 11) ^ Timing exponent
        </code>
        <p>
          The whole score is multiplied by Timing, and the exponent is applied once, at the end. Rush 10, a place
          evenly busy and open all week, is × 1. Because every place holds the same 1,680 units and the whole week
          counts, Rush stays close to 10 for almost every place; the exponent is what spreads them. On a Wednesday at
          13:00, for places with no Visiting hours table (a place open fewer hours holds more units in each):
        </p>
        <table className="w-fit text-xs tabular-nums">
          <thead>
            <tr className="text-foreground">
              <th className="pr-6 text-left font-medium">Place</th>
              <th className="pr-6 text-left font-medium">Rush</th>
              <th className="pr-6 text-left font-medium">Timing at exponent 4</th>
              <th className="text-left font-medium">Timing at exponent 8</th>
            </tr>
          </thead>
          <tbody>
            {TIMING_X.map(([place, rush, popular, nearby]) => (
              <tr key={place}>
                <td className="pr-6">{place}</td>
                <td className="pr-6">{rush}</td>
                <td className="pr-6">{popular}</td>
                <td>{nearby}</td>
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
          It sets how hard Rush moves the score. Rush itself moves little: a place open now reads about 10% above
          one that is closed. The exponent stretches that gap, so it is a large number: at 4 (Popular and the Map) a
          place closed for the rest of today keeps about × 0.7, and at 8 (Nearby) about × 0.5. High values grow fast:
          a club open only two nights reads Rush 20 on those nights, × 15 at 4 and × 230 at 8. 0 turns Timing
          off.
        </p>
        <p>
          Buy Credits and Pay Bill stay 0: guests often pay right before closing, and Timing would push the place
          they are sitting in down.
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
