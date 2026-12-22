import type { Faq } from "@/components/admin-ui";
import type { BidRules } from "./actions";

// Bids' FAQs (MESITA-7662). Every number is the server's (`rules` of
// admin-bids-list); a number it did not send is left out, never typed here.

const qa = (q: string, a: string): Faq => ({ q, a: <p>{a}</p> });

const hours = (sec: number) => {
  const h = sec / 3600;
  return `${h} ${h === 1 ? "hour" : "hours"}`;
};

export function bidsFaqs(rules: BidRules | null): readonly Faq[] {
  const life = rules?.life_min ? `${rules.life_min} minutes` : "a set time";
  const fee = rules ? `${rules.fee_bps / 100}% of what the guest pays` : "A share of what the guest pays";
  const bonus = rules ? `${hours(rules.bonus_after_sec)} after the place accepts` : "some time after the place accepts";
  return [
    qa("What is a bid?", "A guest offers to prepay credit at the places they pick. It comes in two sizes, Small Bid and Big Bid, each with a fixed bonus. The row shows both."),
    qa("Who gets it?", `Every place it was sent to has ${life} and two buttons, Not now and Accept. The first to accept wins; the others read No answer.`),
    qa("When is the guest charged?", "Only when a place accepts. A bid that ends or is cancelled never charges the guest."),
    qa("What is the Mesita fee?", `${fee}, as stored on the purchase. Not collected means the charge did not carry it, so Mesita did not receive it.`),
    qa("When does the bonus land?", `What the guest paid is credit at once. The bonus is released ${bonus}.`),
    qa("What do Ended and Failed mean?", "Ended: no place accepted in time. Failed: a place accepted and the guest's card was declined. Neither charged the guest."),
  ];
}
