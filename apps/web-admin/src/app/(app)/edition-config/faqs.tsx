import type { Faq } from "@/components/admin-ui";

// Edition's FAQs (MESITA-6908). Answers explain how a setting works and never
// restate its value.
export const EDITION_FAQS: readonly Faq[] = [
  {
    q: "What is Edition?",
    a: (
      <p>
        Creation is how a place is made. Updation is what refreshes by itself. Edition is what a person changes by
        hand: an owner editing their place in Business, and a guest editing their own profile. This page holds the
        rules those edits must pass.
      </p>
    ),
  },
  {
    q: "Which edits are checked?",
    a: (
      <p>
        OpenAI checks a hand edit before it is saved. Photos: every photo a place uploads from Business, on the web and on the phone (the gallery and the profile
        picture, which is picked from the gallery), a guest&apos;s profile photo, and the picture copied when a guest
        taps “Use my Instagram photo”. Text: a place&apos;s Presentation and menu names, and a guest&apos;s first
        and last name. A menu is a link, not an upload, so there is no menu image to check.
      </p>
    ),
  },
  {
    q: "What is never checked?",
    a: (
      <p>
        Anything Mesita fetches by itself: the photos and text Create, Enrich, Fast Update and Deep Update bring from
        Google and a place&apos;s networks, and the Instagram picture copied when a guest proves their account by
        message. Tags and families are picked from Mesita&apos;s own lists, so they are not checked either.
      </p>
    ),
  },
  {
    q: "What does the person see when an edit is refused?",
    a: (
      <p>
        One plain line, in their language: “This photo can&apos;t be used. Try another one.” or “This text can&apos;t
        be used. Change it and try again.” They are not told which kind it was. Nothing is stored or saved.
      </p>
    ),
  },
  {
    q: "What do the hand-edit limits do?",
    a: <p>A save over one of them is refused.</p>,
  },
  {
    q: "What happens when OpenAI is down?",
    a: (
      <p>
        The edit is refused and the person is asked to try again. An unchecked photo or text is never let through.
        Turning a check off lets edits through unchecked until it is back.
      </p>
    ),
  },
  {
    q: "Does the check cost anything?",
    a: <p>No. OpenAI does not charge for its moderation endpoint. It adds about a second to an upload or a save.</p>,
  },
  {
    q: "Why are photos judged for only some kinds?",
    a: (
      <p>
        OpenAI judges a photo for sexual content, violence and self-harm. Harassment, hate, illicit acts and sexual
        content involving minors it judges on text only. A sexual photo of anyone is caught by Sexual content.
      </p>
    ),
  },
  {
    q: "When does a change here apply?",
    a: (
      <p>
        From the next upload or save. Photos and text already on Mesita are not checked again, and a place that holds
        more tags, families or photos than a lowered cap keeps them until it next saves that field.
      </p>
    ),
  },
];
