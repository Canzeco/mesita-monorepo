import type { Faq } from "@/components/admin-ui";

// Creation's and Updation's FAQs (MESITA-5232). Numbers stay on the page
// itself; these answers explain, they never restate a setting's value.

export const CREATION_FAQS: readonly Faq[] = [
  {
    q: "What does Create do?",
    a: (
      <p>
        It turns a Google-only place into a Mesita place: it saves Google&apos;s facts and photos in our storage
        and writes the first profile. After that the place has a page of its own and shows in Discovery.
      </p>
    ),
  },
  {
    q: "Who can create a place?",
    a: (
      <>
        <p>
          A guest, by opening a Google-only place from the Map, the Feed or Word, when &ldquo;Create the profile on
          open · consumer app&rdquo; is on. An admin, by opening a Google-only row from Single Place › Find, when
          the admin switch is on.
        </p>
        <p>
          Guests have limits: a minimum of Google reviews, a number of places each guest may add per month, a
          cap per day for all guests, and a cap on starts per hour from one IP.
        </p>
      </>
    ),
  },
  {
    q: "Does a guest pay to add a place?",
    a: (
      <p>
        Only when &ldquo;Charge to add a place&rdquo; is on, at the price set here. Opening a place already on
        Mesita is always free.
      </p>
    ),
  },
  {
    q: "What happens to a place whose Google category is not in Atlas?",
    a: (
      <p>
        With &ldquo;Allow places outside Atlas&apos;s Google categories&rdquo; off, Create refuses it. On, the
        place is created with the family Undefined. The rating and review floors apply either way.
      </p>
    ),
  },
];

// Updation's boxes keep their controls; what they used to explain in place
// lives here (MESITA-5324, Pato: "move a lot of the explanations to the FAQs").
export const UPDATION_FAQS: readonly Faq[] = [
  {
    q: "What is the difference between the three updates?",
    a: (
      <>
        <p>
          <strong>Fast Update</strong> (cheap, Google only) refreshes Google&apos;s facts: hours, phone, address,
          rating and review count, and so on.
        </p>
        <p>
          <strong>Deep Update</strong> refreshes the newest Google reviews, the Instagram and Facebook follower
          counts and the place&apos;s Visiting hours.
        </p>
        <p>
          <strong>Deep Enrich</strong> (the most expensive) redoes everything: research, links, photos and
          Mesita&apos;s text. It only runs on places with no owner, so it never overwrites what an owner wrote.
        </p>
      </>
    ),
  },
  {
    q: "What does Fast Update never change?",
    a: (
      <p>
        Photos, the Mesita name, Mesita&apos;s text, the category and the zone. It also keeps any edit a person
        made, and never blanks a field that is already filled.
      </p>
    ),
  },
  {
    q: "What does Deep Update refresh?",
    a: (
      <>
        <p>
          One paid scrape brings Google&apos;s stars and review count and the 100 newest Google reviews; the
          Instagram and Facebook follower counts are refreshed too, and Foursquare&apos;s popularity when
          Foursquare is connected.
        </p>
        <p>
          It also builds the place&apos;s Visiting hours table, the busy times Discovery&apos;s Timing reads (the Rush
          table on the place&apos;s Admin tab in the Business app): from
          Google&apos;s Popular Times when the scrape brings them, otherwise from one AI estimate. A failed
          Visiting hours build keeps the table the place already had and never fails the update. A new place
          also gets its table right after it is created, without waiting for its first Deep Update.
        </p>
      </>
    ),
  },
  {
    q: "What starts an update?",
    a: (
      <>
        <p>
          Views. Each update has two numbers: the first view it runs at, then every how many views after that.
          Each card says the views it runs at in words.
        </p>
        <p>An admin can also run them by hand on many places at once from Multiple Places.</p>
      </>
    ),
  },
  {
    q: "What counts as a view?",
    a: (
      <p>
        A different guest opening a place&apos;s profile. Each guest counts once per place, however many times
        they open it.
      </p>
    ),
  },
  {
    q: "What do 0 views mean?",
    a: (
      <p>
        &ldquo;First after 0 views&rdquo; runs the update right after the place is created. &ldquo;Then every 0
        views&rdquo; runs it only once.
      </p>
    ),
  },
  {
    q: "What does an update's On switch do?",
    a: (
      <p>
        Off, that update never runs: not on views and not after a place is created. Fast Update and Deep Update
        have a switch; Deep Enrich has none. With Deep Update off, no AI Visiting hours estimate is made either.
      </p>
    ),
  },
  {
    q: "Why does Fast Update matter for ranking?",
    a: (
      <p>
        Every Fast Update saves the review count with the date. Discovery uses those saved counts to measure how
        fast a place is getting reviews now (the recent part of Google popularity). A place that is never
        updated scores on its lifetime reviews only.
      </p>
    ),
  },
  {
    q: "What else runs Deep Enrich?",
    a: (
      <p>
        An admin, with Enrich. Separately, when a reservation call reaches a wrong number, only the Google step
        runs again: one Google call that replaces the phone, unless a person pinned it.
      </p>
    ),
  },
  {
    q: "When does Deep Enrich stop before the end?",
    a: (
      <p>
        When Google fails, when Google says the place is closed for good, or when no description can be
        written. Any other step that fails is marked as failed, and the profile still saves.
      </p>
    ),
  },
  {
    q: "What do the Links numbers do?",
    a: (
      <p>
        Each is how many candidates Deep Enrich looks at for that source. 0 turns the source off. A link Google
        already lists is not searched for.
      </p>
    ),
  },
  {
    q: "Does an update cost money?",
    a: (
      <p>
        Yes. Each card shows its vendors and an estimate per place. Fewer views between runs means more runs,
        so more cost.
      </p>
    ),
  },
];
