import type { Faq } from "@/components/admin-ui";

// FAQs for the pages that are not Settings pages (MESITA-7374, Pato,
// 2026-12-18: "all pages in admin must have FAQs"). The Settings pages keep
// their own `faqs.tsx`. They are the page's last card (MESITA-7448); answers are
// short and say what the page does, never how the code does it.

const qa = (q: string, a: string): Faq => ({ q, a: <p>{a}</p> });

export const PAGE_FAQS = {
  multiple: [
    qa("What is this page for?", "Working on many places at once. Fill Actions with Google Place IDs, then press what to do with those places."),
    qa("How do places get into Actions?", "Three ways: a Google search adds what it finds, Select all adds every place on Mesita, or you paste or upload the IDs yourself."),
    qa("What does the one state mean?", "Each place reads one word, the strongest first: Deleted, Closed, Building, Disabled, Rebuilding, Live. Live means guests can see it."),
    qa("How many places can one run take?", "250. With more in the box, each run takes the next 250."),
    qa("What does Re-pick families do?", "It picks the Mesita Families again for every place, from the rules on Settings › Places."),
  ],
  single: [
    qa("What is on this list?", "Every place Mesita holds, by name. A name opens the place in Mesita Business, on its Admin tab."),
    qa("What does the search look at?", "This list only: the name, the address, the state and the Google Place ID. It never asks Google."),
    qa("How do I add or rebuild a place?", "On Multiple Places, which finds places on Google and runs Create, the updates and Rebuild."),
    qa("Where are all of a place's states?", "On its Admin tab in Mesita Business. This table shows only the one state it is in."),
  ],
  commerces: [
    qa("What is a Commerce account?", "What lets a place sell prepaid balance on Mesita: its accepted terms, its balance limit, and the prepaid balance guests hold there. The place itself is never replaced; its Commerce account can be."),
    qa("How many can a place have?", "One open at a time. When one ends it stays here as history, and the place may open another."),
    qa("Can I change one here?", "No. This page only lists them. Approving, ending or opening one happens under Revisions."),
  ],
  consumers: [
    qa("Who is on this list?", "Every guest, newest first. A guest who closed their account stays, marked Closed."),
    qa("Can I edit a guest?", "No. Guests change their own account in the app. Deleting one is on Objects › Database."),
    qa("What is Signs in with?", "How the account signs in: Apple, Google, Phone or Email."),
  ],
  managers: [
    qa("Who is on this list?", "Everyone who runs a place in Mesita Business, one row per place, with their role, how they proved it and since when. People who lost access are left out."),
    qa("How does someone get here?", "They claim a place in Mesita Business and are approved on Revisions › Verifications, or prove it by a phone call code."),
    qa("Where do I remove someone?", "Open the place: its name leads to Mesita Business, where the team is managed."),
  ],
  organizations: [
    qa("What is an organization?", "A business's name over the places one owner runs, with one team for all of them. It holds no money: each place keeps its own Commerce account. Guests never see it."),
    qa("Two have the same name. Which is which?", "Read the owner's email and the places."),
    qa("Who makes one?", "The owner, by naming their business in Mesita Business. None is ever made by itself."),
    qa("The owner can't be reached. What do I do?", "Open it, find the person who should own it in its team, and press Make owner. From staff it happens at once, and places that sell balance pause until the new owner signs."),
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
  translation: [
    qa("What is on this page?", "Every text these apps show, by the part of the app it is in. Change one, press Save, and the app shows it the next time it loads. No release is needed."),
    qa("What does Translate do?", "It writes a Spanish draft with AI. Nothing is saved until you read it and press Save."),
    qa("What does English changed mean?", "The English was edited after the Spanish was written. Translate it again, or press Keep if the Spanish still fits."),
    qa("Why do some words stay in English?", "Mesita keeps its own words in English in every language: the menu, the main buttons, product names and ticket statuses. A translation that changes one is refused."),
    qa("What are the parts in brackets?", "Blanks the app fills in, like {{time}} or {amount}. Keep each one exactly as it is."),
    qa("What does Reset do?", "It gives back the text the app shipped with."),
  ],
  verifications: [
    qa("Who is waiting here?", "People who say they run a place and have not been confirmed, oldest first."),
    qa("How do I decide?", "Write to them on WhatsApp, then open the place to approve or reject with a note."),
    qa("What if the place already has an owner?", "Approving asks that owner to let the person in. They get no access until the owner accepts."),
  ],
  commerce: [
    qa("What is a balance limit?", "The most prepaid balance a place's guests can hold at one moment. It frees up as they spend it."),
    qa("When does a limit go live?", "When you approved it and the place's Stripe account takes payments, whichever is last. The amount is converted to the place's currency at that day's rate."),
    qa("Can a limit go down?", "No. It only grows while the Commerce account is open. To slow a place down, switch its sales off under All places."),
    qa("What happens when I reject a request?", "The place reads your reason and can ask again. The limit it already has stays."),
    qa("What is Closures for?", "Places guests or Google report as closed. Call the place before you close it: a report alone changes nothing."),
  ],
  reports: [
    qa("What arrives here?", "What guests and places tell Mesita is wrong, newest first, and the messages visitors send from Contact on mesita.ai."),
    qa("How is a report closed?", "Look into it, then resolve it with a note. The note stays with the report."),
  ],
  logs: [
    qa("What is on this page?", "The raw feed of what happened. It is off the menu for now."),
    qa("How far back does it go?", "The raw lines cover the last day. Older history is on Tickets."),
  ],
  tickets: [
    qa("What is on this page?", "What happened at every place, one list at a time: views, likes, visits, reservations, vouchers, gifts and payouts. A place's own lists are on Activity in Mesita Business."),
    qa("What is a visit?", "A bill a guest paid through Mesita, or one that ended unpaid. A guest who only walked in is not here."),
    qa("Which reservations are here?", "Only the ones made through Mesita, with the calls the agent made. A table booked by phone or in another system is not visible to us."),
    qa("Where do I fix a stuck payment or pay a refund?", "On the Issues page. It is off the menu: open admin.mesita.ai/issues."),
    qa("Where do payouts come from?", "Stripe, read live: the money it sends to each place's bank."),
  ],
  issues: [
    qa("What arrives here?", "What only a person can put right: payments that got stuck, disputes, reservations whose call died, and places with a broken Google ID."),
    qa("What are Money issues?", "Payments that got stuck or failed, and what the nightly money check found. Fix them here, never in the database."),
    qa("What is the Refunds tab?", "Credit locked when a restaurant's Commerce account ended, paid to each guest's bank account."),
  ],
  sales: [
    qa("What does this page show?", "Vouchers sold each week, the Pay Bill offer, places added per week, and where people stop on the way to adding or upgrading a place."),
    qa("Where is every single voucher?", "On Tickets › Vouchers. Open one there to see its ticket here, with Stripe's fee and Mesita's net."),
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
