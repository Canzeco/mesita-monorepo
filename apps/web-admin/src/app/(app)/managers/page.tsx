import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import {
  Chip,
  EmptyState,
  Notice,
  PageContainer,
  PageHeader,
  SectionCard,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import { listManagers, type Manager } from "./actions";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = { phone_code: "Phone call code" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

function status(m: Manager) {
  if (m.expiresAt && new Date(m.expiresAt).getTime() <= Date.now()) return <Chip tone="neutral">Expired</Chip>;
  return <Chip tone="success">Active</Chip>;
}

export default async function ManagersPage() {
  const res = await listManagers();
  const people = res.ok ? new Set(res.managers.map((m) => m.consumerId)).size : 0;
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Managers" description="Everyone who runs a place on Mesita Business. One row per person and place." />
      {!res.ok ? (
        <Notice>Couldn&apos;t load the managers: {res.error}. Reload the page to try again.</Notice>
      ) : (
        <SectionCard
          icon={<StorefrontIcon aria-hidden />}
          title="Managers"
          subtitle={`${people.toLocaleString("en-US")} ${people === 1 ? "person" : "people"} · ${res.managers.length.toLocaleString("en-US")} ${res.managers.length === 1 ? "place" : "places"}`}
        >
          <div className="mt-4">
            {res.managers.length === 0 ? (
              <EmptyState>No one manages a place yet.</EmptyState>
            ) : (
              <Table className="min-w-[880px]" data-admin-managers>
                <THead>
                  <Tr>
                    <Th>Name</Th>
                    <Th>Email</Th>
                    <Th>Phone</Th>
                    <Th>Place</Th>
                    <Th>Role</Th>
                    <Th>Proved by</Th>
                    <Th>Since</Th>
                    <Th>Status</Th>
                  </Tr>
                </THead>
                <TBody>
                  {res.managers.map((m) => (
                    <Tr key={m.id}>
                      <Td className="font-semibold">{m.code ? `${m.name} · #${m.code}` : m.name}</Td>
                      <Td>{m.email ?? "—"}</Td>
                      <Td className="whitespace-nowrap">{m.phone ?? "—"}</Td>
                      <Td>{m.place}</Td>
                      <Td>{m.role ? cap(m.role) : "—"}</Td>
                      <Td>{m.method ? (METHOD[m.method] ?? cap(m.method)) : "—"}</Td>
                      <Td className="whitespace-nowrap">{formatShortDate(m.verifiedAt ?? m.createdAt)}</Td>
                      <Td>{status(m)}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </div>
        </SectionCard>
      )}
    </PageContainer>
  );
}
