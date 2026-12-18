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
// (MESITA-5421, local-time.ts availability), and the Timing it gives at
// Popular's exponent (0.5) and Nearby's (4).
const TIMING_X: readonly [string, string, string, string][] = [
  ["Lunch place, open 12:00–17:00", "2.46", "× 1.57", "× 36.62"],
  ["Open 09:00–15:00", "2.02", "× 1.42", "× 16.65"],
  ["Opens 14:00, closes 23:00", "1.19", "× 1.09", "× 2.01"],
  ["Open 08:00–24:00", "1.17", "× 1.08", "× 1.87"],
  ["Open around the clock", "1.00", "× 1.00", "× 1.00"],
  ["Dinner place, opens 19:00", "0.68", "× 0.83", "× 0.21"],
  ["Club, Friday and Saturday nights only", "0.55", "× 0.74", "× 0.09"],
];

// Which screen reads which lane (the How ranking works card's list until
// MESITA-5280).
const USES: readonly [string, string][] = [
  ["Home › Places", "Places Organic + Places Inorganic. Home is one list since MESITA-6958: the Nearby and Popular lanes are read by nothing, and their saved numbers are kept for the day the two lists come back."],
  ["Home › a family chip", "Places, inside that family."],
  ["Chat", "Places Organic, inside its 15 km circle. No Inorganic lane, no shuffle."],
  ["The place screen's score", "Places Organic"],
  ["Search map and a picked city", "Map and City Organic + Map and City Inorganic with no distance in the score, over the map's ring or a picked city's circle (MESITA-6912). A family chip only filters."],
  ["Buy Credits", "Buy Credits Inorganic: Premier × Commerce × Proximity, after the places you hold credit at. Its Batch size is how many places one load brings."],
  ["Pay Bill", "Pay Bill Inorganic: Premier × Commerce × Proximity, after the places you hold credit at. Its Batch size is how many places one load brings."],
  ["Home › Social", "The newest events (Latest events shown), at a point by Recency × Proximity with no radius, in a picked city inside its circle and newest first (MESITA-6938). Its numbers are the first four columns of the Social card."],
];

/** HOW RANKING WORKS, AS QUESTIONS (Pato, 2026-11-30, MESITA-5280: "break how
 *  ranking works and write them as FAQs"). The card's text, one question per
 *  part; Google and Foursquare already had their own. */
