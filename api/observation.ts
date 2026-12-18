import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { canonical, isSource, percent, sources } from "../src/sources.ts";
import type { Evidence, Observation, SourceId } from "../src/sources.ts";

async function bounded(url: string, limit: number): Promise<Uint8Array> {
  const response = await fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(8500),
    headers: { Accept: "application/json, application/pdf, application/zip" },
  });
  if (!response.ok || !response.body) throw new Error("Upstream unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        throw new Error("Response exceeds byte limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

export function extractWorldBank(zip: Uint8Array): string {
  const archive = unzipSync(zip, {
    filter: (entry) => /^API_EG\.ELC\.ACCS\.ZS_.*\.csv$/i.test(entry.name) &&
      entry.originalSize <= 2_500_000,
  });
  const csv = Object.values(archive);
  if (csv.length !== 1) throw new Error("Unexpected WDI archive");
  const lines = new TextDecoder().decode(csv[0]).split(/\r?\n/);
  const header = lines.find((line) => line.startsWith('"Country Name","Country Code"'));
  const rows = lines.filter((line) => /^"Bangladesh","BGD",[^,]+,"EG\.ELC\.ACCS\.ZS",/.test(line));
  if (!header || rows.length !== 1) throw new Error("Bangladesh row missing");
  const year = header.split(",").indexOf('"2022"');
  if (year < 4) throw new Error("Reference year missing");
  return percent(rows[0].split(",")[year]?.replace(/^"|"$/g, ""));
}

type UnRow = {
  series: string; indicator: string[]; geoAreaCode: string; geoAreaName: string;
  timePeriodStart: number; source: string; seriesDescription: string; value: string;
  attributes: { Units: string; Nature: string };
  dimensions: { Location: string; "Reporting Type": string };
};
type UnEnvelope = { data: UnRow[]; totalPages: number; totalElements: number };

export function extractUn(source: Exclude<SourceId, "world-bank">, document: UnEnvelope): Observation | null {
  const spec = sources[source];
  if (!Array.isArray(document.data) || document.data.length > 10 || document.totalPages > 1) {
    throw new Error("Unexpected SDG API envelope");
  }
  if (document.data.length === 0 && document.totalElements === 0) return null;
  const rows = document.data.filter((row) => row.dimensions.Location === "ALLAREA" &&
    row.dimensions["Reporting Type"] === "G");
  const row = rows[0];
  if (rows.length !== 1 || row.series !== spec.series || row.indicator.length !== 1 ||
    row.indicator[0] !== spec.indicator || row.geoAreaCode !== "50" ||
    row.geoAreaName !== "Bangladesh" || row.timePeriodStart !== spec.year ||
    row.source !== spec.upstream || row.attributes.Units !== "PERCENT" ||
    !["C", "CA", "E", "M"].includes(row.attributes.Nature) ||
    !/^[\x00-\x7f]{1,180}$/.test(row.seriesDescription)) throw new Error("SDG row identity mismatch");

  return {
    area: "50", description: row.seriesDescription, indicator: spec.indicator, lineage: spec.upstream,
    location: "ALLAREA", metadata_sha256: spec.metadataSha, nature: row.attributes.Nature,
    series: spec.series, units: "PERCENT", value: percent(row.value), year: spec.year,
  };
}

export async function getObservation(source: SourceId): Promise<Evidence> {
  const spec = sources[source];
  const observedAt = new Date().toISOString();
  if (source === "world-bank") {
    const value = extractWorldBank(await bounded(spec.data, 1_500_000));
    return { source, status: "live", value, observedAt };
  }

  const bytes = await bounded(spec.data, 16_384);
  const observation = extractUn(source, JSON.parse(new TextDecoder().decode(bytes)));
  if (!observation) return { source, status: "no-observation", value: null, observedAt };
  const metadata = await bounded(spec.metadata, 750_000);
  if (createHash("sha256").update(metadata).digest("hex") !== spec.metadataSha) {
    throw new Error("Methodology revision changed");
  }
  const digest = createHash("sha256").update(canonical(observation), "ascii").digest("hex");
  return { source, status: "live", value: observation.value, digest, observedAt };
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    const source = new URL(request.url).searchParams.get("source");
    if (!isSource(source)) return Response.json({ error: "Unknown source" }, { status: 400 });
    try {
      return Response.json(await getObservation(source), {
        headers: { "Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "max-age=60" },
      });
    } catch {
      return Response.json({ source, status: "unavailable", value: null }, {
        status: 502, headers: { "Cache-Control": "no-store" },
      });
    }
  },
};
