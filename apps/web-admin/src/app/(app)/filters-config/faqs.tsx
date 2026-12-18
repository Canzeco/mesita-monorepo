import type { Faq } from "@/components/admin-ui";
import { HowItWorks } from "./PipelineBox";
import { Formula } from "./Formula";

// Discovery's FAQs (MESITA-5232). Every number here is the code's:
// review-growth.ts (the schedule), discovery_growth_bases (the 90 days, the 8
// peers), pipeline-signals-score.ts foursquareBoost (1 + raw^exponent).

const MIX: readonly [string, string, string][] = [
  ["Under 7 days", "0%", "100%"],
  ["7 days", "34%", "66%"],
  ["15 days", "50%", "50%"],
  ["30 days or more", "80%", "20%"],
];

// Rush now on a Wednesday at 13:00, no Visiting hours table: the place's
// 1,680 units split evenly over its open hours, read through the five periods
// (MESITA-5421, local-time.ts availability), and the Timing it gives at the
// Map's starting exponent (0.5) and Proximity's (2).
const TIMING_X: readonly [string, string, string, string][] = [
  ["Lunch place, open 12:00–17:00", "2.46", "× 1.57", "× 6.05"],
  ["Open 09:00–15:00", "2.02", "× 1.42", "× 4.08"],
  ["Opens 14:00, closes 23:00", "1.19", "× 1.09", "× 1.42"],
  ["Open 08:00–24:00", "1.17", "× 1.08", "× 1.37"],
  ["Open around the clock", "1.00", "× 1.00", "× 1.00"],
  ["Dinner place, opens 19:00", "0.68", "× 0.83", "× 0.46"],
  ["Club, Friday and Saturday nights only", "0.55", "× 0.74", "× 0.30"],
];

/** HOW RANKING WORKS, AS QUESTIONS (Pato, 2026-11-30, MESITA-5280: "break how
 *  ranking works and write them as FAQs"), over the feed table (MESITA-7432). */
const RANKING_FAQS: readonly Faq[] = [
  {
    q: "How is a place's score worked out?",
    a: (
      <>
        <Formula>Score = Distance × Timing × Google × Foursquare × Commerce</Formula>
        <p>
          Every row multiplies the same five factors, each with that row&apos;s own number. 0 turns a factor off: it
          counts as × 1 for every place. While Google is on, a place with no reviews or no stars scores 0 and ranks
          last; it is never hidden.
        </p>
      </>
    ),
  },
  {
    q: "Where is each row used?",
    a: (
      <>
        <p>
          <strong>Proximity</strong> is Home for a guest with a location, inside a family chip too. Memo and the place
          screen&apos;s score read its numbers as well, with no Premier places and no shuffle.{" "}
          <strong>Map</strong> is the Search map: the places inside the screen&apos;s circle. <strong>City</strong> is
          Home with a city picked: the places inside the city&apos;s circle.
        </p>
        <p>
          <strong>Credits</strong> is Buy Credits and Gift Credits; the places where the guest already holds credit
          come first. <strong>Pay</strong> is Pay Bill; the places that can take a bill come first. The row orders the
          rest.
        </p>
      </>
    ),
  },
  {
    q: "What do Half distance and Distance do?",
    a: (
      <>
        <Formula>Distance factor = 1 ÷ (1 + (km ÷ Half distance) ^ Distance)</Formula>
        <p>
          It is 1 at the guest and ½ at the Half distance. Distance is how fast it falls past that; at 0 distance does
          not count, and neither does Half distance. On the Map and in a city it is measured from the centre of the
          circle. With no location it counts as 1.
        </p>
      </>
    ),
  },
  {
    q: "What does Commerce do?",
    a: (
      <p>
        Commerce factor = (1 + commerce points) ^ Commerce. A place earns one point for each thing it offers: Pay Bill,
        the Small voucher, the Big voucher and Bids, so 0 to 4. Bids count only while Bids are switched on for guests. A
        place that offers nothing is always × 1. The higher the number, the more a place that offers more leads.
      </p>
    ),
  },
  {
    q: "What do Premier × and Premier every do?",
    a: (
      <>
        <p>
          Premier every is how many regular places come before each Premier slot: 1 is one slot after every place, 3 is
          one after every three, 0 is no slots. A slot takes the place with the best score × Premier ×. Only a Premier
          place gets the multiplier, so when none is good enough the slot goes to the next regular place.
        </p>
        <p>
          Premier × 1 turns the slots off. A regular spot never counts Premier. Guests see &ldquo;Ad&rdquo; only on a
          Premier place in a slot.
        </p>
      </>
    ),
  },
  {
    q: "What do Temperature and Batch do?",
    a: (
      <>
        <p>
          Batch is how many places one load brings, Premier slots included. Temperature shuffles the places inside each
          batch: 0 keeps the order, 0.1 moves little, 0.5 mixes the top, 3 or more is close to random. Regular places
          change places with regular ones and Premier with Premier, so the slots stay where they are.
        </p>
        <p>
          Home gets a new shuffle on every reload, and on its first batch the places the guest has already been shown go
          last. The Map, Credits and Pay keep one shuffle for the day, so a list does not jump while the guest uses it.
          On the Map, Batch is only the group Temperature shuffles within: how many places it marks is in the Map card.
        </p>
      </>
    ),
  },
  {
    q: "How does Home rank, in full?",
    a: (
      <>
        <p>There is no radius: a far place is never cut, only lowered.</p>
        <HowItWorks pipeline="catalog" summary="Sources, signals and gates" explanation="Home and Chat, from the model." />
      </>
    ),
  },
  {
    q: "How does the Search map rank, in full?",
    a: (
      <>
        <p>Every Mesita place inside the visible circle, ranked by the Map row.</p>
        <HowItWorks pipeline="map" summary="Sources, signals and gates" explanation="The Search map, from the model." />
      </>
    ),
  },
];

