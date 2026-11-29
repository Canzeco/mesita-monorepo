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

export const UPDATION_FAQS: readonly Faq[] = [
  {
    q: "What is the difference between the three updates?",
    a: (
      <>
        <p>
          <strong>Fast Update</strong> (cheap, Google only) refreshes Google&apos;s facts: hours, phone, address,
          rating and review count, and so on. It never touches photos or Mesita&apos;s own text.
        </p>
        <p>
          <strong>Deep Update</strong> refreshes the newest Google reviews and the Instagram and Facebook
          follower counts.
        </p>
        <p>
          <strong>Deep Enrich</strong> (the most expensive) redoes everything: research, links, photos and
          Mesita&apos;s text. It only runs on places with no owner, so it never overwrites what an owner wrote.
        </p>
      </>
    ),
  },
  {
    q: "What starts an update?",
    a: (
      <>
        <p>
          Views. A view is a guest opening the place. Each update has two numbers: the first view it runs at,
          then every how many views after that. Each card says the views it runs at in words.
        </p>
        <p>An admin can also run them by hand on many places at once from Multiple Places.</p>
      </>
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
    q: "Does an update cost money?",
    a: (
      <p>
        Yes. Each card shows its vendors and an estimate per place. Fewer views between runs means more runs,
        so more cost.
      </p>
    ),
  },
];
