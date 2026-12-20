// Starts the checker worker, runs one check at a time, and stops it on request or timeout.
import type { CheckLimits, CheckOutcome, Phase, WorkerRequest, WorkerResponse } from "./protocol";

export interface EngineEvents {
  onPhase: (phase: Phase, loadedBytes?: number) => void;
  onReady: (hostMs: number) => void;
  onUnloaded: (message: string) => void;
}

export interface RunOptions {
  source: string;
  fileName?: string;
  limits: CheckLimits;
  timeoutMs: number;
}

interface Pending {
  id: number;
  resolve: (outcome: CheckOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

export const createChecker = (events: EngineEvents) => {
  let worker: Worker | undefined;
  let pending: Pending | undefined;
  let nextId = 1;

  const finish = (outcome: CheckOutcome) => {
    const current = pending;
    if (current === undefined) return;
    pending = undefined;
    clearTimeout(current.timer);
    current.resolve(outcome);
  };

  const getWorker = () => {
    if (worker !== undefined) return worker;
    const started = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    started.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.kind === "progress") {
        if (message.id === undefined || message.id === pending?.id) events.onPhase(message.phase, message.loadedBytes);
      } else if (message.kind === "ready") {
        events.onReady(message.hostMs);
      } else if (message.kind === "unloaded") {
        events.onUnloaded(message.message);
        finish({ status: "error", title: "検査エンジンを読み込めませんでした", detail: message.message, invariants: [], trace: [] });
      } else if (message.id === pending?.id) {
        finish(message.outcome);
      }
    };
    started.onerror = (event) => {
      event.preventDefault();
      terminate();
      finish({
        status: "error",
        title: "検査器が止まりました",
        detail: event.message || "メモリが足りなくなった可能性があります。状態を減らしてもう一度試してください。",
        invariants: [],
        trace: [],
      });
    };
    worker = started;
    return started;
  };

  const send = (request: WorkerRequest) => getWorker().postMessage(request);

  const terminate = () => {
    worker?.terminate();
    worker = undefined;
  };

  /** Stops a running check. The next check starts a new worker, which loads the engine again. */
  const stop = () => {
    if (pending === undefined) return;
    terminate();
    finish({ status: "stopped", title: "検査を中止しました", invariants: [], trace: [] });
  };

  return {
    /** Loads the engine in the background so the first check starts sooner. */
    warmup: () => send({ kind: "warmup" }),
    run: (options: RunOptions) =>
      new Promise<CheckOutcome>((resolve) => {
        if (pending !== undefined) stop();
        const id = nextId++;
        const timer = setTimeout(() => {
          terminate();
          finish({
            status: "limit",
            title: `${Math.round(options.timeoutMs / 1000)} 秒以内に終わらなかったため、検査を止めました`,
            detail: "状態が多すぎる可能性があります。定数や呼び出し回数の上限を小さくして試してください。",
            invariants: [],
            trace: [],
          });
        }, options.timeoutMs);
        pending = { id, resolve, timer };
        send({ kind: "check", id, source: options.source, fileName: options.fileName ?? "program.ts", limits: options.limits });
      }),
    stop,
    get isRunning() {
      return pending !== undefined;
    },
  };
};

export type Checker = ReturnType<typeof createChecker>;