const RANKING_FAQS: readonly Faq[] = [
  {
    q: "How is a place's score worked out?",
    a: (
      <>
        <Formula>
          Score = Premier × Google × Foursquare × Commerce × Timing × Proximity
        </Formula>
        <p>
          Each lane multiplies these, with its own numbers from the Lanes box. A place with no reviews or no
          stars scores 0 and ranks last; it is never hidden. Buy Credits and Pay Bill use a shorter score,
          Premier × Commerce × Proximity: the places where the guest already holds credit come first, and
          the score orders the rest. Google, Stars, Foursquare and Timing play no part there.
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
        Premier is the place&apos;s level from an Upgrade: 1 with none, the Premier multiplier (Feeds, default 2) for
        Premier, and at least 3 for old Max days. Its weight in the score is Premier ^ Premier exponent, so at the
        defaults exponent 2 reads 1 · 4 · 9. The Organic lanes keep exponent 0, so an
        Upgrade never moves them.
      </p>
    ),
  },
  {
    q: "What does Commerce do to the score?",
    a: (
      <p>
        Commerce = (1 + commerce points) ^ Commerce exponent. A place earns one point for each thing it offers:
        Pay Bill, the Small voucher, the Big voucher and Bids, so 0 to 4. Bids count only while Bids are switched
        on for guests. Exponent 0 means × 1, and a place that offers nothing is always × 1. Home and the Map stay
        at 0. Buy Credits and Pay Bill read it: the higher the exponent, the more a place that offers more leads.
      </p>
    ),
  },
  {
    q: "What are Organic and Inorganic lanes?",
    a: (
      <>
        <p>
          A lane is one ranked list. Every feed has two: an Organic lane and an Inorganic lane, its ad slots.
          Places Organic is Home&apos;s one list: good places around the guest. Map and City Organic is the Search
          map&apos;s order and a picked city&apos;s.
        </p>
        <p>
          The Inorganic lanes rank every place, Premier first. Every place can take an inorganic slot; guests see
          &ldquo;Ad&rdquo; only on a Premier place there.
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
      <div className="max-w-full overflow-x-auto">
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
      </div>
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

/** What the cards' "How it works" folds said (Pato, 2026-12-18, MESITA-7414:
 *  "send how it works to FAQs"), one question per part, in the cards' order. */
const CARD_FAQS: readonly Faq[] = [
  {
    q: "Lanes: what does the Effect column say?",
    a: (
      <p>
        What the row&apos;s numbers do to a real place: the distance where Proximity is ½, its value at 2 km, what a
        typical place open now (Rush now 1.3) gets and what one closed for now (0.7) keeps. On Buy Credits and Pay
        Bill: what a place that offers one thing, and one that offers all four, is multiplied by.
      </p>
    ),
  },
  {
    q: "Lanes: how are Buy Credits and Pay Bill ordered?",
    a: (
      <p>
        The places where the guest already holds credit come first. The rest are ordered by Premier × Commerce ×
        Proximity, so only Half distance and the Distance, Premier and Commerce exponents count. With a high Commerce
        exponent the list is in effect ordered by how much a place offers, then by distance: at 10, a place that
        offers all four scores about 10,000,000 against 1 for one that offers nothing.
      </p>
    ),
  },
  {
    q: "Feeds: when does a guest see an ad?",
    a: (
      <p>
        An ad slot follows every N places (N = places between ads), up to the Inorganic lane&apos;s Batch size for
        the round. Guests see &ldquo;Ad&rdquo; only on a Premier place in an ad slot. At 0 there are no ads.
      </p>
    ),
  },
  {
    q: "Feeds: what does Temperature do?",
    a: (
      <>
        <p>
          It shuffles each round of Home on every reload, with the ads fixed in place. 0 keeps the same order; 0.1
          keeps the ranking among places the guest hasn&apos;t seen; 0.5 mixes the top; 3 or more is close to random.
          Places the guest has already been shown move down either way. The Map is never shuffled.
        </p>
        <p>
          A new feed is made by a reload and by a move of more than 300 m. On the phone a reload is a pull, a cold
          start or 30 minutes away.
        </p>
      </>
    ),
  },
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
      <>
        <p>
          Home names a place&apos;s top three likes. A newer like ranks higher, and so does one from someone with more
          Instagram followers.
        </p>
        <Formula>
          Score = (1/2) ^ (age in hours ÷ Like half-life) × log10(1 + followers, up to the Follower cap)
        </Formula>
        <p>
          The Follower cap stops a huge account from always winning: followers above it add nothing. Followers when
          unknown is the count used for someone whose followers Mesita does not know. Guests never see these numbers.
        </p>
      </>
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
          It mixes two numbers. <strong>Lifetime</strong> is stars ^ Google Stars exponent × reviews (2 on
          every lane: stars squared): everything the place has ever earned. <strong>Recent</strong> is how fast it
          is getting new reviews now, scaled by the same stars. Stars act only here; there is no separate Stars
          factor. The mix is
        </p>
        <Formula>
          Google = ((1 − w) × lifetime + w × recent) ^ Google exponent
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
          Foursquare boost = 1 + Foursquare raw score ^ Foursquare exponent
        </Formula>
        <p>
          The Foursquare raw score (Foursquare&apos;s own number) runs from 0 to 1. The boost multiplies Google and is at most 2×. A high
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
        It flattens the Google score. At 1, a place with ten times the reviews scores ten times higher. Lower
        exponents shrink that gap, so Google stops drowning out distance and the other parts of the score.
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
          Timing = Rush now ^ Timing exponent
        </Formula>
        <p>
          Rush now is the average of the five periods. The whole score is multiplied by Timing, and the exponent is
          applied once, at the end. Rush now 1 is × 1. A typical place reads about 1.3 while it is open and about 0.7
          while it is closed. On a Wednesday at 13:00, for places with no Visiting hours table (a place open fewer
          hours holds more units in each):
        </p>
        <div className="max-w-full overflow-x-auto">
          <table className="w-fit text-xs tabular-nums">
            <thead>
              <tr className="text-foreground">
                <th className="pr-6 text-left font-medium">Place</th>
                <th className="pr-6 text-left font-medium">Rush now</th>
                <th className="pr-6 text-left font-medium">Timing at exponent 0.5</th>
                <th className="text-left font-medium">Timing at exponent 4</th>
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
        </div>
      </>
    ),
  },
  {
    q: "What does the Timing exponent do?",
    a: (
      <>
        <p>
          It sets how hard Rush now moves the score. Places starts at 2: a typical open place gets about × 1.7 and a
          closed one keeps about × 0.5, so open places lead without burying a great one that opens later. The Map is 0.5: there Timing only
          breaks ties between similar places (about × 1.1 open, × 0.8 closed), so the best places stay on top even
          when they open later. 0 turns Timing off.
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
        In the Business app, on the place&apos;s score card: Google, recent, lifetime, the mix, the
        Foursquare boost and the Premier boost.
      </p>
    ),
  },
];
