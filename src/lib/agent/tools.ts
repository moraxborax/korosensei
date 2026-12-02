import { z } from "zod";

export const placementModeSchema = z
  .enum(["auto_right", "auto_below", "viewport_center", "exact"])
  .default("auto_right");

export const inspectBoardInputSchema = z.object({
  reason: z
    .string()
    .describe(
      "Why you are inspecting the board (e.g. 'read student math steps', 'check layout before drawing').",
    ),
  focusFrameOrQuery: z
    .string()
    .optional()
    .describe("Optional frame name or text query to narrow scene details."),
});

export const shapeItemSchema = z.object({
  id: z
    .string()
    .optional()
    .describe("Optional local ID so arrows in the same batch can bind to this shape."),
  type: z.enum(["rectangle", "ellipse", "diamond", "text", "arrow", "line"]),
  x: z
    .number()
    .optional()
    .describe("X coordinate in local diagram space (optional for bound arrows that specify startId and endId)."),
  y: z
    .number()
    .optional()
    .describe("Y coordinate in local diagram space (optional for bound arrows that specify startId and endId)."),
  width: z.number().optional(),
  height: z.number().optional(),
  text: z
    .string()
    .optional()
    .describe("Text content for 'text' elements, or centered label inside rectangle/ellipse/diamond/arrow."),
  fontSize: z.number().min(8).max(96).optional(),
  strokeColor: z.string().optional(),
  backgroundColor: z.string().optional(),
  fillStyle: z.enum(["solid", "hachure", "cross-hatch"]).optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  strokeWidth: z.number().min(1).max(20).optional(),
  startId: z
    .string()
    .optional()
    .describe("For arrows: local or existing element ID where the arrow starts."),
  endId: z
    .string()
    .optional()
    .describe("For arrows: local or existing element ID where the arrow points."),
  endX: z
    .number()
    .optional()
    .describe("For unbound arrows/lines: X offset relative to (x, y) or absolute target X when placement is exact."),
  endY: z
    .number()
    .optional()
    .describe("For unbound arrows/lines: Y offset relative to (x, y) or absolute target Y when placement is exact."),
  startArrowhead: z.enum(["none", "arrow", "dot", "triangle"]).optional(),
  endArrowhead: z.enum(["none", "arrow", "dot", "triangle"]).optional(),
});

export const drawShapesInputSchema = z.object({
  title: z
    .string()
    .optional()
    .describe("Optional frame title wrapping this diagram block."),
  placement: placementModeSchema,
  anchorElementId: z
    .string()
    .optional()
    .describe("Optional existing element ID to place relative to."),
  shapes: z
    .array(shapeItemSchema)
    .min(1)
    .max(80)
    .describe("Array of shapes, text labels, and arrows to draw."),
  focusCamera: z.boolean().default(true),
});

export const drawMermaidInputSchema = z.object({
  title: z.string().optional().describe("Optional frame label for the diagram."),
  mermaidCode: z
    .string()
    .describe(
      "Valid Mermaid diagram syntax (flowchart TD/LR, sequenceDiagram, stateDiagram-v2, classDiagram, etc.). Keep labels concise.",
    ),
  placement: placementModeSchema,
  focusCamera: z.boolean().default(true),
});

export const embedAnimationInputSchema = z.object({
  title: z.string().describe("Short, clear title for the interactive animation widget."),
  description: z
    .string()
    .describe("1-sentence caption explaining what concept the interactive widget demonstrates."),
  htmlCode: z
    .string()
    .describe(
      "Self-contained HTML/SVG/CSS/JS snippet. Must use zero external network requests or CDNs, respond to container size (width:100%;height:100%), and include interactive controls (play/pause, reset, or parameter sliders).",
    ),
  width: z.number().min(160).max(1600).default(520),
  height: z.number().min(140).max(1200).default(380),
  placement: placementModeSchema,
  focusCamera: z.boolean().default(true),
});

export const searchYouTubeInputSchema = z.object({
  query: z
    .string()
    .min(2)
    .describe("Targeted educational search query (e.g. '3Blue1Brown Fourier Transform visual explanation')."),
  maxResults: z.number().min(1).max(8).default(5),
  duration: z.enum(["any", "short", "medium"]).default("any"),
});

export const embedYouTubeInputSchema = z.object({
  videoId: z.string().min(5).describe("Exact YouTube video ID returned by search_youtube_videos."),
  title: z.string().describe("Video title."),
  channel: z.string().default(""),
  startSeconds: z
    .number()
    .min(0)
    .optional()
    .describe("Optional start timestamp in seconds if jumping to a specific concept."),
  teacherNote: z
    .string()
    .describe("Short guidance on what to watch for in this video clip."),
  width: z.number().min(320).max(800).default(480),
  height: z.number().min(240).max(600).default(340),
  placement: placementModeSchema,
  focusCamera: z.boolean().default(true),
});

export const annotationItemSchema = z.object({
  targetElementId: z
    .string()
    .describe("ID of the student or agent element to annotate."),
  kind: z.enum(["highlight_box", "check", "correction", "callout_arrow"]),
  note: z.string().describe("Concise feedback label or correction step."),
  color: z.enum(["green", "red", "amber", "blue"]).default("blue"),
});

export const annotateElementsInputSchema = z.object({
  annotations: z.array(annotationItemSchema).min(1).max(12),
  focusCamera: z.boolean().default(true),
});

export const focusCameraInputSchema = z.object({
  elementIds: z
    .array(z.string())
    .optional()
    .describe("Element IDs to center in the viewport. Omit to fit all elements."),
  fitToContent: z.boolean().default(true),
});

export const setLessonPlanInputSchema = z.object({
  topic: z.string().describe("Current lesson topic."),
  steps: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        summary: z.string().optional(),
        status: z.enum(["pending", "active", "completed"]),
      }),
    )
    .min(1)
    .max(12),
});

export type InspectBoardInput = z.infer<typeof inspectBoardInputSchema>;
export type DrawShapesInput = z.infer<typeof drawShapesInputSchema>;
export type DrawMermaidInput = z.infer<typeof drawMermaidInputSchema>;
export type EmbedAnimationInput = z.infer<typeof embedAnimationInputSchema>;
export type SearchYouTubeInput = z.infer<typeof searchYouTubeInputSchema>;
export type EmbedYouTubeInput = z.infer<typeof embedYouTubeInputSchema>;
export type AnnotateElementsInput = z.infer<typeof annotateElementsInputSchema>;
export type FocusCameraInput = z.infer<typeof focusCameraInputSchema>;
export type SetLessonPlanInput = z.infer<typeof setLessonPlanInputSchema>;

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channel: string;
  description: string;
  duration?: string;
  url: string;
  thumbnailUrl: string;
  source: "youtube-data-api" | "youtube-web-oembed";
}
