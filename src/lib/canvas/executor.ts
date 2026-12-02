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

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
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
      const args = input as InspectBoardInput;
      const snapshot = await captureBoardSnapshot(api, ctx.getSceneVersion());
      if (snapshot) {
        ctx.setPendingVisionSnapshot(snapshot);
      }
      const index = buildCompactSceneIndex(api, args.focusFrameOrQuery);
      return {
        status: "captured",
        reason: args.reason,
        ...index,
        note: "A high-detail PNG snapshot of the current board has been attached to the next step for visual inspection.",
      };
    }

    case "draw_shapes": {
      const args = input as DrawShapesInput;
      const shapes = args.shapes;

      // Estimate local block dimensions before placing
      let localMinX = Infinity;
      let localMinY = Infinity;
      let localMaxX = -Infinity;
      let localMaxY = -Infinity;
      for (const s of shapes) {
        const w = s.width ?? (s.type === "text" ? 180 : 160);
        const h = s.height ?? (s.type === "text" ? 40 : 80);
        localMinX = Math.min(localMinX, s.x);
        localMinY = Math.min(localMinY, s.y);
        localMaxX = Math.max(localMaxX, s.x + w);
        localMaxY = Math.max(localMaxY, s.y + h);
      }
      const blockWidth = Math.max(240, localMaxX - localMinX);
      const blockHeight = Math.max(160, localMaxY - localMinY);

      const origin = resolvePlacementOrigin({
        elements: api.getSceneElements(),
        appState: api.getAppState(),
        placement: args.placement,
        blockWidth,
        blockHeight,
        anchorElementId: args.anchorElementId,
      });

      const offsetX = args.placement === "exact" ? 0 : origin.x - localMinX;
      const offsetY = args.placement === "exact" ? 0 : origin.y - localMinY;

      const localToActualId = new Map<string, string>();
      for (const s of shapes) {
        if (s.id) {
          localToActualId.set(s.id, makeId("ks"));
        }
      }

      const skeletons: ExcalidrawElementSkeleton[] = [];
      const groupId = makeId("grp");

      for (const s of shapes) {
        const actualId = s.id ? localToActualId.get(s.id)! : makeId("ks");
        const x = s.x + offsetX;
        const y = s.y + offsetY;

        if (s.type === "text") {
          skeletons.push({
            id: actualId,
            type: "text",
            x,
            y,
            text: s.text ?? "Note",
            fontSize: s.fontSize ?? 20,
            strokeColor: s.strokeColor ?? "#1e293b",
            customData: { author: "agent", groupId },
          });
          continue;
        }

        if (s.type === "arrow" || s.type === "line") {
          const endDx = s.endX ?? 120;
          const endDy = s.endY ?? 0;
          const startBindingId = s.startId
            ? localToActualId.get(s.startId) ?? s.startId
            : undefined;
          const endBindingId = s.endId
            ? localToActualId.get(s.endId) ?? s.endId
            : undefined;

          const linearSkeleton: ExcalidrawElementSkeleton = {
            id: actualId,
            type: s.type,
            x,
            y,
            points: [
              [0, 0],
              [endDx, endDy],
            ],
            strokeColor: s.strokeColor ?? "#334155",
            strokeWidth: s.strokeWidth ?? 2,
            strokeStyle: s.strokeStyle ?? "solid",
            ...(s.type === "arrow"
              ? {
                  startArrowhead:
                    s.startArrowhead === "none" ? null : (s.startArrowhead ?? null),
                  endArrowhead:
                    s.endArrowhead === "none" ? null : (s.endArrowhead ?? "arrow"),
                  ...(s.text ? { label: { text: s.text, fontSize: s.fontSize ?? 16 } } : {}),
                  ...(startBindingId ? { start: { id: startBindingId } } : {}),
                  ...(endBindingId ? { end: { id: endBindingId } } : {}),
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
          width: s.width ?? 180,
          height: s.height ?? 84,
          strokeColor: s.strokeColor ?? "#1e293b",
          backgroundColor: s.backgroundColor ?? "#eef2ff",
          fillStyle: s.fillStyle ?? "solid",
          strokeStyle: s.strokeStyle ?? "solid",
          strokeWidth: s.strokeWidth ?? 2,
          ...(s.text
            ? {
                label: {
                  text: s.text,
                  fontSize: s.fontSize ?? 18,
                },
              }
            : {}),
          customData: { author: "agent", groupId },
        });
      }

      let created = convertToExcalidrawElements(skeletons, {
        regenerateIds: false,
      }) as ExcalidrawElement[];

      if (args.title) {
        const frameChildIds = created.map((el) => el.id);
        const bbox = getElementsBBox(created);
        if (bbox) {
          const frameSkeleton: ExcalidrawElementSkeleton = {
            id: makeId("frame"),
            type: "frame",
            name: args.title,
            children: frameChildIds,
            x: bbox.minX - 28,
            y: bbox.minY - 40,
            width: bbox.width + 56,
            height: bbox.height + 68,
            customData: { author: "agent", groupId },
          };
          const [frameEl] = convertToExcalidrawElements([frameSkeleton], {
            regenerateIds: false,
          }) as ExcalidrawElement[];
          if (frameEl) {
            created = created.map((el) => ({
              ...el,
              frameId: frameEl.id,
            })) as ExcalidrawElement[];
            created.unshift(frameEl);
          }
        }
      }

      appendElementsToScene(api, created, args.focusCamera);
      const resultBBox = getElementsBBox(created);

      return {
        status: "drawn",
        count: created.length,
        elementIds: created.map((el) => el.id),
        bounds: resultBBox,
      };
    }

    case "draw_mermaid_diagram": {
      const args = input as DrawMermaidInput;
      const parsed = await parseMermaidToExcalidraw(args.mermaidCode, {
        themeVariables: { fontSize: "18px" },
      });

      let converted = convertToExcalidrawElements(
        parsed.elements as ExcalidrawElementSkeleton[],
        { regenerateIds: true },
      ) as ExcalidrawElement[];

      if (parsed.files && Object.keys(parsed.files).length > 0) {
        api.addFiles(Object.values(parsed.files) as BinaryFileData[]);
      }

      const rawBBox = getElementsBBox(converted);
      if (rawBBox) {
        const origin = resolvePlacementOrigin({
          elements: api.getSceneElements(),
          appState: api.getAppState(),
          placement: args.placement,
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

      if (args.title) {
        const bbox = getElementsBBox(converted);
        if (bbox) {
          const [frameEl] = convertToExcalidrawElements(
            [
              {
                id: makeId("frame"),
                type: "frame",
                name: args.title,
                children: converted.map((el) => el.id),
                x: bbox.minX - 28,
                y: bbox.minY - 40,
                width: bbox.width + 56,
                height: bbox.height + 68,
                customData: { author: "agent" },
              },
            ],
            { regenerateIds: false },
          ) as ExcalidrawElement[];
          if (frameEl) {
            converted = converted.map((el) => ({
              ...el,
              frameId: frameEl.id,
            })) as ExcalidrawElement[];
            converted.unshift(frameEl);
          }
        }
      }

      appendElementsToScene(api, converted, args.focusCamera);
      return {
        status: "drawn",
        count: converted.length,
        elementIds: converted.map((el) => el.id),
        bounds: getElementsBBox(converted),
      };
    }

    case "embed_animation": {
      const args = input as EmbedAnimationInput;
      const animId = makeId("anim");
      const entry: AnimationEntry = {
        id: animId,
        title: args.title,
        description: args.description,
        htmlCode: args.htmlCode,
        width: args.width,
        height: args.height,
        createdAt: Date.now(),
      };
      ctx.registerAnimation(entry);

      const origin = resolvePlacementOrigin({
        elements: api.getSceneElements(),
        appState: api.getAppState(),
        placement: args.placement,
        blockWidth: args.width,
        blockHeight: args.height,
      });

      const [embedEl] = restoreElements(
        [
          {
            id: makeId("embed"),
            type: "embeddable",
            x: origin.x,
            y: origin.y,
            width: args.width,
            height: args.height,
            link: `https://korosensei.local/animation/${animId}`,
            strokeColor: "#6366f1",
            backgroundColor: "#ffffff",
            strokeWidth: 2,
            roundness: { type: 3 },
            customData: {
              author: "agent",
              korosenseiEmbedType: "animation",
              animationId: animId,
              title: args.title,
              description: args.description,
            },
          } as unknown as ExcalidrawElement,
        ],
        null,
      );

      if (embedEl) {
        appendElementsToScene(api, [embedEl], args.focusCamera);
      }

      return {
        status: "embedded",
        animationId: animId,
        elementId: embedEl?.id,
        position: origin,
      };
    }

    case "embed_youtube_video": {
      const args = input as EmbedYouTubeInput;
      const origin = resolvePlacementOrigin({
        elements: api.getSceneElements(),
        appState: api.getAppState(),
        placement: args.placement,
        blockWidth: args.width,
        blockHeight: args.height,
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
            width: args.width,
            height: args.height,
            link: `https://korosensei.local/youtube/${args.videoId}${startQuery}`,
            strokeColor: "#e11d48",
            backgroundColor: "#ffffff",
            strokeWidth: 2,
            roundness: { type: 3 },
            customData: {
              author: "agent",
              korosenseiEmbedType: "youtube",
              videoId: args.videoId,
              title: args.title,
              channel: args.channel,
              startSeconds: args.startSeconds,
              teacherNote: args.teacherNote,
            },
          } as unknown as ExcalidrawElement,
        ],
        null,
      );

      if (embedEl) {
        appendElementsToScene(api, [embedEl], args.focusCamera);
      }

      return {
        status: "embedded",
        videoId: args.videoId,
        elementId: embedEl?.id,
        position: origin,
      };
    }

    case "annotate_elements": {
      const args = input as AnnotateElementsInput;
      const existing = api.getSceneElements().filter((el) => !el.isDeleted);
      const skeletons: ExcalidrawElementSkeleton[] = [];

      for (const ann of args.annotations) {
        const target = existing.find((el) => el.id === ann.targetElementId);
        if (!target) continue;
        const palette = COLOR_MAP[ann.color] ?? COLOR_MAP.blue;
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
      appendElementsToScene(api, created, args.focusCamera);

      return {
        status: "annotated",
        createdCount: created.length,
        elementIds: created.map((el) => el.id),
      };
    }

    case "focus_camera": {
      const args = input as FocusCameraInput;
      const existing = api.getSceneElements().filter((el) => !el.isDeleted);
      const targets =
        args.elementIds && args.elementIds.length > 0
          ? existing.filter((el) => args.elementIds!.includes(el.id))
          : existing;

      if (targets.length > 0) {
        api.scrollToContent(targets, {
          fitToContent: args.fitToContent,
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
