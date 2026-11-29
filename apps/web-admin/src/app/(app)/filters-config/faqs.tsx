import type { Faq } from "@/components/admin-ui";

// Discovery's FAQs (MESITA-5232). Every number here is the code's:
// review-growth.ts (the schedule), discovery_growth_bases (the 90 days, the 8
// peers), pipeline-signals.ts foursquareBoost (factor fixed at 1).

const MIX: readonly [string, string, string][] = [
  ["Under 7 days", "0%", "100%"],
  ["7 days", "34%", "66%"],
  ["15 days", "50%", "50%"],
  ["30 days or more", "80%", "20%"],
];

export const DISCOVERY_FAQS: readonly Faq[] = [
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
    q: "Where can I see one place's numbers?",
    a: (
      <p>
        In the Business app, on the place&apos;s score card: Mesita popularity, recent, lifetime, the mix, the
        Foursquare boost and the Premier boost.
      </p>
    ),
  },
];
