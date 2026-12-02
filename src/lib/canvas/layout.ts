import type { AppState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export type PlacementMode =
  | "auto_right"
  | "auto_below"
  | "viewport_center"
  | "exact";

const PADDING = 72;

export function getElementBBox(el: ExcalidrawElement): BBox {
  const minX = el.x;
  const minY = el.y;
  const width = Math.max(el.width ?? 0, 1);
  const height = Math.max(el.height ?? 0, 1);
  return {
    minX,
    minY,
    maxX: minX + width,
    maxY: minY + height,
    width,
    height,
  };
}

export function getElementsBBox(elements: readonly ExcalidrawElement[]): BBox | null {
  const active = elements.filter((el) => !el.isDeleted);
  if (active.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of active) {
    const b = getElementBBox(el);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function getViewportSceneRect(appState: AppState): BBox {
  const zoom = appState.zoom?.value || 1;
  const width = (appState.width || 1000) / zoom;
  const height = (appState.height || 700) / zoom;
  const minX = -appState.scrollX;
  const minY = -appState.scrollY;
  return {
    minX,
    minY,
    maxX: minX + width,
    maxY: minY + height,
    width,
    height,
  };
}

function boxesOverlap(a: BBox, b: BBox, margin = 24): boolean {
  return !(
    a.maxX + margin <= b.minX ||
    a.minX >= b.maxX + margin ||
    a.maxY + margin <= b.minY ||
    a.minY >= b.maxY + margin
  );
}

/**
 * Finds a clean, non-overlapping origin `(x, y)` for a new block of size `blockWidth x blockHeight`.
 */
export function resolvePlacementOrigin(opts: {
  elements: readonly ExcalidrawElement[];
  appState: AppState;
  placement: PlacementMode;
  blockWidth: number;
  blockHeight: number;
  anchorElementId?: string;
}): { x: number; y: number } {
  const { elements, appState, placement, blockWidth, blockHeight, anchorElementId } = opts;
  if (placement === "exact") {
    return { x: 0, y: 0 };
  }

  const active = elements.filter((el) => !el.isDeleted);
  const viewport = getViewportSceneRect(appState);

  if (active.length === 0) {
    return {
      x: Math.round(viewport.minX + Math.max(40, (viewport.width - blockWidth) / 2)),
      y: Math.round(viewport.minY + Math.max(40, (viewport.height - blockHeight) / 2)),
    };
  }

  const existingBoxes = active.map(getElementBBox);
  const anchorEl = anchorElementId
    ? active.find((el) => el.id === anchorElementId)
    : undefined;
  const sceneBox = anchorEl
    ? getElementBBox(anchorEl)
    : (getElementsBBox(active) as BBox);

  let candidateX: number;
  let candidateY: number;

  if (placement === "viewport_center") {
    candidateX = viewport.minX + (viewport.width - blockWidth) / 2;
    candidateY = viewport.minY + (viewport.height - blockHeight) / 2;
  } else if (placement === "auto_below") {
    candidateX = anchorEl ? sceneBox.minX : Math.max(sceneBox.minX, viewport.minX + 48);
    candidateY = sceneBox.maxY + PADDING;
  } else {
    // auto_right
    candidateX = sceneBox.maxX + PADDING;
    candidateY = anchorEl ? sceneBox.minY : Math.max(sceneBox.minY, viewport.minY + 48);
  }

  // Nudge cleanly if candidate overlaps any existing element
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidateBox: BBox = {
      minX: candidateX,
      minY: candidateY,
      maxX: candidateX + blockWidth,
      maxY: candidateY + blockHeight,
      width: blockWidth,
      height: blockHeight,
    };

    const collider = existingBoxes.find((b) => boxesOverlap(candidateBox, b));
    if (!collider) break;

    if (placement === "auto_below") {
      candidateY = collider.maxY + PADDING;
    } else {
      candidateX = collider.maxX + PADDING;
    }
  }

  return {
    x: Math.round(candidateX),
    y: Math.round(candidateY),
  };
}
