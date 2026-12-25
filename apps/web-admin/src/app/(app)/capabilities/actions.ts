"use server";

// Server actions for Capabilities (MESITA-7700): the `capabilities` section
// of admin-config-get / admin-config-update, which read and write
// app_config.capabilities_config. No client ever touches the DB.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { listAllPlaces } from "../manage-multiple/actions";
import { type Capabilities, changedCapabilities, coerceCapabilities, type PlaceChoice } from "./catalog";

type CapabilitiesResult = ActionResult<{ config: Capabilities; updatedAt: string | null }>;

export async function getCapabilities(): Promise<CapabilitiesResult> {
  const r = await efInvoke<{ config: unknown; updatedAt: string | null }>("admin-config-get", { section: "capabilities" });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: coerceCapabilities(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

/** Sends only what moved, with the stamp the page loaded. The stamp is the
 *  whole app_config row's, so a save on any other settings page moves it: when
 *  the server refuses it but the section still reads as `loaded`, nobody
 *  touched it and the save goes once more on the fresh stamp (the
 *  reservations pattern). Otherwise 409 says to reload. A refusal the server
 *  answered wrote nothing, and the error says so; a save with no answer, or a
 *  fault inside the server, may have landed, so it does not. */
export async function updateCapabilities(
  next: Capabilities,
  expectedUpdatedAt: string | null,
  loaded: Capabilities,
): Promise<CapabilitiesResult> {
  const config = changedCapabilities(next, loaded);
  const send = (stamp: string | null) =>
    efInvoke<{ config: unknown; updatedAt: string | null }>("admin-config-update", {
      section: "capabilities",
      config,
      expectedUpdatedAt: stamp,
    });
  let r = await send(expectedUpdatedAt);
  if (!r.ok && (r.status === 409 || r.code === "config_conflict")) {
    const fresh = await getCapabilities();
    if (fresh.ok && JSON.stringify(fresh.config) === JSON.stringify(loaded)) r = await send(fresh.updatedAt);
  }
  if (!r.ok) return { ok: false, error: r.status >= 400 && r.status < 500 ? `Nothing was saved. ${r.error}` : r.error };
  return { ok: true, config: coerceCapabilities(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

/** Every place on Mesita, for the Rewards test places to pick from: the
 *  catalog Objects › Places reads (admin-places-search), kept to a name and an
 *  address. Never throws: the page lists the places by id when this fails. */
export async function listPlaceChoices(): Promise<ActionResult<{ places: PlaceChoice[] }>> {
  try {
    const r = await listAllPlaces();
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, places: r.data.places.map((p) => ({ id: p.id.toLowerCase(), name: p.name, address: p.address })) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The places did not load." };
  }
}
