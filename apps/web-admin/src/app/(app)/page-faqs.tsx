import type { Faq } from "@/components/admin-ui";

// FAQs for the pages that are not Settings pages (MESITA-7374, Pato,
// 2026-12-18: "all pages in admin must have FAQs"). The Settings pages keep
// their own `faqs.tsx`. Each page ends with the folded FAQs row; answers are
// short and say what the page does, never how the code does it.

const qa = (q: string, a: string): Faq => ({ q, a: <p>{a}</p> });

export const PAGE_FAQS = {
  multiple: [
    qa("What is this page for?", "Working on many places at once. Pick places in the list, then use the bar at the foot of the screen: it holds only the actions those places can take."),
    qa("What does the one state mean?", "Each place reads one word, the strongest first: Deleted, Closed, Building, Disabled, Rebuilding, Live. Live means guests can see it."),
    qa("How do I add places Mesita does not have?", "Open Add from Google. Search Google or paste Google Place IDs; what they find joins the top of the same list, ready to pick and create."),
    qa("Why can't I pick a place?", "Every action goes by Google Place ID. A place without one cannot be picked."),
    qa("What does Re-pick families do?", "It picks the Mesita Families again for every place, from the rules on Settings › Places."),
  ],
  single: [
    qa("What is this page for?", "Finding one place and opening it. The place opens in Mesita Business, on its Admin tab."),
    qa("What does a search look at?", "A name asks Google only. Mesita marks which results it already holds. A Google Place ID opens the place, or offers to create it."),
    qa("What do Create and Rebuild do?", "Create builds a place Mesita does not have. Rebuild runs the whole build again on one it has; it costs money, so it asks first."),
    qa("Where are all of a place's states?", "On its Admin tab in Mesita Business. This table shows the one state it is in and what it has."),
  ],
  commerces: [
    qa("What is a Commerce account?", "What lets a place sell credit on Mesita: its signed agreement, its credit lines, and the credit guests hold there. The place itself is never replaced; its Commerce account can be."),
    qa("How many can a place have?", "One open at a time. When one ends it stays here as history, and the place may open another."),
    qa("Can I change one here?", "No. This page only lists them. Approving, ending or opening one happens under Revisions."),
  ],
  consumers: [
    qa("Who is on this list?", "Every guest, newest first. A guest who closed their account stays, marked Closed."),
    qa("Can I edit a guest?", "No. Guests change their own account in the app. Deleting one is on Objects › Database."),
    qa("What is Signs in with?", "How the account signs in: Apple, Google, Phone or Email."),
  ],
  managers: [
    qa("Who is on this list?", "Everyone who runs a place in Mesita Business, with each place, their role, how they proved it and since when. People who lost access are left out."),
    qa("How does someone get here?", "They claim a place in Mesita Business and are approved on Revisions › Verifications, or prove it by a phone call code."),
    qa("Where do I remove someone?", "Open the place: its name leads to Mesita Business, where the team is managed."),
  ],
  admins: [
    qa("Who can use this console?", "Only the people on this list, signing in with Google. Everyone on it can operate the whole console."),
    qa("Does the person need an account first?", "No. Add the email; the first Google sign-in with it takes the seat."),
    qa("What can't be removed?", "Your own access, and the last admin."),
  ],
  database: [
    qa("What is this page for?", "Resetting the whole live backend. It asks you to type RESET, then asks again."),
    qa("Can a reset be undone?", "No. It wipes operational data. The settings on the Settings pages and the admin list stay."),
    qa("What if a reset stops halfway?", "The page offers Finish clearing files. Press that; do not reset again."),
  ],
  etcetera: [
    qa("What is this page for?", "Settings with no page of their own: the limits, the features that are switched on, and the legal lines at checkout."),
    qa("What is a limit?", "How often an action may happen inside its window. Past the number the app refuses the action."),
    qa("When does a new number apply?", "From the next action. Switching a limit off stops it refusing anything."),
    qa("Can I switch a feature here?", "No. Features are read-only here; each one changes by a database migration."),
    qa("Who reads the checkout copy?", "Guests at checkout and on their ticket, and owners in Mesita Business. A saved line is the one shown from the next read."),
  ],
  verifications: [
    qa("Who is waiting here?", "People who say they run a place and have not been confirmed, oldest first."),
    qa("How do I decide?", "Write to them on WhatsApp, then open the place to approve or reject with a note."),
    qa("What if the place already has an owner?", "Approving makes the new person an editor, not a second owner."),
  ],
  commerce: [
    qa("What is a credit line?", "The most credit a place may owe its guests through that line. A place's limit is the sum of its live lines."),
    qa("When does a line go live?", "Once you approve it and the owner accepts it. Its amount is fixed in the place's currency that day."),
    qa("What does ending a line do?", "The limit drops at once. Credit guests already hold stays theirs."),
    qa("What is Closures for?", "Places guests or Google report as closed. Call the place before you close it: a report alone changes nothing."),
  ],
  reports: [
    qa("What arrives here?", "What guests and places tell Mesita is wrong, newest first."),
    qa("How is a report closed?", "Look into it, then resolve it with a note. The note stays with the report."),
  ],
  logs: [
    qa("What is on this page?", "First what needs a person, then the feed of what happened."),
    qa("How far back does it go?", "The raw lines cover the last day. Older money and reservation history is on Tickets and Reservations."),
  ],
  tickets: [
    qa("What is a ticket?", "The record of one payment: a voucher bought, a bill paid, a place added."),
    qa("What are Money issues?", "Payments that got stuck or failed, and what the nightly money check found. Fix them here, never in the database."),
    qa("Where are refunds?", "On the Refunds tab."),
  ],
  reservations: [
    qa("What is on this page?", "Every reservation ticket, newest first, with the calls the agent made for it. It is read-only."),
    qa("Are test reservations shown?", "Yes, flagged as tests. They never count against a guest's monthly limit."),
    qa("Where do I change how the agent calls?", "On Settings › Reservations."),
  ],
  cost: [
    qa("What does this page show?", "What a place costs to build and keep fresh, and what a reservation call costs."),
    qa("Fixed or variable?", "Fixed is paid once per place. Variable is paid again as more different people open the place."),
    qa("Can I change the numbers here?", "No. The schedule is on Settings › Places; the prices are the vendors'."),
  ],
  ping: [
    qa("What does a probe check?", "Whether the key is set, whether the vendor still accepts it, and what is left on the balance."),
    qa("Does a probe cost money?", "Each one makes a real call to the vendor, the smallest it offers."),
  ],
  account: [
    qa("What is this page?", "The Google account you are signed in with, and Sign out."),
    qa("How do I get access for someone else?", "Add their email on Objects › Admins."),
  ],
  brand: [
    qa("Where does this page come from?", "From the brand file. Every colour, size and logo here is drawn from the same generated tokens the apps use."),
    qa("How do I change the brand?", "Edit the brand file and run the sync task. Never edit the generated files."),
  ],
} satisfies Record<string, readonly Faq[]>;
