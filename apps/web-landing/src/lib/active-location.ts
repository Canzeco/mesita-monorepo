"use client";

// WHERE HOME LOOKS FROM, FOR A VISITOR (MESITA-6436), cut from the old guest
// web's active-location.ts (MESITA-2401, MESITA-4558, MESITA-5008). A visitor
// on mesita.ai is always anonymous, so there is no saved list: three choices,
// kept on this device (localStorage) so a return visit opens where it left.
//
//   distrito  Distrito Tec, the built-in pin. The default: a visitor with no
//             choice starts here, as the phone does (apps/mobile
//             discovery/model.ts withDefaultLocation), and the browser is
//             never asked for a location until the visitor taps "Use my
//             location".
//   here      the browser's fix (lib/use-user-location.ts). While the ask is
//             out there is no point (Home waits on its skeleton); an ask that
//             ends with no fix falls back to Distrito Tec.
//   city      a city from the Cities list (lib/cities.ts, MESITA-6564): Home
//             looks from its centre and the box says its name. Since
//             MESITA-6564 the box offers only cities; distrito, here and pin
//             stay readable so a stored choice keeps working.
//   pin       a point picked on the map (PinPicker). Its name is the word
//             "Pinned spot": reverse geocoding is quiet for a visitor
//             (consumer-geocode-reverse in the anonymous gate).

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { requestUserLocation, useNoDeviceFix, useUserLocation } from "@/lib/use-user-location";
import { DISTRITO_TEC_ID, distritoTecLocation } from "@/lib/saved-locations";
import { cityById } from "@/lib/cities";

export type GuestChoice =
  | { kind: "distrito" }
  | { kind: "here" }
  | { kind: "pin"; lat: number; lng: number }
  | { kind: "city"; id: string };

export type ActiveLocation = {
  /** `saved:distrito-tec`, `pin:<lat>,<lng>` or `city:<id>`. */
  key: string;
  kind: "distrito" | "pin" | "city";
  /** English; the header says it through `home.location.*`. */
  name: string;
  lat: number;
  lng: number;
};

const STORAGE_KEY = "mesita:guest-location";
const DISTRITO: GuestChoice = { kind: "distrito" };

const listeners = new Set<() => void>();
let state: GuestChoice = DISTRITO;
let hydrated = false;

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** A stored value, or Distrito Tec for anything else. */
export function readGuestChoice(raw: string | null): GuestChoice {
  try {
    const v = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    if (v?.kind === "here") return { kind: "here" };
    if (v?.kind === "city" && typeof v.id === "string" && cityById(v.id)) return { kind: "city", id: v.id };
    if (v?.kind === "pin" && finite(v.lat) && finite(v.lng)) return { kind: "pin", lat: v.lat, lng: v.lng };
  } catch {
    /* a broken value: the default */
  }
  return DISTRITO;
}

function ensureHydrated(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    state = readGuestChoice(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    /* private mode: the default */
  }
}

export function setActiveLocation(choice: GuestChoice): void {
  ensureHydrated();
  state = choice;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    /* the choice still lives for this visit */
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  ensureHydrated();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function snapshot(): GuestChoice {
  ensureHydrated();
  return state;
}

const serverSnapshot = () => DISTRITO;

/** The visitor's choice. The server render and the first paint read
 *  Distrito Tec; the stored choice lands right after. */
export function useGuestChoice(): GuestChoice {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function distritoActive(): ActiveLocation {
  const pin = distritoTecLocation();
  return { key: `saved:${DISTRITO_TEC_ID}`, kind: "distrito", name: pin.name, lat: pin.lat, lng: pin.lng };
}

/** Where Home ranks from when it is not the device: Distrito Tec, a picked
 *  pin, or Distrito Tec standing in for a "here" with no fix. Null = the
 *  device's fix (or the ask for it, still out). */
export function useActiveLocation(): ActiveLocation | null {
  const choice = useGuestChoice();
  const noFix = useNoDeviceFix();
  const here = choice.kind === "here";
  // A visitor who chose "here" on an earlier visit is asked again on this
  // one; nobody else is asked until they tap.
  useEffect(() => {
    if (here) void requestUserLocation();
  }, [here]);
  const lat = choice.kind === "pin" ? choice.lat : null;
  const lng = choice.kind === "pin" ? choice.lng : null;
  const cityId = choice.kind === "city" ? choice.id : null;
  return useMemo(() => {
    const city = cityId ? cityById(cityId) : null;
    if (city) return { key: `city:${city.id}`, kind: "city", name: city.name, lat: city.lat, lng: city.lng };
    if (choice.kind === "here") return noFix ? distritoActive() : null;
    if (choice.kind === "pin" && lat !== null && lng !== null) {
      return { key: `pin:${lat},${lng}`, kind: "pin", name: "Pinned spot", lat, lng };
    }
    return distritoActive();
  }, [choice.kind, noFix, lat, lng, cityId]);
}

/** The point Home ranks from: the chosen pin, else the device's fix. Null
 *  only while a "here" ask is out. */
export function useHomePoint(): { lat: number; lng: number } | null {
  const origin = useActiveLocation();
  const coords = useUserLocation();
  return origin ?? coords ?? null;
}
