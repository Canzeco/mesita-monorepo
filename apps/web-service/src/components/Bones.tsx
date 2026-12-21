// Loading placeholder for every staff page: bones shaped like
// the proof card — a big amount, two lines, a button — never "Checking…".
// The system's Skeleton: each bone takes the size and corner of what lands
// there (the button is a 50px capsule), so nothing jumps.
export function Bones({ label }: { label: string }) {
  return (
    <div className="bones" role="status" aria-busy="true" aria-label={label}>
      <div className="bone" style={{ height: 56, width: "60%", alignSelf: "center" }} />
      <div className="bone" style={{ height: 18, width: "80%", alignSelf: "center" }} />
      <div className="bone" style={{ height: 18, width: "50%", alignSelf: "center" }} />
      <div className="bone" style={{ height: 160 }} />
      <div className="bone" style={{ height: "var(--ds-size-button)", borderRadius: "var(--ds-radius-full)" }} />
    </div>
  );
}
