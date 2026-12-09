import { getDeviceId } from "../visitor/device";
import { markDemanded } from "../visitor/stores";
import { publicApiMessage } from "../errors/public-message";

export type DemandOutcome = { ok: true } | { ok: false; message: string };

/** Remembered on this device: a Visita cafe's slug, or "osm:" + an OpenStreetMap ref. */
export const demandKey = (target: { slug: string } | { osmRef: string }) => ("osmRef" in target ? `osm:${target.osmRef}` : target.slug);

/** Sends "I want to see inside" for an unscanned Visita cafe or an OpenStreetMap cafe. */
export async function requestScan(target: { slug: string } | { osmRef: string }): Promise<DemandOutcome> {
  try {
    const res = await fetch("/api/demand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...target, deviceId: getDeviceId() }),
    });
    if (res.ok) {
      markDemanded(demandKey(target));
      return { ok: true };
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, message: publicApiMessage(body.error, "Couldn't send your request. Try again later.") };
  } catch {
    return { ok: false, message: "You seem to be offline. Try again when you're connected." };
  }
}
