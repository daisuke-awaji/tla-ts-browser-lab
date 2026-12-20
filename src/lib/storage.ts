// What the page remembers between visits: the last preset and variant, and edited code.

export interface Saved {
  presetId?: string;
  variant?: "bug" | "fix";
  /** Edited code by `presetId:variant`. */
  drafts: Record<string, string>;
}

export const STORAGE_KEY = "tla-ts-browser-lab:v1";

/** Reads saved data, ignoring anything malformed. */
export const parseSaved = (text: string | null | undefined): Saved => {
  const saved: Saved = { drafts: {} };
  if (text === null || text === undefined || text === "") return saved;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return saved;
  }
  if (typeof data !== "object" || data === null) return saved;
  const record = data as Record<string, unknown>;
  if (typeof record.presetId === "string") saved.presetId = record.presetId;
  if (record.variant === "bug" || record.variant === "fix") saved.variant = record.variant;
  if (typeof record.drafts === "object" && record.drafts !== null) {
    for (const [key, value] of Object.entries(record.drafts)) if (typeof value === "string") saved.drafts[key] = value;
  }
  return saved;
};

export const loadSaved = (): Saved => {
  try {
    return parseSaved(localStorage.getItem(STORAGE_KEY));
  } catch {
    return { drafts: {} };
  }
};

export const storeSaved = (saved: Saved) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Private browsing or a full storage: keeping the code for this visit only is fine.
  }
};
