import type { Metadata } from "next";
import {
  DRAFT_DATE,
  LEGAL_SUPPORT_EMAIL,
  LegalPage,
  LegalSection,
} from "@/components/landing/legal";

// /terms — server component, no client state (MESITA-1888).
//
// Every statement below describes behaviour that exists in this repo today:
// phone + one-time-code, Apple and Google sign-in, the age floor of 14, the reservation agent
// booking on your behalf, prepayments and credits on the place's own Stripe
// account (MESITA-4918), suspension (MESITA-4899) and account deletion from
// Settings. Nothing here promises a
// timeframe, names a regulator, or grants a right the code does not already
// implement — see the draft banner.

export const metadata: Metadata = {
  title: "Terms of use",
  description:
    "Plain-language draft of the terms for using Mesita — who can sign up, what an account is, how places and bookings work, and how to close your account.",
  alternates: { canonical: "/terms" },
  // Draft text, not reviewed by a lawyer (legal.tsx banner): keep it out of
  // search results until it is. Drop this line when it is reviewed.
  robots: { index: false },
};

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms of use"
      lede={`How Mesita works and what we ask of you. Drafted ${DRAFT_DATE}.`}
    >
      <LegalSection heading="What Mesita is">
        <p>
          Mesita is an app for going out. It lists restaurants, cafés, bars and clubs,
          helps you find one, and books a table for you: Mesita&apos;s
          reservation agent phones the place on your behalf and tells you how it
          went. At places that turn it on, you can also pay ahead and pay your
          bill with credit.
        </p>
        <p>
          Mesita is live and keeps changing: what you can do today may change
          from one release to the next.
        </p>
      </LegalSection>

      <LegalSection heading="Who can sign up">
        <p>
          You must be 14 or older to have a Mesita account. We ask for your year
          of birth when you sign up and check it, and the server checks it
          again, so an account for someone under 14 will not be created.
        </p>
      </LegalSection>

      <LegalSection heading="Your account">
        <p>
          You sign in with your phone number, with Apple or with Google. With
          your phone number, we text you a one-time code and you type it back —
          there is no password. That means whoever can read the codes sent to
          your number can get into your account, so keep your phone and your
          number under your control and tell us if either changes hands. With
          Apple or Google, whoever can get into that Apple or Google account can
          get into your Mesita account, so keep it safe too.
        </p>
        <p>
          An account is yours personally. Use your own phone number and give us
          information that is actually true — your bookings are made in your
          name.
        </p>
      </LegalSection>

      <LegalSection heading="The places you see">
        <p>
          Mesita builds its list of places from public information, and adds
          detail on top of it. A place appearing in Mesita does not mean it has
          signed up with us or agreed to anything.
        </p>
        <p>
          The place itself decides what it serves, what it charges, whether it
          honours a booking and how it treats you when you walk in. Mesita is
          how you found it and how you booked it; it is not the one seating you.
        </p>
      </LegalSection>

      <LegalSection heading="Paying ahead and credits">
        <p>
          The place sells you the credits, not Mesita. Your payment is charged
          on that place&apos;s own Stripe account, and Mesita does not hold it. You get
          what you paid as credit you can use right away, plus the bonus shown
          before you pay, which arrives 3 hours later, or 1 hour later when a
          place accepts your bid. At a place the app marks as in test mode, card payments are tests and no real money moves.
        </p>
        <p>
          <strong className="text-foreground">
            Credit is the place&apos;s debt to you, not Mesita&apos;s. The place
            must honor it at its full value. Mesita does not owe it, does not
            guarantee it and does not pay it in the place&apos;s stead, also if
            the place closes.
          </strong>{" "}
          Mesita answers for its own work: the app and a true record of your
          credit. None of this takes away the rights the law gives you as a
          consumer.
        </p>
        <p>
          Credit spends only at that place,
          does not expire, is not money you can withdraw, and can be sent to
          someone else as a gift. A refund you get appears in the app, in
          Settings. If you think you are owed one, write to us or to the place.
        </p>
        <p>
          At the table, you show a QR code, the waiter sends the bill, and it
          closes when both of you confirm it. Read the amount before you
          confirm. Credit you hold at the place pays the bill first.
        </p>
        <p>
          You can also buy a place Premier, which makes it more visible and is
          always marked &quot;Premier&quot;, which means it is a paid placement.
          Plans renew until you stop them.
        </p>
      </LegalSection>

      <LegalSection heading="What we ask of you">
        <p>
          Do not sign in as someone else, do not book tables you do not mean to
          keep, and do not try to break, overload or take apart the service. Do
          not use Mesita to harass anyone, a place included. Do not show
          someone else&apos;s QR code, or confirm a bill you did not pay.
        </p>
      </LegalSection>

      <LegalSection heading="Ending it">
        <p>
          You can delete your account from the app at any time, in Settings,
          with your data. You type DELETE to confirm, and the account is
          closed. Any plan you pay for stops first. Use your credit before you
          delete: it cannot be used from a closed account. Someone who runs a
          place on Mesita has to hand it over before deleting.
        </p>
        <p>
          We can close an account that is being used to break these terms, or to
          harm another person, a place or the service.
        </p>
      </LegalSection>

      <LegalSection heading="Changes and questions">
        <p>
          These terms are a draft, and they will change — first when a lawyer
          reviews them, and afterwards as the product does. The date at the top
          of the page is the date of the version you are reading.
        </p>
        <p>
          Questions go to{" "}
          <a
            href={`mailto:${LEGAL_SUPPORT_EMAIL}`}
            className="text-foreground underline underline-offset-4"
          >
            {LEGAL_SUPPORT_EMAIL}
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
