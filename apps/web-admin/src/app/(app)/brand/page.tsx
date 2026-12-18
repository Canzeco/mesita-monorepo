import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { ActionColoursSection, GradientsSection, MesitaPinkSection, StatusColoursSection } from "./BrandColourSections";
import { BetaTagSection, LockupsSection, MarkAndWordmarkSection } from "./BrandLogoSections";
import { TypeScaleSection, TypographySection } from "./BrandTypeSections";
import { LogoMisuseSection, RulesSection, VoiceSection } from "./BrandUsageSections";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// The live brand reference, and the guidelines page every design-pass session
// reads first. Everything here renders from the SAME tokens and components the
// products use — the swatches are the shipped ramp and the generated
// --action-*, --status-* and --type-* tokens, the logos and the Beta tag are
// the shipped components, the status boxes are the kit's StatusChip over the
// ticket catalog, the Spanglish words are assets/i18n/glossary.json — so this
// page cannot quietly disagree with what ships. No colour, size or font is
// typed here: each reads a token by the name brand-data.ts gives it. Authored
// source: assets/brand/brand.json; the guide in prose is docs/brand/.
// Both regenerate via `deno task sync-brand`.

export const metadata = { title: "Brand · Mesita Admin" };

export default function BrandPage() {
  return (
    <ConfigPageLayout
        title="Brand"
        description="The Mesita brand as it actually ships, and the reference every design pass reads first. Every swatch, size and logo on this page is rendered from the generated tokens and components, so if this page looks wrong, the product looks wrong. Edit assets/brand/brand.json, then run `deno task sync-brand`."
    >

      <LockupsSection />
      <MarkAndWordmarkSection />
      <BetaTagSection />
      <MesitaPinkSection />
      <ActionColoursSection />
      <StatusColoursSection />
      <GradientsSection />
      <TypographySection />
      <TypeScaleSection />
      <RulesSection />
      <LogoMisuseSection />
      <VoiceSection />
      <FaqCard folded items={PAGE_FAQS.brand} />
    </ConfigPageLayout>
  );
}
