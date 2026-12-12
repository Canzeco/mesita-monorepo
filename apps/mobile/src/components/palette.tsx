import { createContext, useContext } from "react";

import { colors, type Palette } from "@/theme";

// WHICH COLOURS A SHARED COMPONENT WEARS (MESITA-6782): the guest app's by
// default; the Business frame provides `businessColors`, so Text, Button,
// Field, Sheet and the rest turn to paper, ink and wine there only.

const PaletteContext = createContext<Palette>(colors);

export const PaletteProvider = PaletteContext.Provider;

export function usePalette(): Palette {
  return useContext(PaletteContext);
}
