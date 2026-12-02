import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  restoreElements,
} from "@excalidraw/excalidraw";
import { parseMermaidToExcalidraw } from "@excalidraw/mermaid-to-excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type {
  BinaryFileData,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AnnotateElementsInput,
  DrawMermaidInput,
  DrawShapesInput,
  EmbedAnimationInput,
  EmbedYouTubeInput,
  FocusCameraInput,
  InspectBoardInput,
  SetLessonPlanInput,
} from "@/lib/agent/tools";
import { getElementsBBox, resolvePlacementOrigin } from "@/lib/canvas/layout";
import { buildCompactSceneIndex, captureBoardSnapshot } from "@/lib/canvas/vision";
import type {
  AnimationEntry,
  BoardVisionSnapshot,
  LessonPlan,
} from "@/lib/types/korosensei";

export interface AgentCanvasExecutionContext {
  api: ExcalidrawImperativeAPI;
  getSceneVersion: () => number;
  setPendingVisionSnapshot: (snapshot: BoardVisionSnapshot) => void;
  registerAnimation: (entry: AnimationEntry) => void;
  updateLessonPlan: (plan: LessonPlan) => void;
}

const COLOR_MAP = {
  green: { stroke: "#15803d", bg: "#dcfce7" },
  red: { stroke: "#b91c1c", bg: "#fee2e2" },
  amber: { stroke: "#b45309", bg: "#fef3c7" },
  blue: { stroke: "#1d4ed8", bg: "#dbeafe" },
} as const;

const BINDABLE_IN_BATCH_TYPES = new Set([
  "rectangle",
  "ellipse",
  "diamond",
  "text",
]);

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

async function ensureExcalidrawFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load("20px Excalifont"),
        document.fonts.load("16px Assistant"),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 1000)),
    ]);
  } catch {
    // Font preload is best-effort
  }
}

function wrapElementsWithFrame(
  elements: ExcalidrawElement[],
  title?: string,
  groupId?: string,
): ExcalidrawElement[] {
  if (!title || elements.length === 0) return elements;
  const bbox = getElementsBBox(elements);
  if (!bbox) return elements;

  const frameId = makeId("frame");
  const [frameEl] = restoreElements(
    [
      {
        id: frameId,
        type: "frame",
        name: title,
        x: bbox.minX - 28,
        y: bbox.minY - 40,
        width: Math.max(bbox.width + 56, 160),
        height: Math.max(bbox.height + 68, 120),
        customData: {
          author: "agent",
          ...(groupId ? { groupId } : {}),
        },
      } as unknown as ExcalidrawElement,
    ],
    null,
  );

  if (!frameEl) return elements;

  const framedChildren = elements.map((el) => ({
    ...el,
    frameId: frameEl.id,
  })) as ExcalidrawElement[];

  return [frameEl, ...framedChildren];
}

