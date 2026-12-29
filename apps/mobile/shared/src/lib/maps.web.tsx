import { forwardRef, useEffect, useEffectEvent, useImperativeHandle, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

// THE BROWSER'S MAP (MESITA-8138), first cut: the map's box with nothing drawn
// in it, so every screen that holds a map opens. The pins and the tiles come
// with the Google Maps script (the same one mesita.ai draws its map with).

type Props = { style?: StyleProp<ViewStyle>; children?: ReactNode; onMapReady?: () => void };

const MapView = forwardRef<unknown, Props>(function MapView({ style, onMapReady }, ref) {
  // Search loads its places once its map says it is ready.
  const ready = useEffectEvent(() => onMapReady?.());
  useEffect(() => ready(), []);
  useImperativeHandle(ref, () => ({
    animateToRegion: () => {},
    animateCamera: () => {},
    getMapBoundaries: () => Promise.reject(new Error("no map")),
  }));
  return <View style={style} />;
});

export default MapView;
export const Marker = (_props: Record<string, unknown>) => null;
export const PROVIDER_GOOGLE = undefined;
