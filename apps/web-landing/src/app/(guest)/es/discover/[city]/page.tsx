import {
  CityGuidePage,
  cityMetadata,
} from "@/components/guest/search/GuidePage";

// THE GUIDE OF ONE CITY, IN SPANISH (MESITA-8167): GuidePage.tsx.
export const dynamic = "force-dynamic";

export const generateMetadata = cityMetadata(true);

export default CityGuidePage;
