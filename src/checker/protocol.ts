// Messages between the page and the checker worker.
import type { StateGraphData } from "../lib/graph";
import type { RawStep } from "../lib/trace";

export type Phase = "loading" | "preparing" | "compiling" | "checking" | "graphing";

export type OutcomeStatus =
  /** Every reachable state satisfies every invariant. */
  | "passed"
  /** An invariant (or another property) is false in a reachable state. */
  | "violated"
  /** The program threw while the checker ran it. */
  | "thrown"
  /** The check ran but had nothing to check: no invariant or no exported function. */
  | "nothing"
  /** The check stopped at the state, memory, or time budget. */
  | "limit"
  /** The user stopped the check. */
  | "stopped"
  /** TypeScript couldn't be compiled, or the checker failed. */
  | "error";

export interface CheckOutcome {
  status: OutcomeStatus;
  title: string;
  detail?: string;
  invariant?: string;
  invariants: string[];
  distinctStates?: number;
  generatedStates?: number;
  depth?: number;
  compileMs?: number;
  checkMs?: number;
  trace: RawStep[];
  graph?: StateGraphData;
  graphNote?: string;
  tla?: { main: string; config: string; programCode: string | undefined };
}

export interface CheckLimits {
  /** How many states the graph shows at most; a larger search leaves it out. */
  graphStates: number;
  /** TLA-ts's budget of stored values, about states × (variables + 1). */
  storedValues: number;
  /** TLA-ts's budget of heap objects while it runs the program. */
  heapObjects: number;
}

export type WorkerRequest =
  | { kind: "warmup" }
  | { kind: "check"; id: number; source: string; fileName: string; limits: CheckLimits };

export type WorkerResponse =
  | { kind: "progress"; id: number | undefined; phase: Phase; loadedBytes?: number }
  | { kind: "ready"; hostMs: number }
  | { kind: "outcome"; id: number; outcome: CheckOutcome }
  | { kind: "unloaded"; message: string };
