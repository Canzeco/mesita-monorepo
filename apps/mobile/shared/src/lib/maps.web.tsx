import { createContext, forwardRef, use, useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { createPortal } from "react-dom";

import { page, type El } from "@/lib/dom";
import i18n from "@/lib/i18n/config";
import { colors } from "@/theme";

// THE BROWSER'S MAP (MESITA-8141): the few parts of react-native-maps Mesita
// draws with, over Google's own script, the same map mesita.ai shows. A pin is
// the phone's own component, laid over the map at its place. With no key, or
// with Google out of reach, the box stays empty and the screen goes on: Search
// still loads its places.

type LatLng = { latitude: number; longitude: number };
type Region = LatLng & { latitudeDelta: number; longitudeDelta: number };
type Camera = { center: LatLng; zoom: number };

type Point = { lat: number; lng: number };
type Corner = { lat(): number; lng(): number };
type GMap = {
  getCenter(): Corner | undefined;
  getBounds(): { getNorthEast(): Corner; getSouthWest(): Corner } | undefined;
  getZoom(): number | undefined;
  moveCamera(to: { center: Point; zoom: number }): void;
  panTo(to: Point): void;
  addListener(event: string, then: () => void): { remove(): void };
};
type Overlay = {
  setMap(map: GMap | null): void;
  getPanes(): { overlayMouseTarget: El } | null;
  getProjection(): { fromLatLngToDivPixel(at: unknown): { x: number; y: number } | null } | null;
  onAdd(): void;
  draw(): void;
  onRemove(): void;
};
type Maps = {
  Map: new (into: El, options: object) => GMap;
  Marker: new (options: object) => { setMap(map: GMap | null): void };
  OverlayView: new () => Overlay;
  LatLng: new (lat: number, lng: number) => unknown;
};

declare const window: { google?: { maps?: Maps }; mesitaMapReady?: () => void };

const KEY = process.env.EXPO_PUBLIC_WEB_GMP_KEY?.trim();

let script: Promise<Maps> | null = null;

function loadMaps(): Promise<Maps> {
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (!KEY) return Promise.reject(new Error("no_map_key"));
  script ??= new Promise<Maps>((resolve, reject) => {
    const tag = page.add("script", "");
    const fail = () => {
      // Asked again by the next screen with a map, not refused for good.
      script = null;
      tag.remove();
      reject(new Error("map_unreachable"));
    };
    window.mesitaMapReady = () => (window.google?.maps ? resolve(window.google.maps) : fail());
    tag.onerror = fail;
    tag.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY)}&v=quarterly&loading=async&callback=mesitaMapReady&language=${i18n.language.startsWith("es") ? "es" : "en"}`;
    page.head(tag);
  });
  return script;
}

const pointOf = (at: LatLng): Point => ({ lat: at.latitude, lng: at.longitude });

/** The zoom that shows `degrees` of longitude across `width` pixels. */
const zoomFor = (degrees: number, width: number) => Math.log2((360 * Math.max(1, width)) / (256 * Math.max(degrees, 1e-6)));

function regionOf(map: GMap): Region | null {
  const center = map.getCenter();
  const box = map.getBounds();
  if (!center || !box) return null;
  const [ne, sw] = [box.getNorthEast(), box.getSouthWest()];
  const east = ne.lng() - sw.lng();
  return { latitude: center.lat(), longitude: center.lng(), latitudeDelta: ne.lat() - sw.lat(), longitudeDelta: east < 0 ? east + 360 : east };
}

const MapContext = createContext<{ maps: Maps; map: GMap } | null>(null);

type MapProps = {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  customMapStyle?: readonly object[];
  initialCamera?: Camera;
  initialRegion?: Region;
  scrollEnabled?: boolean;
  testID?: string;
  onMapReady?: () => void;
  onRegionChange?: () => void;
  onRegionChangeComplete?: (region: Region, details: { isGesture: boolean }) => void;
};

type MapHandle = {
  animateToRegion(to: Region, ms?: number): void;
  animateCamera(to: Partial<Camera>, options?: { duration?: number }): void;
  getMapBoundaries(): Promise<{ northEast: LatLng; southWest: LatLng }>;
};

const MapView = forwardRef<MapHandle, MapProps>(function MapView(props, ref) {
  const { style, children, testID } = props;
  const box = useRef<ComponentRef<typeof View>>(null);
  const width = useRef(0);
  const [live, setLive] = useState<{ maps: Maps; map: GMap } | null>(null);
  // A move the app asked for: its rest is not the guest's gesture.
  const asked = useRef(true);

  const move = (center: LatLng, zoom: number, ms = 0) => {
    if (!live) return;
    asked.current = true;
    const same = Math.abs((live.map.getZoom() ?? 0) - zoom) < 0.01;
    if (same && ms > 0) live.map.panTo(pointOf(center));
    else live.map.moveCamera({ center: pointOf(center), zoom });
  };

  useImperativeHandle(ref, () => ({
    animateToRegion: (to, ms) => move(to, zoomFor(to.longitudeDelta, width.current), ms),
    animateCamera: (to, options) => {
      const now = live?.map.getCenter();
      const center = to.center ?? (now ? { latitude: now.lat(), longitude: now.lng() } : null);
      if (center) move(center, to.zoom ?? live?.map.getZoom() ?? 14, options?.duration);
    },
    getMapBoundaries: async () => {
      const bounds = live?.map.getBounds();
      if (!bounds) throw new Error("no map");
      const at = (corner: Corner) => ({ latitude: corner.lat(), longitude: corner.lng() });
      return { northEast: at(bounds.getNorthEast()), southWest: at(bounds.getSouthWest()) };
    },
  }));

  const options = useEffectEvent(() => {
    const { initialCamera: camera, initialRegion: region } = props;
    return {
      center: pointOf(camera?.center ?? region ?? { latitude: 0, longitude: 0 }),
      zoom: camera?.zoom ?? (region ? zoomFor(region.longitudeDelta, width.current) : 14),
      styles: props.customMapStyle,
      gestureHandling: props.scrollEnabled === false ? "none" : "greedy",
      backgroundColor: colors.mapLoading,
      isFractionalZoomEnabled: true,
      disableDefaultUI: true,
      keyboardShortcuts: false,
      clickableIcons: false,
    };
  });
  const ready = useEffectEvent(() => props.onMapReady?.());
  const moving = useEffectEvent(() => props.onRegionChange?.());
  const rested = useEffectEvent((region: Region, isGesture: boolean) => props.onRegionChangeComplete?.(region, { isGesture }));

  useEffect(() => {
    let gone = false;
    // Google writes its own position on the element it is given, so it gets
    // one of its own inside the screen's box.
    const ground = page.add("div", "width:100%;height:100%;");
    (box.current as unknown as El).appendChild(ground);
    const heard: { remove(): void }[] = [];
    loadMaps().then(
      (maps) => {
        if (gone) return;
        const map = new maps.Map(ground, options());
        let first = true;
        heard.push(
          map.addListener("dragstart", () => {
            asked.current = false;
          }),
          map.addListener("bounds_changed", () => moving()),
          map.addListener("idle", () => {
            const region = regionOf(map);
            if (first) {
              first = false;
              setLive({ maps, map });
            }
            if (region) rested(region, !asked.current);
            // What moves next with nobody asking is the guest: a drag, a wheel, a pinch.
            asked.current = false;
          }),
        );
      },
      () => {
        if (!gone) ready();
      },
    );
    return () => {
      gone = true;
      for (const one of heard) one.remove();
      ground.remove();
    };
  }, []);

  // Ready once the handle can move it.
  useEffect(() => {
    if (live) ready();
  }, [live]);

  return (
    <View
      ref={box}
      style={[style, { overflow: "hidden" }]}
      testID={testID}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
    >
      {live ? <MapContext value={live}>{children}</MapContext> : null}
    </View>
  );
});

export default MapView;

type MarkerProps = {
  coordinate: LatLng;
  anchor?: { x: number; y: number };
  zIndex?: number;
  tappable?: boolean;
  tracksViewChanges?: boolean;
  onPress?: () => void;
  children?: ReactNode;
};

/** A pin: its own drawing over the map, or Google's when it has none. */
export function Marker({ coordinate, anchor, zIndex = 0, tappable = true, onPress, children }: MarkerProps) {
  const live = use(MapContext);
  const [holder] = useState(() => page.add("div", ""));
  const { latitude, longitude } = coordinate;
  const drawn = children !== undefined && children !== null;
  const [ax, ay] = [anchor?.x ?? 0.5, anchor?.y ?? 1];
  const taps = tappable && onPress !== undefined;
  const tap = useEffectEvent(() => onPress?.());

  useEffect(() => {
    if (!live) return;
    const { maps, map } = live;
    if (!drawn) {
      const pin = new maps.Marker({ position: { lat: latitude, lng: longitude }, map, clickable: false });
      return () => pin.setMap(null);
    }
    const overlay = new maps.OverlayView();
    const at = new maps.LatLng(latitude, longitude);
    overlay.onAdd = () => {
      holder.onclick = taps ? () => tap() : null;
      overlay.getPanes()?.overlayMouseTarget.appendChild(holder);
    };
    overlay.onRemove = () => holder.remove();
    overlay.draw = () => {
      const spot = overlay.getProjection()?.fromLatLngToDivPixel(at);
      if (!spot) return;
      holder.style.cssText = `position:absolute;left:${spot.x}px;top:${spot.y}px;transform:translate(${-ax * 100}%,${-ay * 100}%);z-index:${zIndex};pointer-events:${taps ? "auto" : "none"};cursor:${taps ? "pointer" : "default"};`;
    };
    overlay.setMap(map);
    return () => overlay.setMap(null);
  }, [live, drawn, holder, latitude, longitude, ax, ay, zIndex, taps]);

  return drawn ? createPortal(children, holder) : null;
}

export const PROVIDER_GOOGLE = undefined;
