export const checks = ["definition", "methodology", "scope", "units", "intended_use", "lineage"] as const;
export type Check = typeof checks[number];
export const checkNames: Record<Check, string> = {
  definition: "Definition", methodology: "Methodology", scope: "Scope",
  units: "Units", intended_use: "Intended use", lineage: "Lineage",
};

export const policy = {
  slug: "bd-electricity-access-v1",
  definition: "Share of people with access to electricity, including qualifying off-grid supply.",
  methodology: "Use World Bank SDG 7.1.1 electrification estimates compiled from surveys and other accepted inputs.",
  scope: "Bangladesh, national total, calendar year 2022.",
  units: "Percent of people, from 0 through 100.",
  intended_use: "Descriptive SDG monitoring and endpoint continuity.",
  lineage: "Shared World Bank lineage is permitted for endpoint continuity only.",
  baseline: "world-bank",
  approvable_source: "un-electricity",
  catalog: "UN SDG API plus fixed methodology editions, Feedluma v1",
};

const un = "https://unstats.un.org";
const unData = (series: string, year: number) =>
  `${un}/SDGAPI/v1/sdg/Series/Data?seriesCode=${series}&areaCode=50&timePeriod=${year}&pageSize=10`;
const unMetadata = (last: number) => `${un}/sdgs/metadata/files/Metadata-07-01-0${last}.pdf`;

export const sources = {
  "world-bank": {
    name: "World Bank WDI", short: "World Bank", symbol: "WB", indicator: "EG.ELC.ACCS.ZS",
    series: "EG.ELC.ACCS.ZS", measure: "Electricity access", year: 2022, upstream: "World Bank",
    data: "https://api.worldbank.org/v2/en/indicator/EG.ELC.ACCS.ZS?downloadformat=csv",
    metadata: "https://api.worldbank.org/v2/indicator/EG.ELC.ACCS.ZS?format=json",
    metadataSha: "", saved: "99.4", summary: "The baseline World Development Indicators route.",
  },
  "un-electricity": {
    name: "UN SDG Global Database", short: "UN SDG", symbol: "UN", indicator: "7.1.1",
    series: "EG_ACS_ELEC", measure: "Electricity access", year: 2022, upstream: "World Bank",
    data: unData("EG_ACS_ELEC", 2022), metadata: unMetadata(1),
    metadataSha: "13a30831ba796ac95b12960fde623def7070f71e3a5d2ca0b081a55cad013738",
    saved: "99.4", summary: "A separate delivery endpoint for the same World Bank estimate.",
  },
  "un-cooking": {
    name: "UN SDG Global Database", short: "UN SDG", symbol: "UN", indicator: "7.1.2",
    series: "EG_EGY_CLEAN", measure: "Clean cooking", year: 2022,
    upstream: "Global Health Observatory (GHO), World Health Organisation (WHO).",
    data: unData("EG_EGY_CLEAN", 2022), metadata: unMetadata(2),
    metadataSha: "8dd9d030a02e8dd3ad4c44272d43f28967ae8f4a29a177e331c2ec8bea10ce41",
    saved: "27", summary: "WHO estimates primary reliance on clean fuels and cooking technology.",
  },
  "un-coverage": {
    name: "UN SDG Global Database", short: "UN SDG", symbol: "UN", indicator: "7.1.1",
    series: "EG_ACS_ELEC", measure: "Historical coverage", year: 1900, upstream: "World Bank",
    data: unData("EG_ACS_ELEC", 1900), metadata: unMetadata(1),
    metadataSha: "13a30831ba796ac95b12960fde623def7070f71e3a5d2ca0b081a55cad013738",
    saved: null, summary: "A real historical query with zero observations in the official API.",
  },
} as const;

export type SourceId = keyof typeof sources;
export type Candidate = Exclude<SourceId, "world-bank">;
export const candidates: Candidate[] = ["un-electricity", "un-cooking", "un-coverage"];
export const isSource = (value: unknown): value is SourceId =>
  typeof value === "string" && Object.hasOwn(sources, value);

export type Observation = {
  area: string; description: string; indicator: string; lineage: string; location: string;
  metadata_sha256: string; nature: string; series: string; units: string; value: string; year: number;
};

export type Evidence = {
  source: SourceId;
  status: "live" | "no-observation" | "saved" | "unavailable" | "loading";
  value: string | null;
  digest?: string;
  observedAt?: string;
};

export function canonical(value: object): string {
  return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
}

export function percent(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,3}(?:\.\d{1,8})?$/.test(value) || Number(value) > 100) {
    throw new Error("Invalid percentage");
  }
  const [whole, fractional = ""] = value.split(".");
  const decimal = fractional.replace(/0+$/, "");
  return `${Number(whole)}${decimal ? `.${decimal}` : ""}`;
}

export function savedEvidence(source: SourceId): Evidence {
  const value = sources[source].saved;
  return { source, status: "saved", value, observedAt: "2026-12-17" };
}
