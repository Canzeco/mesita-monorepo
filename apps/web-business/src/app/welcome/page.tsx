import { redirect } from "next/navigation";
import { Outfit } from "next/font/google";
import { NameOrganization } from "@/components/organization/NameOrganization";
import { I18nProvider } from "@/i18n/I18nProvider";
import { getConsoleLanguage } from "@/i18n/server";
import { consoleTexts } from "@/i18n/server-texts";
import { getIdentityCached } from "@/lib/identity";
import { getPersonCached } from "@/lib/person";
import { safeNextPath } from "@/lib/safe-next";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("organization.nameTitle"); } };

const display = Outfit({ subsets: ["latin"], weight: ["700"] });

// The sign-up step that names your organization (MESITA-7552, Pato,
// 2026-12-20: "when onboarding, user creating account, ask name of org").
// Everyone has exactly one organization of their own, made for them with a
// name drawn from theirs; until they save a name, post-signin sends them here
// first. The field holds that name, so Continue alone accepts it. Saving goes
// through business-organization-set and marks it named; then back to
// post-signin, with `next`, which routes as on any sign-in. Anyone whose
// organization is named, or with no answer about it, goes straight on.
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [person, identity, language, texts, params] = await Promise.all([getPersonCached(), getIdentityCached(), getConsoleLanguage(), consoleTexts(), searchParams]);
  if (!person) redirect("/");
  const next = safeNextPath(params.next);
  const onward = `/auth/post-signin${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  const own = identity.ok ? identity.data.organizations?.find((o) => o.owner) : undefined;
  if (!own || own.named !== false) redirect(next ?? "/auth/post-signin");
  return (
    <I18nProvider answer={language} texts={texts}>
      <NameOrganization id={own.id} name={own.name} onward={onward} display={display.className} />
    </I18nProvider>
  );
}
