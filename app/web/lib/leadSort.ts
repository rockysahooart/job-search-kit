// Helpers for the Leads page: distance from the user's home city (home_lat and
// home_lon in settings) and a rough group from the role title.

// Approximate city-centre coordinates [lat, lon], only for ordering by distance.
// Keys are lowercase: "city, region" where a city name is ambiguous, else the city.
const CITY: Record<string, [number, number]> = {
  austin: [30.27, -97.74], dallas: [32.78, -96.8], houston: [29.76, -95.37], "starbase": [25.99, -97.18],
  "san antonio": [29.42, -98.49], "fort worth": [32.76, -97.33], "arlington, tx": [32.74, -97.11], plano: [33.02, -96.7],
  "new york": [40.71, -74.01], brooklyn: [40.68, -73.94], "san francisco": [37.77, -122.42],
  "san francisco bay area": [37.77, -122.42], "los angeles": [34.05, -118.24], chicago: [41.88, -87.63],
  boston: [42.36, -71.06], denver: [39.74, -104.99], "arlington, va": [38.88, -77.1], "san mateo": [37.56, -122.32],
  "south jordan": [40.56, -111.93], atlanta: [33.75, -84.39], reston: [38.96, -77.36], toronto: [43.65, -79.38],
  nashville: [36.16, -86.78], cranbury: [40.31, -74.51], "culver city": [34.02, -118.4], danvers: [42.57, -70.93],
  deerfield: [42.17, -87.84], derwood: [39.12, -77.16], dresher: [40.14, -75.17], evanston: [42.05, -87.69],
  fairfield: [41.14, -73.26], "forest lake": [45.28, -92.99], gardena: [33.89, -118.31], "glendale, ca": [34.14, -118.26],
  "grand junction": [39.06, -108.55], "huntington beach": [33.66, -118.0], itasca: [41.97, -88.02],
  "kansas city": [39.1, -94.58], "lake saint louis": [38.8, -90.79], lancaster: [40.04, -76.31],
  "las vegas": [36.17, -115.14], lawrenceville: [33.96, -83.99], leesburg: [39.12, -77.56], madison: [43.07, -89.4],
  mclean: [38.93, -77.18], "menlo park": [37.45, -122.18], minneapolis: [44.98, -93.27], montreal: [45.5, -73.57],
  "mountain view": [37.39, -122.08], "new orleans": [29.95, -90.07], newtown: [40.23, -74.94], oakland: [37.8, -122.27],
  "overland park": [38.98, -94.67], "palo alto": [37.44, -122.14], philadelphia: [39.95, -75.17], phoenix: [33.45, -112.07],
  pleasanton: [37.66, -121.87], "portland, or": [45.52, -122.68], "san diego": [32.72, -117.16], "san jose": [37.34, -121.89],
  "san juan": [18.47, -66.11], schaumburg: [42.03, -88.08], seattle: [47.61, -122.33], sheridan: [44.8, -106.96],
  "springfield, mo": [37.21, -93.29], sunnyvale: [37.37, -122.04], troy: [42.61, -83.15], "vancouver, bc": [49.28, -123.12],
  "walnut creek": [37.91, -122.06], waltham: [42.38, -71.24], "washington, dc": [38.91, -77.04], winfield: [40.91, -76.88],
  albuquerque: [35.08, -106.65], baltimore: [39.29, -76.61], "bellevue, wa": [47.61, -122.2], bethesda: [38.98, -77.1],
  "beverly hills": [34.07, -118.4], "blue springs": [39.02, -94.28], bolingbrook: [41.7, -88.07], carlsbad: [33.16, -117.35],
  carson: [33.83, -118.28], cleveland: [41.5, -81.69], clifton: [40.86, -74.16], "columbus, oh": [39.96, -83.0],
  coronado: [32.69, -117.18], "cranberry township": [40.68, -80.1],
  london: [51.51, -0.13], exeter: [50.72, -3.53], "high wycombe": [51.63, -0.75], "birmingham, uk": [52.49, -1.89],
  ghent: [51.05, 3.72], brussels: [50.85, 4.35], "hørsholm": [55.88, 12.5], billund: [55.73, 9.11], linkoping: [58.41, 15.62],
  stockholm: [59.33, 18.07], paris: [48.86, 2.35], barcelona: [41.39, 2.17], singapore: [1.35, 103.82],
  sydney: [-33.87, 151.21], "newington nsw": [-33.84, 151.06], auckland: [-36.85, 174.76],
};

function coords(city: string | null): [number, number] | null {
  if (!city) return null;
  const clean = city.toLowerCase().split(/[(;]/)[0].replace(/\./g, "").trim();
  const parts = clean.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  return CITY[`${parts[0]}, ${parts[1] ?? ""}`] ?? CITY[parts[0]] ?? null;
}

// Great-circle miles from home, or null when either place is unknown.
export function milesFrom(home: [number, number] | null, city: string | null): number | null {
  const c = coords(city);
  if (!c || !home) return null;
  const rad = (d: number) => (d * Math.PI) / 180;
  const [la1, lo1] = home;
  const [la2, lo2] = c;
  const a = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(lo2 - lo1) / 2) ** 2;
  return Math.round(3959 * 2 * Math.asin(Math.sqrt(a)));
}

export const POSITIONS = {
  target: "Roles you want",
  senior: "Senior or lead",
  other: "Other",
} as const;
export type Position = keyof typeof POSITIONS;

// A role can be in more than one group. "Other" is everything in neither.
export function positionsOf(role: string | null, titles: string[]): Position[] {
  const t = (role ?? "").toLowerCase();
  const out: Position[] = [];
  if (titles.some((x) => x && t.includes(x.toLowerCase()))) out.push("target");
  if (/\b(senior|sr|lead|staff|principal)\b/.test(t)) out.push("senior");
  return out.length ? out : ["other"];
}
