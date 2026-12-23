/** "2026-12-23 04:33 UTC", as the web's Admin writes a moment; text that is no date stays as it came. */
export const utc = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};