/** What the cards' "How it works" folds said (Pato, 2026-12-18, MESITA-7414:
 *  "send how it works to FAQs"), one question per part, in the cards' order. */
const CARD_FAQS: readonly Faq[] = [
  {
    q: "Map: which places are pins and which are dots?",
    a: (
      <p>
        The Map searches the visible circle, from its centre to the nearest edge; with no screen yet it uses 15 km.
        The best places, up to Most pins shown, are full pins with a card. The next ones, up to Most marks shown in
        all, are small dots with no card that say &ldquo;zoom in here&rdquo;.
      </p>
    ),
  },
  {
    q: "Map: when does it reload?",
    a: (
      <p>
        When the guest stops moving it, at most once every so many seconds, and only if it has moved at least the set
        share of the screen since the last reload. A pan or a zoom counts. 0% is any move.
      </p>
    ),
  },
  {
    q: "Search bars: how does a search by name work?",
    a: (
      <>
        <p>
          Google answers, by Autocomplete and Text Search; Mesita never searches its own places by name. A result
          Mesita holds shows as that Mesita place, and a place neither source returns is not found. Closed places
          never show, and a result must be one of Mesita&apos;s place types.
        </p>
        <HowItWorks pipeline="name" summary="Sources, signals and gates" explanation="Search by name, from the model." />
      </>
    ),
  },
  {
    q: "Search bars: how do the two bars differ?",
    a: (
      <>
        <p>
          The <strong>guest bar</strong> merges both sources and removes duplicates, in Google&apos;s order.
          A place shows whatever its stars or reviews. A city or region shows with a location icon and moves the map.
          Picking a place moves the map there and makes it the first card.
        </p>
        <p>
          The <strong>Admin &amp; Business bar</strong> is Admin › Places, and Business › Places when an owner claims
          their place. It keeps Google&apos;s own order, with no locations. With
          &ldquo;Show results on an empty query&rdquo; on, it opens on Mesita&apos;s places. A place only Google has is
          added to Mesita when the owner taps Add and claim.
        </p>
      </>
    ),
  },
  {
    q: "Social: how is the feed ordered?",
    a: (
      <>
        <p>
          It holds the newest likes and views, up to Latest events shown, and then it ends. Near a point, newer and
          closer events come first, with no radius: a far one only sinks. In a picked city only that city&apos;s
          events show, newest first. With no location, newest first.
        </p>
        <Formula>
          Score = (1/2) ^ (age in hours ÷ Event half-life) × 1 ÷ (1 + (distance ÷ Half distance) ^ Distance exponent)
        </Formula>
        <p>
          At the Half distance an event counts half; the Distance exponent is how fast it falls past that, and 0
          leaves distance out. An event as old as the Event half-life counts half as much as a new one.
        </p>
      </>
    ),
  },
  {
    q: "Social: whose likes show on a place?",
    a: (
      <p>
        The three newest. Likes from private members never show, and a guest never sees someone they blocked.
      </p>
    ),
  },
];

