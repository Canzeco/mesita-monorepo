import { CreditListBones } from "./CreditListBones";
import { word } from "@/i18n/word";

// Vouchers' bones (MESITA-5787): eight Analytics cells (five counts, three
// amounts), then the table of Guest and its seven columns.
export default function Loading() {
  return <CreditListBones label={word("tabs.label.prepayments")} counts={5} wides={3} columns={7} />;
}
