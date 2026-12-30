// Pin-name placement (imported from the old guest web's map-pin-labels.ts,
// f89818baa^; MESITA-6438).

/** Pin names appear from this zoom (gate d4a). */
export const MAP_PIN_NAME_MIN_ZOOM = 14;

/** Keep two halos from kissing. */
const LABEL_GAP = 4;

type PinLabelCandidate = {
  id: string;
  title: string;
  x: number;
  y: number;
  /** From the pin's centre to its name (labelClearance). */
  clearance: number;
  focused: boolean;
};

type LabelRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export function estimateLabelRect(
  x: number,
  y: number,
  title: string,
  clearance: number,
): LabelRect {
  const charW = 6.2;
  const height = 16;
  const maxWidth = 168;
  const width = Math.min(maxWidth, Math.max(24, title.length * charW + 4));
  const top = y - height / 2;
  const left = x + clearance;
  return { left, top, right: left + width, bottom: top + height };
}

function inflate(rect: LabelRect, gap: number): LabelRect {
  return {
    left: rect.left - gap,
    top: rect.top - gap,
    right: rect.right + gap,
    bottom: rect.bottom + gap,
  };
}

function intersects(a: LabelRect, b: LabelRect): boolean {
  return !(
    a.right < b.left ||
    b.right < a.left ||
    a.bottom < b.top ||
    b.bottom < a.top
  );
}

/** Focused (selected / held) pin always keeps its label; others skip on overlap. */
export function pickVisiblePinLabels(
  candidates: PinLabelCandidate[],
): Set<string> {
  const sorted = [...candidates].sort((a, b) => {
    if (a.focused !== b.focused) return a.focused ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  const placed: LabelRect[] = [];
  const visible = new Set<string>();
  // A name never runs over another place's pin.
  const onPin = (rect: LabelRect, id: string) =>
    candidates.some(
      (p) =>
        p.id !== id &&
        intersects(rect, {
          left: p.x - p.clearance,
          top: p.y - p.clearance,
          right: p.x + p.clearance,
          bottom: p.y + p.clearance,
        }),
    );
  for (const c of sorted) {
    const rect = inflate(estimateLabelRect(c.x, c.y, c.title, c.clearance), LABEL_GAP);
    const blocked =
      placed.some((p) => intersects(rect, p)) || onPin(rect, c.id);
    if (!blocked || c.focused) {
      visible.add(c.id);
      placed.push(rect);
    }
  }
  return visible;
}
