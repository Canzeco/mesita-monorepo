import type { Faq } from "@/components/admin-ui";

// Creation's and Updation's FAQs (MESITA-5232). Numbers stay on the page
// itself; these answers explain, they never restate a setting's value.

export const CREATION_FAQS: readonly Faq[] = [
  {
    q: "What does Create do?",
    a: (
      <>
        <p>
          It turns a Google-only place into a Mesita place, and it runs the whole pipeline: steps 0 to 8.
        </p>
        <p>
          First it saves Google&apos;s facts and writes a quick basic profile. Then the full build starts at
          once: research, links, reviews, photos, Mesita&apos;s own text and vectors.
        </p>
      </>
    ),
  },
  {
    q: "Can guests see a place while it is being built?",
    a: (
      <p>
        No. A new place is hidden while it builds. Admin tables show it as Building. It goes live when the
        build lands, usually in about one to two minutes.
      </p>
    ),
  },
  {
    q: "What does one Create cost?",
    a: (
      <p>
        About US$0.31 a place at published rates: the whole build plus the quick basic profile. The estimate on the Create card
        follows the settings below it. The Cost page lists each call.
      </p>
    ),
  },
  {
    q: "What happens if the build fails?",
    a: (
      <p>
        The place still goes live, with the basic profile. The next time someone opens it, the build tries
        again.
      </p>
    ),
  },
  {
    q: "How are a place's photos picked?",
    a: (
      <p>
        Instagram: take the newest posts, rank them by likes, and describe the best ones with vision. Google: its photos
        already come best first, so the first ones go straight to vision. Keep is how many stay on the profile.
      </p>
    ),
  },
  {
    q: "Where are the step settings?",
    a: (
      <p>
        Under the Create card: links, reviews, images, models and prompts. Rebuild, on Updation, runs the same
        steps with these same settings. There is one set, not two.
      </p>
    ),
  },
  {
    q: "Who can create a place?",
    a: (
      <>
        <p>
          A guest, by opening a Google-only place from Home, Search or a place link, when &ldquo;Create the profile on
          open · consumer app&rdquo; is on. An admin, with Create on Multiple Places.
        </p>
        <p>
          Guests have limits. Guest previews per day counts previews on the Add sheet (one Google call each), never
          adds. Starts per hour per IP is how many checkouts one IP may open. There is no limit on how many places a
          guest adds. Browsing a list never creates a profile, and a visitor who is not signed in never adds a place.
        </p>
      </>
    ),
  },
  {
    q: "Does a guest pay to add a place?",
    a: (
      <p>
        Only when &ldquo;Charge to add a place&rdquo; is on, at the price set on Pricing. Opening a
        place already on Mesita is always free.
      </p>
    ),
  },
  {
    q: "What happens to a place whose Google category is not allowed?",
    a: (
      <p>
        With &ldquo;Allow any Google category&rdquo; off, Create refuses it. On, the
        place is created with the family Undefined.
      </p>
    ),
  },
];

// Updation's boxes keep their controls; their explanations live here (MESITA-5324, Pato: "move a lot of the explanations to the FAQs").
// MESITA-6926: Pato asked for clear answers on how the three levels differ.
export const UPDATION_FAQS: readonly Faq[] = [
  {
    q: "What is the difference between Fast Update, Deep Update and Rebuild?",
    a: (
      <>
        <p>
          <strong>Fast Update</strong> refreshes Google&apos;s facts: hours, phone, address, rating, review count
          and so on. It is the cheapest: Google only.
        </p>
        <p>
          <strong>Deep Update</strong> refreshes the newest Google reviews, the Instagram and Facebook follower
          counts, and the Visiting hours. It costs a little more: one paid scrape.
        </p>
        <p>
          <strong>Rebuild</strong> runs the whole build again: research, links, photos and Mesita&apos;s own text.
          It costs the most.
        </p>
      </>
    ),
  },
  {
    q: "Do they touch places that have an owner?",
    a: (
      <>
        <p>
          Fast Update and Deep Update run on every place, owned or not. They only refresh facts and numbers. They
          never rewrite the profile the owner wrote.
        </p>
        <p>
          Rebuild runs only on places with no owner. It rewrites the text, photos and links. It never overwrites
          a field a person pinned by hand.
        </p>
        <p>
          &quot;Owner&quot; means a verified owner on the place&apos;s team today. A claim Mesita has not approved yet is
          not an owner, so Rebuild still runs. If the owner leaves the place (they must, before they can delete
          their account), it has no owner again and Rebuild runs again.
        </p>
      </>
    ),
  },
  {
    q: "When does each one run?",
    a: (
      <>
        <p>
          On clicks. Fast Update and Deep Update each have two numbers: the first click they run at, then every how
          many clicks after that.
        </p>
        <p>
          Rebuild has one number: every how many clicks. With 300 it runs at clicks 300, 600, 900 and so on. Each
          card says its clicks in words.
        </p>
        <p>An admin can also run any of them by hand from Objects › Multiple Places or Objects › Places.</p>
      </>
    ),
  },
  {
    q: "Why does Rebuild have no \u201cfirst after\u201d?",
    a: (
      <p>
        Because Create already runs the whole build when the place is added. There is nothing to catch up on, so
        Rebuild only repeats it every so many clicks.
      </p>
    ),
  },
  {
    q: "What does Fast Update never change?",
    a: (
      <p>
        Photos, Mesita&apos;s text, the category and the zone. It also keeps any edit a person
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
          Instagram and Facebook follower counts are refreshed too, and the Foursquare raw score when
          Foursquare is connected.
        </p>
        <p>
          It also builds the place&apos;s Visiting hours table, the busy times Discovery&apos;s Timing reads (the Rush
          table on the place&apos;s Admin tab in the Business app): from
          Google&apos;s Popular Times when the scrape brings them, otherwise from one AI estimate. A failed
          Visiting hours build keeps the table the place already had and never fails the update.
        </p>
      </>
    ),
  },
  {
    q: "What counts as a click?",
    a: (
      <p>
        A different guest opening a place&apos;s profile. Each guest counts once per place, however many times
        they open it.
      </p>
    ),
  },
  {
    q: "What do 0 clicks mean?",
    a: (
      <p>
        For Fast Update and Deep Update, &ldquo;First after 0 clicks&rdquo; runs it right after the place is
        created, and &ldquo;Then every 0 clicks&rdquo; runs it only once. For Rebuild, &ldquo;Every 0
        clicks&rdquo; means it never runs on clicks, only by hand.
      </p>
    ),
  },
  {
    q: "What does an update's On switch do?",
    a: (
      <p>
        Off, that update never runs: not on clicks and not after a place is created. Fast Update and Deep Update
        have a switch; Rebuild has none (set Every to 0 to stop it on clicks).
      </p>
    ),
  },
  {
    q: "Why does Fast Update matter for ranking?",
    a: (
      <p>
        Every Fast Update saves the review count with the date. Discovery uses those saved counts to measure how
        fast a place is getting reviews now (the recent part of the Google score). A place that is never
        updated scores on its lifetime reviews only.
      </p>
    ),
  },
  {
    q: "What if a Rebuild fails?",
    a: (
      <p>
        The place keeps the profile it had and stays live. A Rebuild stops early when Google fails, when Google
        says the place is closed for good, or when no description can be written. Any other step that fails is
        marked as failed, and the rest still saves.
      </p>
    ),
  },
  {
    q: "Does an update cost money?",
    a: (
      <p>
        Yes. Each card shows its vendors, and Rebuild shows an estimate per place. Fewer clicks between runs means
        more runs, so more cost. The Cost page lists every call.
      </p>
    ),
  },
];
