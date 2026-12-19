import { ChartBarIcon } from "@phosphor-icons/react/dist/ssr";

// Activity › Sales (MESITA-7412, under Activity since MESITA-7449): what sold, by week, and the funnels. Was
// Tickets › Sales; Tickets keeps the rows themselves.
export const SALES_PARENT = { href: "/sales", label: "Sales", Icon: ChartBarIcon } as const;
