import { ProductCatalog } from "./ProductCatalog";

export const metadata = { title: "All" };

// Every Mesita Suite product, current and coming (MESITA-3238). The list and
// its words are ProductCatalog's, which reads the console's language
// (MESITA-5807); the page reads nothing from the server.
export default async function AllPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductCatalog placeId={id} />;
}
