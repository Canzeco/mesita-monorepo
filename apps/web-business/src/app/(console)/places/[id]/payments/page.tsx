import { CommercePage } from "./CommercePage";
import { word } from "@/i18n/word";
import { requireCapability } from "@/lib/identity";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.commerce"); } };

/** Commerce with no sub-page named: the menu's row, Stripe's way back and
 *  every older link. ./CommercePage picks the one the place needs now. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stripe?: string }> }) {
  const [{ id }, { stripe }] = await Promise.all([params, searchParams]);
  // MESITA-7700: with the capability off this address is a 404, like any unknown one.
  await requireCapability("payments");
  return <CommercePage id={id} stripe={stripe} />;
}
