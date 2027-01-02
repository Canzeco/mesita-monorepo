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
    qa("What does the one state mean?", "Each place reads one word, the strongest first: Deleted, Closed, New, Hidden, Build running, Live. Live means guests can see it. They are the words Mesita Business uses on the place's Admin page."),
    qa("How many places can one run take?", "250. With more in the box, each run takes the next 250."),
    qa("When are the Mesita Families picked?", "On Create, and again on Rebuild, from the rules on Settings › Places. Fast Update and Deep Update never change them."),
  ],
  single: [
    qa("What is on this list?", "Every place Mesita holds, by name. A name opens the place in Mesita Business, on its Admin tab."),
    qa("What does the search look at?", "This list only: the name, the address, the state and the Google Place ID. It never asks Google."),
    qa("How do I add or rebuild a place?", "On Multiple Places, which finds places on Google and runs Create, the updates and Rebuild."),
    qa("Where are all of a place's states?", "On its Admin tab in Mesita Business. This table shows only the one state it is in."),
  ],
  partnerAccounts: [
    qa("What is a Partner account?", "What lets a place accept prepayments on Mesita: its signed Partner agreement, its Prepaid capacity, and the prepaid balance guests hold there."),
    qa("What do the states mean?", "Setting up: the place does not accept prepayments yet, so it is not a Mesita Partner yet. Selling: guests can prepay there. Paused: they could, and something stops it now. Payment due: the account ended and the place owes what its guests held. In collection: it did not pay, and Mesita gave the case to an agency or a law firm. Payment clearing: it paid, and Stripe has not released the money. Settled: it owes nothing."),
    qa("What do the Stripe states mean?", "Onboarding: the owner has not finished Stripe's sign-up. In review: Stripe is checking it. Connected: it works. Action needed: it works, but Stripe asks for more. Payouts paused: it charges cards, but Stripe is not paying out. Restricted: Stripe stopped it. New owner: the place changed hands and the new owner has not confirmed the account. It is what Stripe last told Mesita."),
    qa("Which places come first?", "The ones that need someone: paused, owing, or with something to fix in Stripe."),
    qa("How many accounts can a place have?", "One open at a time. When one ends it stays in the place's row, under Earlier accounts, and Mesita may open another."),
    qa("Can I change one here?", "No. Approving, ending or opening one happens on Revisions › Approvals. The owner fixes Stripe in Mesita Business, under Payments."),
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
  translation: [
    qa("What is on this page?", "Every text these apps show, by the part of the app it is in. Change one, press Save, and the app shows it the next time it loads. No release is needed."),
    qa("Where are the place page's texts?", "On App, for every app. They all show the same place page, so its texts are changed once."),
    qa("Why does Wallet have so few texts?", "Mesita Wallet shows Mesita App's texts, so a change on App reaches both. Its page holds only the sentences it says its own way, such as the ones with its name."),
    qa("What does Translate do?", "It writes a Spanish draft with AI. Nothing is saved until you read it and press Save."),
    qa("What does English changed mean?", "The English was edited after the Spanish was written. Translate it again, or press Keep if the Spanish still fits."),
    qa("Why do some words stay in English?", "Mesita keeps its own words in English in every language: the menu, the main buttons, product names and ticket statuses. A translation that changes one is refused."),
    qa("What are the parts in brackets?", "Blanks the app fills in, like {{time}} or {amount}. Keep each one exactly as it is."),
    qa("What does Reset do?", "It gives back the text the app shipped with."),
  ],
  verifications: [
    qa("Who is waiting here?", "People who say they run a place and have not been confirmed, oldest first. The newest 50 already approved or rejected come after them."),
    qa("How do I decide?", "Write to them on WhatsApp, then press Review: it opens the place in Mesita Business, where you approve, or reject with a note."),
    qa("What if the place already has an owner?", "Approving asks that owner to let the person in. They get no access until the owner accepts."),
  ],
  commerce: [
    qa("What is Prepaid capacity?", "The most prepaid balance a place's guests can hold at one moment. It frees up as they spend it."),
    qa("When does a limit go live?", "When you approved it and the place's Stripe account takes payments, whichever is last. The amount is converted to the place's currency at that day's rate."),
    qa("Can a limit go down?", "No. It only grows while the Partner account is open. To slow a place down, switch its sales off under All places."),
    qa("What happens when I reject a request?", "The place reads your reason and can ask again. The limit it already has stays."),
    qa("What does Manage do under All places?", "Mesita's own switches over a place's vouchers and Pay Bill: off stops new sales whatever the owner set, and credit already sold stays good. Close place and the statement of what it owes are there too."),
    qa("What is Grant capacity?", "It adds any amount, live at once, for what a request does not cover. It never changes the place's fee."),
    qa("What is Closures for?", "Places guests or Google report as closed. Call the place before you close it: a report alone changes nothing."),
    qa("What is Signals for?", "Places with a Partner account that guests reported closed or refusing their credit, or that Google calls closed. A signal changes nothing: call the place, then stop its voucher sales or dismiss the reports with a note."),
    qa("Does ending the Partner account close the place?", "No. They end apart: a place whose Partner account ended stays on Mesita with its profile, Premier and reservations, and closing a place leaves its Partner account open."),
  ],
  // Added to `commerce` only while the Special door is on (MESITA-7725).
  commerceSpecial: [
    qa("Why are there two lists under Requests?", "While Special vouchers are on, a place asks for Prepaid capacity (how much credit its guests can hold at once) and Growth capacity (how much Mesita can pay it ahead) apart. Each list decides only its own: approving one never moves the other. The Growth capacity list shows the voucher credit the place sold lately, to size the limit against."),
    qa("What is an advance?", "A payment Mesita made to a place by bank, for credit the place then sells as Special vouchers. Paid is what Mesita paid; face is the credit the place may sell for it. Record an advance stores a payment already made: it moves no money, and it needs live Growth capacity with room for the face."),
    qa("What do Pause and Close do to an advance?", "Pause stops its sales until you resume it. Close is final: Mesita gives up the face that was not sold, and the place owes nothing for it. Credit already sold stays the guests' either way."),
    qa("What does Settle do?", "It stores that Mesita returned by bank the part of its share it owed a place after a refund or a lost dispute. It moves no money and cannot be undone."),
  ],
  reports: [
    qa("What arrives here?", "What consumers and places tell Mesita is wrong, and the messages visitors send from Contact on mesita.ai, newest first. A report alone changes nothing."),
    qa("Who can report a consumer?", "A place, from its Customers. Older reports can also come from another consumer, from when the app had Social. Each row says who."),
    qa("What do I do with a report?", "Look into it and act where it belongs. A report stays in the list."),
  ],
  logs: [
    qa("What is on this page?", "The raw feed of what happened. It is off the menu for now."),
    qa("How far back does it go?", "The raw lines cover the last day. Older history is on Tickets."),
  ],
  tickets: [
    qa("What is on this page?", "What happened at every place, one list at a time: opens, likes, visits, reservations, vouchers, gifts and payouts. A place's own lists are on Activity in Mesita Business."),
    qa("What is a visit?", "A bill a guest paid through Mesita, or one that ended unpaid. A guest who only walked in is not here."),
    qa("Which reservations are here?", "Only the ones made through Mesita, with the calls the agent made. A table booked by phone or in another system is not visible to us."),
    qa("Where do I fix a stuck payment or pay a refund?", "A refund, on Revisions › Refunds. A stuck payment, on the Issues page, which is off the menu: open admin.mesita.ai/issues."),
    qa("Where do payouts come from?", "Stripe, read live: the money it sends to each place's bank."),
  ],
  issues: [
    qa("What arrives here?", "What only a person can put right: payments that got stuck, disputes, reservations whose call died, and places with a broken Google ID."),
    qa("What are Money issues?", "Payments that got stuck or failed, and what the nightly money check found. Fix them here, never in the database."),
  ],
  refunds: [
    qa("How does a refund get here?", "A place ends its Partner account, and the credit its consumers hold there locks. Each of them gets a Refund ticket in the app. The refund shows here once the place paid all it owes and the consumer added a bank account."),
    qa("Do I approve the place's payment?", "No. The place pays what it owes by card, and its account settles by itself when the money arrives."),
    qa("What do I do here?", "Press Pay. Stripe sends the money to the consumer's bank account, and once sent it can't be taken back."),
    qa("Why is someone missing?", "Their place still owes money, or they have not added a bank account. They see which on their ticket."),
  ],
  sales: [
    qa("What is this list?", "Every entry that moved a balance in Stripe: charges, fees, refunds and payouts, on Mesita's own Stripe account and on each place's. It is read from Stripe when the page opens; Mesita keeps no copy."),
    qa("Whose money is each row?", "Account says it. Mesita is Mesita's money. A place's name is that place's money: a voucher or a bill is charged on the place's own account, and Mesita's fee for it is a row of Mesita's."),
    qa("What are Fee and Net?", "Fee is what left the entry on the way: Stripe's fee and, on a place's charge, Mesita's. Net is what reached the balance."),
    qa("What does Pending mean?", "The money is on its way. Available means it can be paid out."),
    qa("How do I search or export?", "In Stripe: press Open Stripe."),
  ],
  trends: [
    qa("What does this page show?", "Vouchers sold each week, the Pay Bill offer, places added per week, and where people stop on the way to adding or upgrading a place."),
    qa("Where is every single voucher?", "On Tickets › Vouchers. Open one to see its ticket, with Stripe's fee and Mesita's net."),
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
