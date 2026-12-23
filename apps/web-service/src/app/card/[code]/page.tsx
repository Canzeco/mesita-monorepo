import { CardScreen } from "../CardScreen";

// /card/<code> — the staff scanned a guest's Rewards card (../CardScreen.tsx).
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <CardScreen key={code} code={code} />;
}