function appendElementsToScene(
  api: ExcalidrawImperativeAPI,
  newElements: ExcalidrawElement[],
  focusCamera: boolean,
): void {
  const existing = api.getSceneElements();
  api.updateScene({
    elements: [...existing, ...newElements],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (focusCamera && newElements.length > 0) {
    setTimeout(() => {
      api.scrollToContent(newElements, {
        fitToContent: true,
        animate: true,
        duration: 450,
      });
    }, 40);
  }
}

export async function executeClientAgentTool(
  toolName: string,
  input: unknown,
  ctx: AgentCanvasExecutionContext,
): Promise<unknown> {
  const { api } = ctx;

  switch (toolName) {
    case "inspect_board": {
      const args = (input ?? {}) as Partial<InspectBoardInput>;
      const snapshot = await captureBoardSnapshot(api, ctx.getSceneVersion());
      if (snapshot) {
        ctx.setPendingVisionSnapshot(snapshot);
      }
      const index = buildCompactSceneIndex(api, args.focusFrameOrQuery);
      return {
        status: "captured",
        reason: args.reason ?? "inspect board",
        ...index,
        note: "A high-detail PNG snapshot of the current board has been attached to the next step for visual inspection.",
      };
    }

    case "draw_shapes": {
      const args = (input ?? {}) as Partial<DrawShapesInput>;
      const shapes = Array.isArray(args.shapes) ? args.shapes : [];
      if (shapes.length === 0) {
        return {
          status: "skipped",
          reason: "No shapes provided in draw_shapes.",
        };
      }

      const placement = args.placement ?? "auto_right";
      const focusCamera = args.focusCamera ?? true;

      // Estimate local block dimensions before placing
      let localMinX = Infinity;
      let localMinY = Infinity;
      let localMaxX = -Infinity;
      let localMaxY = -Infinity;
      for (const s of shapes) {
        if (
          (s.type === "arrow" || s.type === "line") &&
          s.x === undefined &&
          s.y === undefined
        ) {
          continue;
        }
        const sx = num(s.x, 0);
        const sy = num(s.y, 0);
        const w =
          s.type === "arrow" || s.type === "line"
            ? Math.abs(num(s.endX, 120))
            : num(s.width, s.type === "text" ? 180 : 160);
        const h =
          s.type === "arrow" || s.type === "line"
            ? Math.abs(num(s.endY, 40))
            : num(s.height, s.type === "text" ? 40 : 80);
        const minShapeX =
          s.type === "arrow" || s.type === "line"
            ? Math.min(sx, sx + num(s.endX, 120))
            : sx;
        const minShapeY =
          s.type === "arrow" || s.type === "line"
            ? Math.min(sy, sy + num(s.endY, 0))
            : sy;
        localMinX = Math.min(localMinX, minShapeX);
        localMinY = Math.min(localMinY, minShapeY);
        localMaxX = Math.max(localMaxX, minShapeX + Math.max(w, 1));
        localMaxY = Math.max(localMaxY, minShapeY + Math.max(h, 1));
      }
      if (!Number.isFinite(localMinX)) localMinX = 0;
      if (!Number.isFinite(localMinY)) localMinY = 0;
      if (!Number.isFinite(localMaxX)) localMaxX = 240;
      if (!Number.isFinite(localMaxY)) localMaxY = 160;

      const blockWidth = Math.max(240, localMaxX - localMinX);
      const blockHeight = Math.max(160, localMaxY - localMinY);

      const origin = resolvePlacementOrigin({
        elements: api.getSceneElements(),
        appState: api.getAppState(),
        placement,
        blockWidth,
        blockHeight,
        anchorElementId: args.anchorElementId,
      });

      const offsetX = placement === "exact" ? 0 : origin.x - localMinX;
      const offsetY = placement === "exact" ? 0 : origin.y - localMinY;

      const localToActualId = new Map<string, string>();
      const batchBindableMap = new Map<
        string,
        { id: string; x: number; y: number; width: number; height: number }
      >();
      const existingById = new Map<string, ExcalidrawElement>();
      for (const el of api.getSceneElements()) {
        if (!el.isDeleted) existingById.set(el.id, el);
      }

      // First assign unique actual IDs and record bindable geometry
      const resolvedShapeIds: string[] = [];
      for (const s of shapes) {
        const localKey =
          typeof s.id === "string" && s.id.trim() ? s.id.trim() : undefined;
        let actualId: string;
        if (localKey && !localToActualId.has(localKey)) {
          actualId = makeId("ks");
          localToActualId.set(localKey, actualId);
        } else {
          actualId = makeId("ks");
        }
        resolvedShapeIds.push(actualId);

        if (BINDABLE_IN_BATCH_TYPES.has(s.type)) {
          const sx = num(s.x, 0) + offsetX;
          const sy = num(s.y, 0) + offsetY;
          const estimatedTextW = Math.max(
            40,
            (s.text?.length ?? 6) * (num(s.fontSize, 20) * 0.58),
          );
          const estimatedTextH = Math.max(24, num(s.fontSize, 20) * 1.4);
          const sw = num(s.width, s.type === "text" ? estimatedTextW : 180);
          const sh = num(s.height, s.type === "text" ? estimatedTextH : 84);
          const geom = { id: actualId, x: sx, y: sy, width: sw, height: sh };
          batchBindableMap.set(actualId, geom);
          if (localKey) {
            batchBindableMap.set(localKey, geom);
          }
        }
      }

      const skeletons: ExcalidrawElementSkeleton[] = [];
      const groupId = makeId("grp");

      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i];
        const actualId = resolvedShapeIds[i];
        const x = num(s.x, 0) + offsetX;
        const y = num(s.y, 0) + offsetY;

        if (s.type === "text") {
          skeletons.push({
            id: actualId,
            type: "text",
            x,
            y,
            text: s.text && s.text.length > 0 ? s.text : "Note",
            fontSize: num(s.fontSize, 20),
            strokeColor: s.strokeColor || "#1e293b",
            customData: { author: "agent", groupId },
          });
          continue;
        }

        if (s.type === "arrow" || s.type === "line") {
          const startBatchGeom = s.startId
            ? batchBindableMap.get(s.startId)
            : undefined;
          const endBatchGeom = s.endId
            ? batchBindableMap.get(s.endId)
            : undefined;
          const startExisting =
            !startBatchGeom && s.startId ? existingById.get(s.startId) : undefined;
          const endExisting =
            !endBatchGeom && s.endId ? existingById.get(s.endId) : undefined;

          const startGeom = startBatchGeom ?? startExisting;
          const endGeom = endBatchGeom ?? endExisting;

          let arrowX = x;
          let arrowY = y;
          let endDx = num(s.endX, 0);
          let endDy = num(s.endY, 0);

          if (
            startGeom &&
            endGeom &&
            s.endX === undefined &&
            s.endY === undefined
          ) {
            arrowX = startGeom.x + startGeom.width / 2;
            arrowY = startGeom.y + startGeom.height / 2;
            endDx = endGeom.x + endGeom.width / 2 - arrowX;
            endDy = endGeom.y + endGeom.height / 2 - arrowY;
          } else if (s.endX === undefined && s.endY === undefined) {
            endDx = 120;
            endDy = 0;
          }

          if (endDx === 0 && endDy === 0) {
            endDx = 120;
          }

          // Excalidraw's convertToExcalidrawElements only binds to IDs in the same batch.
          const batchStartId = startBatchGeom?.id;
          const batchEndId =
            endBatchGeom?.id && endBatchGeom.id !== batchStartId
              ? endBatchGeom.id
              : undefined;

          const linearSkeleton: ExcalidrawElementSkeleton = {
            id: actualId,
            type: s.type,
            x: arrowX,
            y: arrowY,
            points: [
              [0, 0],
              [endDx, endDy],
            ],
            strokeColor: s.strokeColor || "#334155",
            strokeWidth: num(s.strokeWidth, 2),
            strokeStyle: s.strokeStyle ?? "solid",
            ...(s.type === "arrow"
              ? {
                  startArrowhead:
                    s.startArrowhead === "none" ? null : (s.startArrowhead ?? null),
                  endArrowhead:
                    s.endArrowhead === "none" ? null : (s.endArrowhead ?? "arrow"),
                  ...(s.text
                    ? { label: { text: s.text, fontSize: num(s.fontSize, 16) } }
                    : {}),
                  ...(batchStartId ? { start: { id: batchStartId } } : {}),
                  ...(batchEndId ? { end: { id: batchEndId } } : {}),
                }
              : {}),
            customData: { author: "agent", groupId },
          };
          skeletons.push(linearSkeleton);
          continue;
        }

        skeletons.push({
          id: actualId,
          type: s.type,
          x,
          y,
          width: Math.max(num(s.width, 180), 20),
          height: Math.max(num(s.height, 84), 20),
          strokeColor: s.strokeColor || "#1e293b",
          backgroundColor: s.backgroundColor || "#eef2ff",
          fillStyle: s.fillStyle ?? "solid",
          strokeStyle: s.strokeStyle ?? "solid",
          strokeWidth: num(s.strokeWidth, 2),
          ...(s.text
            ? {
                label: {
                  text: s.text,
                  fontSize: num(s.fontSize, 18),
                },
              }
            : {}),
          customData: { author: "agent", groupId },
        });
      }

      await ensureExcalidrawFontsLoaded();

      let created = convertToExcalidrawElements(skeletons, {
        regenerateIds: false,
      }) as ExcalidrawElement[];

      created = restoreElements(created, null, {
        refreshDimensions: true,
      }) as ExcalidrawElement[];

      created = wrapElementsWithFrame(created, args.title, groupId);

      appendElementsToScene(api, created, focusCamera);
      const resultBBox = getElementsBBox(created);

      return {
        status: "drawn",
        count: created.length,
        elementIds: created.map((el) => el.id),
        bounds: resultBBox,
      };
    }

    case "draw_mermaid_diagram": {
      const args = (input ?? {}) as Partial<DrawMermaidInput>;
      const mermaidCode = args.mermaidCode?.trim();
      if (!mermaidCode) {
        return {
          status: "skipped",
          reason: "No mermaidCode provided.",
        };
      }

      const placement = args.placement ?? "auto_right";
      const focusCamera = args.focusCamera ?? true;

      await ensureExcalidrawFontsLoaded();

      const parsed = await parseMermaidToExcalidraw(mermaidCode, {
        themeVariables: { fontSize: "18px" },
      });

      let converted = convertToExcalidrawElements(
        parsed.elements as ExcalidrawElementSkeleton[],
        { regenerateIds: true },
      ) as ExcalidrawElement[];

      converted = restoreElements(converted, null, {
        refreshDimensions: true,
      }) as ExcalidrawElement[];

      if (parsed.files && Object.keys(parsed.files).length > 0) {
        api.addFiles(Object.values(parsed.files) as BinaryFileData[]);
      }

      const rawBBox = getElementsBBox(converted);
      if (rawBBox) {
        const origin = resolvePlacementOrigin({
          elements: api.getSceneElements(),
          appState: api.getAppState(),
          placement,
          blockWidth: rawBBox.width,
          blockHeight: rawBBox.height,
        });
        const dx = origin.x - rawBBox.minX;
        const dy = origin.y - rawBBox.minY;
        converted = converted.map((el) => ({
          ...el,
          x: el.x + dx,
          y: el.y + dy,
          customData: {
            ...(el.customData ?? {}),
            author: "agent",
          },
        })) as ExcalidrawElement[];
      }

      converted = wrapElementsWithFrame(converted, args.title);

      appendElementsToScene(api, converted, focusCamera);
      return {
        status: "drawn",
        count: converted.length,
        elementIds: converted.map((el) => el.id),
        bounds: getElementsBBox(converted),
      };
    }

    case "embed_animation": {
      const args = (input ?? {}) as Partial<EmbedAnimationInput>;
      const width = num(args.width, 520);
      const height = num(args.height, 380);
      const placement = args.placement ?? "auto_right";
      const focusCamera = args.focusCamera ?? true;

      const animId = makeId("anim");
      const entry: AnimationEntry = {
        id: animId,
        title: args.title || "Interactive Animation",
        description: args.description || "",
        htmlCode: args.htmlCode || "<p>Empty animation</p>",
        width,
        height,
        createdAt: Date.now(),
      };
      ctx.registerAnimation(entry);

      const origin = resolvePlacementOrigin({
        elements: api.getSceneElements(),
        appState: api.getAppState(),
        placement,
        blockWidth: width,
        blockHeight: height,
      });

      const [embedEl] = restoreElements(
        [
          {
            id: makeId("embed"),
            type: "embeddable",
            x: origin.x,
            y: origin.y,
            width,
            height,
            link: `https://korosensei.local/animation/${animId}`,
            strokeColor: "#6366f1",
            backgroundColor: "#ffffff",
            strokeWidth: 2,
            roundness: { type: 3 },
            customData: {
              author: "agent",
              korosenseiEmbedType: "animation",
              animationId: animId,
              title: entry.title,
              description: entry.description,
            },
          } as unknown as ExcalidrawElement,
        ],
        null,
      );

      if (embedEl) {
        appendElementsToScene(api, [embedEl], focusCamera);
      }

      return {
        status: "embedded",
        animationId: animId,
        elementId: embedEl?.id,
        position: origin,
      };
    }

    case "embed_youtube_video": {
      const args = (input ?? {}) as Partial<EmbedYouTubeInput>;
      if (!args.videoId) {
        return {
          status: "skipped",
          reason: "Missing videoId for embed_youtube_video.",
        };
      }

      const width = num(args.width, 480);
      const height = num(args.height, 340);
      const placement = args.placement ?? "auto_right";
      const focusCamera = args.focusCamera ?? true;

      const origin = resolvePlacementOrigin({
        elements: api.getSceneElements(),
        appState: api.getAppState(),
        placement,
        blockWidth: width,
        blockHeight: height,
      });

      const startQuery =
        typeof args.startSeconds === "number" && args.startSeconds > 0
          ? `?start=${Math.floor(args.startSeconds)}`
          : "";

      const [embedEl] = restoreElements(
        [
          {
            id: makeId("yt"),
            type: "embeddable",
            x: origin.x,
            y: origin.y,
            width,
            height,
            link: `https://korosensei.local/youtube/${args.videoId}${startQuery}`,
            strokeColor: "#e11d48",
            backgroundColor: "#ffffff",
            strokeWidth: 2,
            roundness: { type: 3 },
            customData: {
              author: "agent",
              korosenseiEmbedType: "youtube",
              videoId: args.videoId,
              title: args.title || "Recommended Video",
              channel: args.channel || "",
              startSeconds: args.startSeconds,
              teacherNote: args.teacherNote || "",
            },
          } as unknown as ExcalidrawElement,
        ],
        null,
      );

      if (embedEl) {
        appendElementsToScene(api, [embedEl], focusCamera);
      }

      return {
        status: "embedded",
        videoId: args.videoId,
        elementId: embedEl?.id,
        position: origin,
      };
    }

    case "annotate_elements": {
      const args = (input ?? {}) as Partial<AnnotateElementsInput>;
      const annotations = Array.isArray(args.annotations) ? args.annotations : [];
      const focusCamera = args.focusCamera ?? true;
      const existing = api.getSceneElements().filter((el) => !el.isDeleted);
      const skeletons: ExcalidrawElementSkeleton[] = [];

      for (const ann of annotations) {
        const target = existing.find((el) => el.id === ann.targetElementId);
        if (!target) continue;
        const palette = COLOR_MAP[ann.color ?? "blue"] ?? COLOR_MAP.blue;
        const pad = 12;

        if (ann.kind === "highlight_box" || ann.kind === "correction") {
          skeletons.push({
            id: makeId("ann_box"),
            type: "rectangle",
            x: target.x - pad,
            y: target.y - pad,
            width: Math.max(target.width, 40) + pad * 2,
            height: Math.max(target.height, 32) + pad * 2,
            strokeColor: palette.stroke,
            backgroundColor: "transparent",
            strokeStyle: ann.kind === "correction" ? "dashed" : "solid",
            strokeWidth: 3,
            customData: { author: "agent", annotates: target.id },
          });
        }

        const noteX = target.x + Math.max(target.width, 40) + 36;
        const noteY = target.y;
        const labelPrefix = ann.kind === "check" ? "✓ " : "";
        const noteId = makeId("ann_note");

        skeletons.push({
          id: noteId,
          type: "rectangle",
          x: noteX,
          y: noteY,
          width: Math.min(300, Math.max(150, ann.note.length * 9 + 32)),
          height: 56,
          strokeColor: palette.stroke,
          backgroundColor: palette.bg,
          fillStyle: "solid",
          strokeWidth: 2,
          label: {
            text: `${labelPrefix}${ann.note}`,
            fontSize: 16,
          },
          customData: { author: "agent", annotates: target.id },
        });

        if (ann.kind === "callout_arrow" || ann.kind === "correction") {
          skeletons.push({
            id: makeId("ann_arr"),
            type: "arrow",
            x: noteX,
            y: noteY + 28,
            points: [
              [0, 0],
              [-28, 0],
            ],
            strokeColor: palette.stroke,
            strokeWidth: 2,
            endArrowhead: "arrow",
            customData: { author: "agent", annotates: target.id },
          });
        }
      }

      if (skeletons.length === 0) {
        return {
          status: "skipped",
          reason: "None of the specified targetElementIds were found on the board.",
        };
      }

      const created = convertToExcalidrawElements(skeletons, {
        regenerateIds: false,
      }) as ExcalidrawElement[];
      appendElementsToScene(api, created, focusCamera);

      return {
        status: "annotated",
        createdCount: created.length,
        elementIds: created.map((el) => el.id),
      };
    }

    case "focus_camera": {
      const args = (input ?? {}) as Partial<FocusCameraInput>;
      const fitToContent = args.fitToContent ?? true;
      const existing = api.getSceneElements().filter((el) => !el.isDeleted);
      const targets =
        args.elementIds && args.elementIds.length > 0
          ? existing.filter((el) => args.elementIds!.includes(el.id))
          : existing;

      if (targets.length > 0) {
        api.scrollToContent(targets, {
          fitToContent,
          animate: true,
          duration: 500,
        });
      }
      return {
        status: "focused",
        targetCount: targets.length,
      };
    }

    case "set_lesson_plan": {
      const args = input as SetLessonPlanInput;
      ctx.updateLessonPlan({
        topic: args.topic,
        steps: args.steps,
        updatedAt: Date.now(),
      });
      return {
        status: "updated",
        topic: args.topic,
        stepCount: args.steps.length,
      };
    }

    default:
      throw new Error(`Unknown client tool: ${toolName}`);
  }
}
