// Pan and zoom for an SVG by changing its viewBox: drag or one finger to pan, pinch or Ctrl+wheel to zoom.
// A drag never counts as a tap, so tapping a state still works on touch screens.

export interface PanZoom {
  fit: () => void;
  zoomBy: (factor: number) => void;
  /** Moves the view so a content point is in the middle, keeping the zoom. */
  centerOn: (x: number, y: number, onlyIfHidden?: boolean) => void;
  readonly scale: number;
}

const MIN_SCALE = 0.15;
const MAX_SCALE = 4;
/** Fitting never enlarges a small graph beyond this. */
const MOST_FIT_SCALE = 1.25;
const TAP_SLOP = 6;
/** When fitting would make text smaller than this scale, the first view zooms in on `initialFocus` instead. */
const READABLE_SCALE = 0.85;

export interface PanZoomOptions {
  /** A content point to start at when the whole graph would be too small to read. */
  initialFocus?: () => { x: number; y: number } | undefined;
}

export const attachPanZoom = (
  viewport: HTMLElement,
  svg: SVGSVGElement,
  content: { width: number; height: number },
  options: PanZoomOptions = {},
): PanZoom => {
  let box = { x: 0, y: 0, width: content.width, height: content.height };
  let hasFitted = false;
  let size = { width: 0, height: 0 };
  const scale = () => (size.width === 0 ? 1 : size.width / box.width);
  const apply = () => svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.width} ${box.height}`);

  const fit = () => {
    if (size.width === 0 || size.height === 0) return;
    const fitted = Math.min(size.width / content.width, size.height / content.height, MOST_FIT_SCALE);
    const width = size.width / fitted;
    const height = size.height / fitted;
    box = { x: content.width / 2 - width / 2, y: content.height / 2 - height / 2, width, height };
    hasFitted = true;
    apply();
  };

  const showFirst = () => {
    fit();
    const focus = options.initialFocus?.();
    if (focus === undefined || scale() >= READABLE_SCALE) return;
    const width = size.width / READABLE_SCALE;
    const height = size.height / READABLE_SCALE;
    box = { x: focus.x - width / 2, y: focus.y - height * 0.35, width, height };
    apply();
  };

  /** Zooms keeping the content point under (px, py), given in pixels inside the viewport. */
  const zoomAt = (px: number, py: number, factor: number) => {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale() * factor));
    const pointX = box.x + (px / size.width) * box.width;
    const pointY = box.y + (py / size.height) * box.height;
    const width = size.width / next;
    const height = size.height / next;
    box = { x: pointX - (px / size.width) * width, y: pointY - (py / size.height) * height, width, height };
    apply();
  };

  const panBy = (dx: number, dy: number) => {
    box = { ...box, x: box.x - dx / scale(), y: box.y - dy / scale() };
    apply();
  };

  // Keep the zoom and the middle point when the viewport changes size, such as on rotation.
  new ResizeObserver(([entry]) => {
    const next = { width: entry.contentRect.width, height: entry.contentRect.height };
    if (next.width === 0 || next.height === 0) return;
    const previous = size;
    size = next;
    if (!hasFitted || previous.width === 0) return showFirst();
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const current = previous.width / box.width;
    box = { x: middle.x - next.width / current / 2, y: middle.y - next.height / current / 2, width: next.width / current, height: next.height / current };
    apply();
  }).observe(viewport);

  const pointers = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  const local = (event: PointerEvent) => {
    const rect = viewport.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const pair = () => {
    const [a, b] = [...pointers.values()];
    return { middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const onMove = (event: PointerEvent) => {
    const last = pointers.get(event.pointerId);
    if (last === undefined) return;
    const point = local(event);
    if (pointers.size === 1) {
      travelled += Math.hypot(point.x - last.x, point.y - last.y);
      panBy(point.x - last.x, point.y - last.y);
      pointers.set(event.pointerId, point);
      return;
    }
    const before = pair();
    pointers.set(event.pointerId, point);
    const after = pair();
    travelled += TAP_SLOP;
    if (before.distance > 0) zoomAt(after.middle.x, after.middle.y, after.distance / before.distance);
    panBy(after.middle.x - before.middle.x, after.middle.y - before.middle.y);
  };
  const onUp = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (pointers.size === 0) {
      viewport.classList.remove("dragging");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    }
  };
  viewport.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || (event.target as Element).closest("button")) return;
    if (pointers.size === 0) {
      travelled = 0;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    }
    pointers.set(event.pointerId, local(event));
    viewport.classList.add("dragging");
  });
  // After a drag, the click that follows is not a tap on a state.
  viewport.addEventListener(
    "click",
    (event) => {
      if (travelled > TAP_SLOP) {
        event.stopPropagation();
        event.preventDefault();
      }
    },
    true,
  );
  viewport.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(-event.deltaY * 0.01));
      else panBy(-event.deltaX, -event.deltaY);
    },
    { passive: false },
  );
  viewport.addEventListener("keydown", (event) => {
    const step = 60;
    const actions: Record<string, () => void> = {
      "+": () => zoomAt(size.width / 2, size.height / 2, 1.25),
      "=": () => zoomAt(size.width / 2, size.height / 2, 1.25),
      "-": () => zoomAt(size.width / 2, size.height / 2, 0.8),
      "0": fit,
      ArrowLeft: () => panBy(step, 0),
      ArrowRight: () => panBy(-step, 0),
      ArrowUp: () => panBy(0, step),
      ArrowDown: () => panBy(0, -step),
    };
    const action = actions[event.key];
    if (action === undefined || (event.target as Element) !== viewport) return;
    event.preventDefault();
    action();
  });

  return {
    fit,
    zoomBy: (factor) => zoomAt(size.width / 2, size.height / 2, factor),
    centerOn: (x, y, onlyIfHidden = false) => {
      if (size.width === 0) return;
      const margin = 40 / scale();
      const isVisible = x > box.x + margin && x < box.x + box.width - margin && y > box.y + margin && y < box.y + box.height - margin;
      if (onlyIfHidden && isVisible) return;
      box = { ...box, x: x - box.width / 2, y: y - box.height / 2 };
      apply();
    },
    get scale() {
      return scale();
    },
  };
};
