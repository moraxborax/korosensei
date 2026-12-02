import { exportToBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { getViewportSceneRect } from "@/lib/canvas/layout";
import type { BoardVisionSnapshot } from "@/lib/types/korosensei";

const MAX_SNAPSHOT_DIMENSION = 1280;

async function resizeBlobToDataUrl(
  blob: Blob,
  maxDim = MAX_SNAPSHOT_DIMENSION,
): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not acquire 2D canvas context for board snapshot.");
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export async function captureBoardSnapshot(
  api: ExcalidrawImperativeAPI,
  sceneVersion: number,
): Promise<BoardVisionSnapshot | null> {
  const elements = api.getSceneElements().filter((el) => !el.isDeleted);
  const appState = api.getAppState();
  const files = api.getFiles();
  const viewport = getViewportSceneRect(appState);

  if (elements.length === 0) {
    // Return a tiny blank snapshot so the model knows the board is currently empty.
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = appState.theme === "dark" ? "#121212" : "#fcfcfd";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = appState.theme === "dark" ? "#64748b" : "#94a3b8";
      ctx.font = "16px sans-serif";
      ctx.fillText("Empty whiteboard", 24, 40);
    }
    return {
      pngDataUrl: canvas.toDataURL("image/png"),
      sceneVersion,
      capturedAt: Date.now(),
      viewport: {
        x: Math.round(viewport.minX),
        y: Math.round(viewport.minY),
        width: Math.round(viewport.width),
        height: Math.round(viewport.height),
        zoom: Number((appState.zoom?.value || 1).toFixed(2)),
      },
    };
  }

  const blob = await exportToBlob({
    elements,
    appState: {
      ...appState,
      exportWithDarkMode: appState.theme === "dark",
      exportBackground: true,
    },
    files,
    mimeType: "image/png",
    exportPadding: 24,
  });

  const pngDataUrl = await resizeBlobToDataUrl(blob);

  return {
    pngDataUrl,
    sceneVersion,
    capturedAt: Date.now(),
    viewport: {
      x: Math.round(viewport.minX),
      y: Math.round(viewport.minY),
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
      zoom: Number((appState.zoom?.value || 1).toFixed(2)),
    },
  };
}

export interface SceneElementSummary {
  id: string;
  type: ExcalidrawElement["type"];
  x: number;
  y: number;
  width: number;
  height: number;
  author: "agent" | "student";
  text?: string;
  name?: string;
  embedKind?: string;
}

export function buildCompactSceneIndex(
  api: ExcalidrawImperativeAPI,
  focusFrameOrQuery?: string,
): {
  elementCount: number;
  viewport: { x: number; y: number; width: number; height: number; zoom: number };
  elements: SceneElementSummary[];
  summaryText: string;
} {
  const allActive = api.getSceneElements().filter((el) => !el.isDeleted);
  const appState = api.getAppState();
  const viewportRect = getViewportSceneRect(appState);

  const textByContainer = new Map<string, string>();
  for (const el of allActive) {
    if (el.type === "text" && el.containerId) {
      textByContainer.set(el.containerId, el.text);
    }
  }

  let summaries: SceneElementSummary[] = allActive
    .filter((el) => !(el.type === "text" && el.containerId))
    .map((el) => {
      const custom = (el.customData ?? {}) as Record<string, unknown>;
      const author: "agent" | "student" =
        custom.author === "agent" ? "agent" : "student";
      const text =
        el.type === "text"
          ? el.text
          : textByContainer.get(el.id) ||
            (typeof custom.title === "string" ? custom.title : undefined);

      return {
        id: el.id,
        type: el.type,
        x: Math.round(el.x),
        y: Math.round(el.y),
        width: Math.round(el.width),
        height: Math.round(el.height),
        author,
        ...(text ? { text: text.slice(0, 120) } : {}),
        ...(el.type === "frame" && el.name ? { name: el.name } : {}),
        ...(typeof custom.korosenseiEmbedType === "string"
          ? { embedKind: custom.korosenseiEmbedType }
          : {}),
      };
    });

  if (focusFrameOrQuery) {
    const q = focusFrameOrQuery.toLowerCase();
    const filtered = summaries.filter(
      (s) =>
        s.text?.toLowerCase().includes(q) ||
        s.name?.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q),
    );
    if (filtered.length > 0) {
      summaries = filtered;
    }
  }

  // Keep payload compact for LLM context
  const capped = summaries.slice(-80);
  const viewport = {
    x: Math.round(viewportRect.minX),
    y: Math.round(viewportRect.minY),
    width: Math.round(viewportRect.width),
    height: Math.round(viewportRect.height),
    zoom: Number((appState.zoom?.value || 1).toFixed(2)),
  };

  const studentItems = capped.filter((s) => s.author === "student");
  const agentItems = capped.filter((s) => s.author === "agent");

  const summaryText =
    `Board has ${allActive.length} active elements ` +
    `(${studentItems.length} student, ${agentItems.length} teacher shown). ` +
    `Viewport: x=${viewport.x}, y=${viewport.y}, w=${viewport.width}, h=${viewport.height}, zoom=${viewport.zoom}.`;

  return {
    elementCount: allActive.length,
    viewport,
    elements: capped,
    summaryText,
  };
}
