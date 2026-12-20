// The example programs, read from programs/ so the UI and scripts/verify-presets.mjs share them.
import data from "../programs/presets.json";

export type Variant = "bug" | "fix";

export interface Preset {
  id: string;
  title: string;
  summary: string;
  bug: { file: string; point: string; source: string };
  fix: { file: string; point: string; source: string };
}

const sources = import.meta.glob<string>("../programs/*.ts", { query: "?raw", import: "default", eager: true });

const read = (file: string) => {
  const source = sources[`../programs/${file}`];
  if (source === undefined) throw new Error(`programs/${file} がありません`);
  return source;
};

export const PRESETS: Preset[] = data.map((preset) => ({
  id: preset.id,
  title: preset.title,
  summary: preset.summary,
  bug: { file: preset.bug.file, point: preset.bug.point, source: read(preset.bug.file) },
  fix: { file: preset.fix.file, point: preset.fix.point, source: read(preset.fix.file) },
}));

export const DEFAULT_PRESET_ID = "inventory";

export const findPreset = (id: string | undefined) => PRESETS.find((preset) => preset.id === id);
