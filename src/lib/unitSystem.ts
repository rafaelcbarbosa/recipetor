/**
 * You › Units (DESIGN.md 2.10): As written (null), US or International. Kept on this device and
 * applied at once everywhere amounts are shown.
 */
import { useEffect, useState } from "react";
import type { UnitSystem } from "../units.ts";

export type UnitSetting = UnitSystem | null;

const SETTING_KEY = "recipetor_units";
const listeners = new Set<() => void>();

function stored(): UnitSetting {
  try {
    const value = localStorage.getItem(SETTING_KEY);
    return value === "us" || value === "metric" ? value : null;
  } catch {
    return null;
  }
}

let setting: UnitSetting = typeof localStorage === "undefined" ? null : stored();

export function unitSetting(): UnitSetting {
  return setting;
}

export function setUnitSetting(value: UnitSetting) {
  if (value === setting) return;
  setting = value;
  try {
    if (value) localStorage.setItem(SETTING_KEY, value);
    else localStorage.removeItem(SETTING_KEY);
  } catch {
    // Private mode: the choice lasts until the app is closed.
  }
  listeners.forEach((listener) => listener());
}

/** The setting, redrawing when it changes. */
export function useUnitSetting(): UnitSetting {
  const [value, setValue] = useState<UnitSetting>(() => setting);
  useEffect(() => {
    const update = () => setValue(setting);
    update();
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);
  return value;
}
