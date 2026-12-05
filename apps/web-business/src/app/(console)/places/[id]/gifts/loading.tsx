import { CreditListBones } from "../vouchers/CreditListBones";

// Gifts' bones (MESITA-5787): nine Analytics cells (seven counts, two
// amounts), then the table of From and its five columns.
export default function Loading() {
  return <CreditListBones label="Gifts" counts={7} wides={2} columns={5} />;
}
