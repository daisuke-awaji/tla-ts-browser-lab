// The step of the counterexample that the timeline and the state graph both show.

export interface StepStore {
  readonly count: number;
  get: () => number;
  set: (index: number) => void;
  subscribe: (listener: (index: number) => void) => void;
}

export const createStepStore = (count: number, initial = 0): StepStore => {
  let current = Math.max(0, Math.min(count - 1, initial));
  const listeners: ((index: number) => void)[] = [];
  return {
    count,
    get: () => current,
    set: (index) => {
      const next = Math.max(0, Math.min(count - 1, index));
      if (next === current) return;
      current = next;
      for (const listener of listeners) listener(current);
    },
    subscribe: (listener) => {
      listeners.push(listener);
    },
  };
};
