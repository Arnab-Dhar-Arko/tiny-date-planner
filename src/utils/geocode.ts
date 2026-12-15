export type City = [name: string, country: string, lat: number, lon: number, population: number];
export interface GeoHit { lat: number; lon: number; label: string; source: "city" | "country" | "manual" }

export const normalize = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Same place written differently ("Levi", " levi ") gets one key. */
export const placeKey = (location: string) => normalize(location);

let regionNames: Intl.DisplayNames | undefined;
export function countryName(code: string) {
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export interface Gazetteer {
  byName: Map<string, City[]>;
  countryCodeByName: Map<string, string>;
}

export function buildGazetteer(cities: City[]): Gazetteer {
  const byName = new Map<string, City[]>();
  const codes = new Set<string>();
  for (const city of cities) {
    const key = normalize(city[0]);
    const list = byName.get(key);
    if (list) list.push(city); else byName.set(key, [city]);
    codes.add(city[1]);
  }
  const countryCodeByName = new Map<string, string>();
  for (const code of codes) {
    countryCodeByName.set(normalize(countryName(code)), code);
    countryCodeByName.set(code.toLowerCase(), code);
  }
  // common short forms
  for (const [alias, code] of [["usa", "US"], ["us", "US"], ["uk", "GB"], ["england", "GB"], ["scotland", "GB"], ["uae", "AE"], ["korea", "KR"], ["south korea", "KR"], ["russia", "RU"], ["czech republic", "CZ"], ["holland", "NL"]] as const) {
    countryCodeByName.set(alias, code);
  }
  return { byName, countryCodeByName };
}

/**
 * "Hanoi, Vietnam" -> the biggest city called Hanoi in Vietnam.
 * Tries each comma part as the place, the others as a country hint.
 */
export function lookupCity(gazetteer: Gazetteer, location: string): GeoHit | null {
  const parts = location.split(/[,/–-]/).map(normalize).filter(Boolean);
  if (!parts.length) return null;
  const hints = parts.map((part) => gazetteer.countryCodeByName.get(part)).filter(Boolean) as string[];
  for (const part of parts) {
    const candidates = gazetteer.byName.get(part);
    if (!candidates) continue;
    const filtered = hints.length ? candidates.filter((city) => hints.includes(city[1])) : candidates;
    const best = (filtered.length ? filtered : candidates).reduce((a, b) => (b[4] > a[4] ? b : a));
    return { lat: best[2], lon: best[3], label: `${best[0]}, ${countryName(best[1])}`, source: "city" };
  }
  return null;
}
