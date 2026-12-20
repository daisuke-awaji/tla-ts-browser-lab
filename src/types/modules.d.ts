// Types for the TLA-ts source modules the worker imports through the `tla-src` alias.
// Only what this app uses is declared, so `tsc` doesn't type-check TLA-ts's own sources.

declare module "virtual:ts-libs" {
  const libraries: ReadonlyMap<string, string>;
  export default libraries;
}

declare module "tla-src/index" {
  export type Value = unknown;
  export interface TraceStep {
    action?: string;
    label?: string;
    state: Record<string, Value>;
  }
  export interface CheckResult {
    status:
      | "success"
      | "error"
      | "assumption-violation"
      | "invariant-violation"
      | "property-violation"
      | "liveness-violation"
      | "postcondition-violation"
      | "periodic-violation"
      | "deadlock";
    violation: { name: string; message?: string; trace: TraceStep[] } | undefined;
    failure: { message: string; trace: TraceStep[] } | undefined;
    generatedStates: number;
    distinctStates: number;
    depth: number;
  }
  export interface GraphState {
    fingerprint: bigint;
    level: number;
    getRecord: () => Record<string, Value>;
    getAlias: () => Record<string, Value> | undefined;
  }
  export interface StateGraph {
    addInitialState: (state: GraphState) => void;
    addStep: (state: GraphState, successor: GraphState, action: { name: string; label: string } | undefined) => void;
  }
  export const check: (options: Record<string, unknown>) => Promise<CheckResult>;
  export const formatValue: (value: Value) => string;
  export class TlaError extends Error {}
}

declare module "tla-src/errors" {
  export const isStackOverflow: (error: unknown) => boolean;
  export class TlaStackOverflowError extends Error {}
  export class TlaHeapBudgetError extends Error {}
  export class TlaStoreLimitError extends Error {}
}

declare module "tla-src/typescript/spec/api" {
  export interface JsTlaCompiled {
    name: string;
    source: string;
    config: string;
    loadModule: (name: string) => string | undefined;
    exportCounts?: unknown;
    notes: string[];
  }
  export const compileJsTla: (
    options: { source: string; fileName?: string; files?: ReadonlyMap<string, string> },
    runtime: unknown,
    sources?: { library?: unknown },
  ) => JsTlaCompiled;
}

declare module "tla-src/typescript/spec/prepare" {
  export const prepareHostRuntime: (host: unknown) => unknown;
}

declare module "tla-src/typescript/program" {
  export const createLibrary: (texts: ReadonlyMap<string, string>) => unknown;
}