export const DISCOVERY_FAQS: readonly Faq[] = [
  ...RANKING_FAQS,
  ...CARD_FAQS,
  {
    q: "How is the Google score worked out?",
    a: (
      <>
        <p>
          It mixes two numbers. <strong>Lifetime</strong> is stars squared × reviews: everything the place has ever earned. <strong>Recent</strong> is how fast it
          is getting new reviews now, scaled by the same stars. Stars act only here; there is no separate Stars
          factor. The mix is
        </p>
        <Formula>
          Google = ((1 − w) × lifetime + w × recent) ^ Google
        </Formula>
        <p>
          w is the recent share. It grows with how many days of review history we have: 20% plus 2% for every
          day, from day 7 on, and it stops at 80%.
        </p>
        <div className="max-w-full overflow-x-auto">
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
        </div>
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
          above; Fast Update runs on the views set on Settings › Places › Updation.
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
        <Formula>
          Foursquare factor = 1 + Foursquare raw score ^ Foursquare
        </Formula>
        <p>
          The Foursquare raw score (Foursquare&apos;s own number) runs from 0 to 1. The factor is at most 2×. A high
          number (Home starts at 20) leaves most places near 1× and lifts only the very top. A
          place with no Foursquare score gets 1×, and 0 turns it off.
        </p>
      </>
    ),
  },
  {
    q: "What does the Google number do?",
    a: (
      <p>
        It flattens the Google score. At 1, a place with ten times the reviews scores ten times higher. Lower
        numbers shrink that gap, so Google stops drowning out distance and the other parts of the score.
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
          Timing then reads that table from <strong>this hour</strong>, on the place&apos;s own clock, in five periods,
          fixed in code. Each period is worth the same, 1/5:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>p0, now: the Rush of this hour when the place is open this minute, 0 when it is closed. Open or closed is the one on the card.</li>
          <li>p1 to p4: its average Rush over the next 1, 16, 81 and 256 hours. The last one cycles past the end of the week.</li>
          <li>Rush is read with an average hour of the week as 1 (10 units).</li>
          <li>A place with no opening hours reads as always closed and ranks last.</li>
        </ul>
        <Formula>
          Timing factor = Rush now ^ Timing
        </Formula>
        <p>
          Rush now is the average of the five periods. The power is applied once, at the end. Rush now 1 is × 1. A typical place reads about 1.3 while it is open and about 0.7
          while it is closed. On a Wednesday at 13:00, for places with no Visiting hours table (a place open fewer
          hours holds more units in each):
        </p>
        <div className="max-w-full overflow-x-auto">
          <table className="w-fit text-xs tabular-nums">
            <thead>
              <tr className="text-foreground">
                <th className="pr-6 text-left font-medium">Place</th>
                <th className="pr-6 text-left font-medium">Rush now</th>
                <th className="pr-6 text-left font-medium">With Timing 0.5</th>
                <th className="text-left font-medium">With Timing 2</th>
              </tr>
            </thead>
            <tbody>
              {TIMING_X.map(([place, rush, low, high]) => (
                <tr key={place}>
                  <td className="pr-6">{place}</td>
                  <td className="pr-6">{rush}</td>
                  <td className="pr-6">{low}</td>
                  <td>{high}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    ),
  },
  {
    q: "What does the Timing number do?",
    a: (
      <>
        <p>
          It sets how hard Rush now moves the score. Proximity starts at 2: a typical open place gets about × 1.7 and a
          closed one keeps about × 0.5, so open places lead without burying a great one that opens later. The Map is 0.5: there Timing only
          breaks ties between similar places (about × 1.1 open, × 0.8 closed), so the best places stay on top even
          when they open later. 0 turns Timing off.
        </p>
        <p>
          Credits and Pay start at 0: guests often pay right before closing, and Timing would push the place
          they are sitting in down.
        </p>
      </>
    ),
  },
  {
    q: "Where can I see one place's numbers?",
    a: (
      <p>
        In the Business app, on the place&apos;s score card: Google, recent, lifetime, the mix, the
        Foursquare boost and the Premier boost.
      </p>
    ),
  },
];
