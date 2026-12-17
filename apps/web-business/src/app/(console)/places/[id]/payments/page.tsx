import { CommercePage } from "./CommercePage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Commerce" };

/** Commerce with no sub-page named: the menu's row, Stripe's way back and
 *  every older link. ./CommercePage picks the one the place needs now. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stripe?: string }> }) {
  const [{ id }, { stripe }] = await Promise.all([params, searchParams]);
  return <CommercePage id={id} stripe={stripe} />;
}
