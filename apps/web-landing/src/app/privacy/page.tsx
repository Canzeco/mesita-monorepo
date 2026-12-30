import type { Metadata } from "next";
import {
  DRAFT_DATE,
  LEGAL_PRIVACY_EMAIL,
  LegalPage,
  LegalSection,
} from "@/components/landing/legal";

// /privacy — server component, no client state (MESITA-1888).
//
// Each paragraph maps to something the code does: the profile fields the
// consumer profile actually carries, the browser/OS location prompt discovery
// asks for, what the reservation agent tells a place, what a place and other
// guests see (social-level.ts, monitor.ts, service-bill-get), payments
// through Stripe, and the in-app delete (delete-history-free.ts). The visits
// card (Rewards, MESITA-7737) follows docs/rewards: the owner's members and
// events lists (a first name and one initial), the staff's scan and its
// scanner_id, leaving, and the optional Instagram of its sign-up. The one thing this
// page deliberately does NOT state is how long anything is kept — no retention
// period has been decided, and a drafted number would be a promise nobody can
// keep. Do not add one here; decide it, then write it.

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "Plain-language draft of what Mesita collects and why — phone, Apple and Google sign-in, profile details, device location, payments, what places and other guests see, and how to get your data or delete your account.",
  alternates: { canonical: "/privacy" },
  // Draft text, not reviewed by a lawyer (legal.tsx banner): keep it out of
  // search results until it is. Drop this line when it is reviewed.
  robots: { index: false },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy policy"
      lede={`What Mesita collects, why it needs it, and what you can do about it. Drafted ${DRAFT_DATE}.`}
    >
      <LegalSection heading="Signing in">
        <p>
          You sign in with your phone number, with Apple or with Google. With
          Apple or Google, that company confirms to us who you are and we
          receive the sign-in details it shares, such as your name and email
          address; we store them to recognise you the next time.
        </p>
        <p>
          With your phone number and a one-time code we text you, the
          number is how we recognise you the next time you sign in, so we store
          it. It is also how the code gets to you: it is sent as an SMS through
          the messaging provider that delivers our sign-in codes.
        </p>
      </LegalSection>

      <LegalSection heading="What you tell us about yourself">
        <p>
          When you set up your account we ask for your first name, your last name,
          your year of birth and your sex. The year of birth is what we check
          against the minimum age of 14.
        </p>
        <p>
          A profile photo and an Instagram handle are optional. Sign-up asks
          for your Instagram and you can skip it. If you choose to show it,
          guests who see you in Social see your photo, first name and handle.
        </p>
        <p>
          Getting a place&apos;s visits card offers the same optional Instagram
          username. It is saved as you type it, nothing is read from Instagram
          to save it, and other Mesita members can see it in Social when your
          profile is Public.
        </p>
        <p>
          When you connect Instagram by sending Mesita&apos;s Instagram account a
          one-time code, Instagram tells us your username and, if you allow it,
          your follower count. We never take your follower list, and Mesita
          never messages anyone first.
        </p>
        <p>
          Your Instagram profile picture is copied to Mesita only if you turn
          that on, and only when you verify your Instagram account by message.
          Turning it off stops future copies; your current picture stays until
          you change it.
        </p>
      </LegalSection>

      <LegalSection heading="What other guests see">
        <p>
          If your profile is Public, other guests can see in Social that you
          viewed, liked or shared a place, with your first name, age and sex. If
          it is Private, they see your likes as &ldquo;A private user&rdquo;,
          with the day and no name, from the next day. They see nothing else you
          do, and you see none of theirs. You choose in the app, in your
          profile. The choice also covers what you did before: going Public puts
          your name on it, and going Private takes it off.
        </p>
        <p>
          Anyone who is not surely 18 by their year of birth, or gave none, is
          always Private and cannot change it. Other guests do not see their
          likes at all.
        </p>
      </LegalSection>

      <LegalSection heading="What a place sees">
        <p>
          If your profile is Public, the people who run a place see when you
          opened or liked its page, with your first name and photo. When your
          Instagram is saved and shown, they also see your handle, as a link to
          it, and your follower count, and they can export the handle in the
          Opens CSV.
        </p>
        <p>
          If your profile is not Public, they see &ldquo;A private user&rdquo;
          and the day, from the next day, and nothing that says it was you.
        </p>
        <p>
          Public or Private, a place sees your name on what you pay, reserve,
          buy or gift there, what you spent and the credit you hold, because it
          needs that to serve you.
        </p>
        <p>
          When you pay at the table, the waiter&apos;s screen shows your first
          name and photo, so they can check you are their guest, and the bill
          you share.
        </p>
        <p>
          If you hold a place&apos;s visits card, from Mesita Rewards, that
          place sees your first name, the first letter of your last name, how
          many visits your card has, and when you got the card, when each visit
          was counted and when a reward was given. Whoever scans your card sees
          your first name and its count. You can leave the card at any time;
          your visits are kept in case you come back. Deleting your account
          deletes your cards and their visits.
        </p>
        <p>
          A phone that scans visits cards keeps a random number in its browser
          and sends it with each scan. It lets the same phone ask again when
          the connection drops, and it shows when one phone alone fills a card.
          It is stored with the visit or the reward it recorded.
        </p>
      </LegalSection>

      <LegalSection heading="Payments">
        <p>
          Cards are handled by Stripe; Mesita never stores your card number. A
          card you save is kept by Stripe, and paying a place ahead shares it
          with that place&apos;s Stripe account to make the charge.
        </p>
        <p>
          We keep a record of what you bought, spent, earned, sent as a gift and
          were refunded at each place, because that record is your credit. If
          you send a gift, the person who takes it sees your first name and photo.
        </p>
      </LegalSection>

      <LegalSection heading="Where you are">
        <p>
          Finding places near you needs your location, so the app asks your
          browser or your phone for it. Your device decides: if you say no, or
          never answer, the app keeps working and simply cannot sort by
          distance. You can take the permission back at any time in your browser
          or phone settings.
        </p>
        <p>
          We use the position to answer the request you just made — what is
          around you, what is close to a search. We do not follow you in the
          background. A location you save in the app is stored with your account
          until you remove it.
        </p>
      </LegalSection>

      <LegalSection heading="What a booking shares">
        <p>
          When you ask Mesita to book a table, the reservation agent phones the
          place and gives it what a booking needs: your name, how many people,
          and the date and time.
        </p>
      </LegalSection>

      <LegalSection heading="Who else is involved">
        <p>
          Mesita does not sell your information. A handful of companies are part
          of making the app work, and what reaches each of them is limited to
          what it does: our hosting and database provider runs the accounts and
          the app&apos;s data, a messaging provider delivers your sign-in code, Apple and Google confirm
          your identity when you sign in with them,
          a voice provider carries the reservation agent&apos;s phone calls, AI
          providers answer what you ask Mesita, Stripe handles payments, and
          public places data is what the catalog of restaurants, cafés, bars and clubs
          is built from.
        </p>
      </LegalSection>

      <LegalSection heading="Getting your data, and getting out">
        <p>
          You can edit or clear most of your profile from inside the app. To ask
          for a copy of your data, write to{" "}
          <a
            href={`mailto:${LEGAL_PRIVACY_EMAIL}`}
            className="text-foreground underline underline-offset-4"
          >
            {LEGAL_PRIVACY_EMAIL}
          </a>
          .
        </p>
        <p>
          Deleting the account is in the app, in Settings, with your data. You
          type DELETE to confirm; the same address above is the way to do it if
          you can no longer sign in.
        </p>
        <p>
          If you never booked, paid or held credit, the account is erased. If
          you did, it is closed: your name, phone number, email, photo, year of birth,
          sex and Instagram are removed and nobody can sign in
          to it, but the records of those bookings and payments stay.
        </p>
      </LegalSection>

      <LegalSection heading="What this draft does not say">
        <p>
          It does not say how long anything is kept. We have not settled that
          yet, and a number written here before it is decided would be a promise
          we could not stand behind. It is one of the things legal review is
          for, and it will be written down here when it exists.
        </p>
      </LegalSection>

      <LegalSection heading="Questions">
        <p>
          Anything on this page:{" "}
          <a
            href={`mailto:${LEGAL_PRIVACY_EMAIL}`}
            className="text-foreground underline underline-offset-4"
          >
            {LEGAL_PRIVACY_EMAIL}
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
