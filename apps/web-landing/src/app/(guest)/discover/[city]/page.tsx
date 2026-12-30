import {
  CityGuidePage,
  cityMetadata,
} from "@/components/guest/search/GuidePage";

// THE GUIDE OF ONE CITY (MESITA-8167): GuidePage.tsx.
export const dynamic = "force-dynamic";

export const generateMetadata = cityMetadata(false);

export default CityGuidePage;
