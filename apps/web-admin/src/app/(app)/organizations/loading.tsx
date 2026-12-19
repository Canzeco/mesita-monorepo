import { PageSkeleton } from "@/components/admin-ui";

// The band and table bones while the organizations load, as on Managers.
export default function OrganizationsLoading() {
  return <PageSkeleton variant="table" />;
}
