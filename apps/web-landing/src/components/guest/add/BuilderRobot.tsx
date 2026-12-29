// THE ROBOT THAT BUILDS THE PAGE (Pato, MESITA-8139: "maybe like a little
// robot animation building"): the two-minute wait of Add a place. It hands a
// page its pieces one by one (photo, name, two lines, button), then starts a
// new one. Drawn here, no library and no file; still, with the page finished,
// for a guest who asks for reduced motion.

const LOOP_S = 10;
/** Six equal beats: five pieces, then the finished page rests. */
const BEAT = 100 / 6;

const PIECES = [
  <rect key="photo" x="190" y="36" width="92" height="36" rx="7" className="fill-ds-pink-200" />,
  <rect key="name" x="190" y="80" width="58" height="8" rx="4" className="fill-ds-ink" />,
  <rect key="line" x="190" y="94" width="92" height="5" rx="2.5" className="fill-ds-fill-strong" />,
  <rect key="line2" x="190" y="104" width="74" height="5" rx="2.5" className="fill-ds-fill-strong" />,
  <rect key="button" x="190" y="117" width="92" height="14" rx="7" className="fill-ds-pink-500" />,
];

const MOTION = `
${PIECES.map((_, i) => {
  const leaves = (i * BEAT + BEAT * 0.15).toFixed(2);
  const lands = (i * BEAT + BEAT * 0.5).toFixed(2);
  return `@keyframes robot-piece-${i} {
  0%, ${leaves}% { opacity: 0; transform: translate(-58px, 6px) scale(0.5); }
  ${lands}%, 95% { opacity: 1; transform: none; }
  100% { opacity: 0; transform: none; }
}`;
}).join("\n")}
@keyframes robot-arm { 0%, 100% { transform: rotate(48deg); } 45%, 60% { transform: rotate(-8deg); } }
@keyframes robot-bob { 50% { transform: translateY(-2.5px); } }
@keyframes robot-blink { 0%, 92%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.1); } }
@keyframes robot-light { 50% { opacity: 0.35; } }
[data-builder-robot] * { transform-box: fill-box; }
[data-builder-robot] [data-piece] { transform-origin: left center; }
@media (prefers-reduced-motion: no-preference) {
  ${PIECES.map((_, i) => `[data-builder-robot] [data-piece="${i}"] { animation: robot-piece-${i} ${LOOP_S}s ease-out infinite; }`).join("\n  ")}
  [data-builder-robot] [data-arm] { animation: robot-arm ${LOOP_S / 6}s ease-in-out infinite; }
  [data-builder-robot] [data-bob] { animation: robot-bob ${LOOP_S / 6}s ease-in-out infinite; }
  [data-builder-robot] [data-eye] { animation: robot-blink 4s linear infinite; transform-origin: center; }
  [data-builder-robot] [data-light] { animation: robot-light 1.2s ease-in-out infinite; }
}`;

export function BuilderRobot() {
  return (
    <svg
      viewBox="0 0 340 156"
      className="mx-auto block h-auto w-full max-w-[340px]"
      aria-hidden
      data-builder-robot
    >
      <style>{MOTION}</style>
      <rect x="30" y="145" width="280" height="3" rx="1.5" className="fill-ds-fill-strong" />

      {/* The page it builds. */}
      <rect x="178" y="24" width="116" height="121" rx="14" className="fill-ds-fill" />
      {PIECES.map((piece, i) => (
        <g key={i} data-piece={i}>
          {piece}
        </g>
      ))}

      {/* Its wheels stay on the floor; the rest bobs. */}
      <circle cx="80" cy="137" r="8" className="fill-ds-muted" />
      <circle cx="108" cy="137" r="8" className="fill-ds-muted" />
      <g data-bob>
        <rect x="92.5" y="24" width="3" height="14" className="fill-ds-ink" />
        <circle cx="94" cy="21" r="5" className="fill-ds-pink-500" data-light />
        <rect x="55" y="54" width="8" height="16" rx="4" className="fill-ds-pink-500" />
        <rect x="125" y="54" width="8" height="16" rx="4" className="fill-ds-pink-500" />
        <rect x="60" y="36" width="68" height="50" rx="16" className="fill-ds-ink" />
        <circle cx="82" cy="58" r="5.5" className="fill-ds-paper" data-eye />
        <circle cx="106" cy="58" r="5.5" className="fill-ds-paper" data-eye />
        <path
          d="M86 71 q8 6 16 0"
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          className="stroke-ds-paper"
        />
        <rect x="68" y="90" width="52" height="42" rx="13" className="fill-ds-ink" />
        <circle cx="94" cy="111" r="6" className="fill-ds-pink-500" />
        <rect x="55" y="96" width="9" height="27" rx="4.5" className="fill-ds-ink" />
        <g data-arm style={{ transformOrigin: "5px 50%" }}>
          <rect x="120" y="96" width="38" height="9" rx="4.5" className="fill-ds-ink" />
          <circle cx="158" cy="100.5" r="7" className="fill-ds-pink-500" />
        </g>
      </g>
    </svg>
  );
}
