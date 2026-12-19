export type UnitFamily = "mass" | "volume" | "count" | "other";

export type UnitGroup = {
  label: string;
  units: string[];
};

// Keep these canonical names in sync with the unit tables in server/recipe-store.js.
export const UNIT_GROUPS: UnitGroup[] = [
  { label: "Weight", units: ["g", "kg", "mg", "oz", "lb"] },
  { label: "Volume", units: ["ml", "l", "tsp", "tbsp", "cup", "fl oz", "pint", "quart", "gallon"] },
  { label: "Count", units: ["piece", "slice", "clove", "can", "package", "pinch", "bunch", "sprig", "stick", "head"] },
];

const MASS_UNITS = new Set(UNIT_GROUPS[0].units);
const VOLUME_UNITS = new Set(UNIT_GROUPS[1].units);
const COUNT_UNITS = new Set(UNIT_GROUPS[2].units);
const ALL_UNITS = new Set(UNIT_GROUPS.flatMap((group) => group.units));

const UNIT_ALIASES: Record<string, string> = {
  gram: "g",
  grams: "g",
  kilogram: "kg",
  kilograms: "kg",
  kilo: "kg",
  kilos: "kg",
  milligram: "mg",
  milligrams: "mg",
  ounce: "oz",
  ounces: "oz",
  pound: "lb",
  pounds: "lb",
  lbs: "lb",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  cups: "cup",
  floz: "fl oz",
  "fluid ounce": "fl oz",
  "fluid ounces": "fl oz",
  pints: "pint",
  quarts: "quart",
  gallons: "gallon",
  pieces: "piece",
  unit: "piece",
  units: "piece",
  slices: "slice",
  cloves: "clove",
  cans: "can",
  packages: "package",
  pkg: "package",
  pinches: "pinch",
  bunches: "bunch",
  sprigs: "sprig",
  sticks: "stick",
  heads: "head",
};

export function normalizeUnit(unit: string) {
  const text = String(unit ?? "")
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
  return UNIT_ALIASES[text] ?? text;
}

export function unitFamily(unit: string): UnitFamily {
  const canonical = normalizeUnit(unit);
  if (MASS_UNITS.has(canonical)) return "mass";
  if (VOLUME_UNITS.has(canonical)) return "volume";
  if (COUNT_UNITS.has(canonical)) return "count";
  return "other";
}

export function isConvertibleUnit(unit: string) {
  const family = unitFamily(unit);
  return family === "mass" || family === "volume";
}

export function compatibleUnits(unit: string): string[] {
  const family = unitFamily(unit);
  if (family === "mass") return UNIT_GROUPS[0].units;
  if (family === "volume") return UNIT_GROUPS[1].units;
  return [];
}

export function isKnownUnit(unit: string) {
  return ALL_UNITS.has(normalizeUnit(unit));
}

/**
 * You › Units (DESIGN.md 2.10): how amounts are shown. "us" shows metric weights and volumes in
 * oz / lb and tsp / tbsp / cups; "metric" shows US ones in g / kg and ml / l. Units already in the
 * chosen system, spoons in metric, counts and unknown units stay as written, and weight never turns
 * into volume. Only the display changes: the recipe keeps what was written.
 */
export type UnitSystem = "us" | "metric";

// Grams and millilitres per unit (as in server/recipe-store.js).
const GRAMS: Record<string, number> = { g: 1, kg: 1000, mg: 0.001, oz: 28.349523125, lb: 453.59237 };
const MILLILITRES: Record<string, number> = {
  ml: 1,
  l: 1000,
  tsp: 4.92892159375,
  tbsp: 14.78676478125,
  cup: 236.5882365,
  "fl oz": 29.5735295625,
  pint: 473.176473,
  quart: 946.352946,
  gallon: 3785.411784,
};
const US_UNITS = new Set(["oz", "lb", "tsp", "tbsp", "cup", "fl oz", "pint", "quart", "gallon"]);
// Spoons are used everywhere, so the metric view keeps them.
const METRIC_KEEPS = new Set(["g", "kg", "mg", "ml", "l", "tsp", "tbsp"]);

const roundTo = (value: number, step: number) => Math.round(value / step) * step || step;

/** The amount and unit to show for a system, or the written ones when nothing should change. */
export function displayAmount(amount: number | null, unit: string, system: UnitSystem | null): { amount: number | null; unit: string } {
  const written = { amount, unit };
  if (!system || amount == null || !(amount > 0) || !unit) return written;
  const canonical = normalizeUnit(unit);
  if (system === "us" ? US_UNITS.has(canonical) : METRIC_KEEPS.has(canonical)) return written;
  const grams = GRAMS[canonical];
  const ml = MILLILITRES[canonical];
  if (grams != null) {
    const g = amount * grams;
    if (system === "metric") {
      return g >= 1000 ? { amount: Math.round(g / 10) / 100, unit: "kg" } : { amount: g >= 100 ? roundTo(g, 5) : g >= 10 ? Math.round(g) : Math.round(g * 10) / 10, unit: "g" };
    }
    const oz = g / GRAMS.oz;
    if (oz >= 16) return { amount: roundTo(g / GRAMS.lb, 0.25), unit: "lb" };
    return { amount: oz >= 10 ? Math.round(oz) : roundTo(oz, 0.25), unit: "oz" };
  }
  if (ml != null) {
    const v = amount * ml;
    if (system === "metric") {
      return v >= 1000 ? { amount: Math.round(v / 10) / 100, unit: "l" } : { amount: v >= 100 ? roundTo(v, 5) : v >= 10 ? Math.round(v) : Math.round(v * 10) / 10, unit: "ml" };
    }
    if (v < MILLILITRES.tbsp) return { amount: roundTo(v / MILLILITRES.tsp, 0.25), unit: "tsp" };
    if (v < MILLILITRES.cup / 4) return { amount: roundTo(v / MILLILITRES.tbsp, 0.5), unit: "tbsp" };
    return { amount: roundTo(v / MILLILITRES.cup, 0.25), unit: "cup" };
  }
  return written;
}
