import { cookies } from "next/headers";
import { DEFAULT_PERIOD, PERIOD_COOKIE, readPeriod, type MonitorPeriod } from "@/lib/monitor-period";

/** The page's period (MESITA-6728): the address's `?period=`, else this
 *  browser's last pick, else Last 30 days. */
export async function pagePeriod(sp: Record<string, string | string[] | undefined>): Promise<MonitorPeriod> {
  const fromUrl = readPeriod(Array.isArray(sp.period) ? sp.period[0] : sp.period);
  if (fromUrl) return fromUrl;
  return readPeriod((await cookies()).get(PERIOD_COOKIE)?.value) ?? DEFAULT_PERIOD;
}
