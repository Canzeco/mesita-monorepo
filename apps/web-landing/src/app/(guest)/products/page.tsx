import { ProductsPage } from "@/components/guest/products/ProductsPage";
import { titledMetadata } from "@/lib/request-language";

// /products (MESITA-8156): Mesita App, Guide, Wallet, Business and Capital.
// /business-portal and /consumer-app land on its sections (next.config.ts,
// app/consumer-app/route.ts).

export const generateMetadata = titledMetadata("products", {
  alternates: { canonical: "/products" },
});

export default function ProductsRoute() {
  return <ProductsPage />;
}
