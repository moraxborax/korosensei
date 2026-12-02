import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  tool,
  type UIMessage,
} from "ai";
import {
  getProviderAvailability,
  resolveAgentProvider,
} from "@/lib/agent/provider";
import { KOROSENSEI_SYSTEM_PROMPT } from "@/lib/agent/system-prompt";
import {
  annotateElementsInputSchema,
  drawMermaidInputSchema,
  drawShapesInputSchema,
  embedAnimationInputSchema,
  embedYouTubeInputSchema,
  focusCameraInputSchema,
  inspectBoardInputSchema,
  searchYouTubeInputSchema,
  setLessonPlanInputSchema,
} from "@/lib/agent/tools";
import { searchYouTubeVideos } from "@/lib/youtube/search";

export const maxDuration = 60;

export async function GET() {
  return Response.json(getProviderAvailability());
}

export async function POST(req: Request) {
  const body = (await req.json()) as {
    messages?: UIMessage[];
    provider?: string;
    modelId?: string;
    boardSummary?: string;
    boardImageDataUrl?: string;
  };

  const resolved = resolveAgentProvider({
    provider: body.provider,
    modelId: body.modelId,
  });

  if (!resolved.ok) {
    return Response.json({ error: resolved.error }, { status: resolved.status });
  }

  const {
    model,
    supportsOpenRouterCacheControl,
    supportsOpenRouterImageDetail,
  } = resolved.value;

  const messages = body.messages ?? [];

  const tools = {
    inspect_board: tool({
      description:
        "Captures a fresh visual snapshot and element coordinate map of the whiteboard so you can read student drawings, handwriting, or layout.",
      inputSchema: inspectBoardInputSchema,
    }),
    draw_shapes: tool({
      description:
        "Draws geometric shapes, text labels, frames, and bound arrows onto the Excalidraw whiteboard.",
      inputSchema: drawShapesInputSchema,
    }),
    draw_mermaid_diagram: tool({
      description:
        "Renders a Mermaid diagram (flowchart, sequenceDiagram, stateDiagram-v2, classDiagram) directly as native Excalidraw shapes and arrows.",
      inputSchema: drawMermaidInputSchema,
    }),
    embed_animation: tool({
      description:
        "Embeds a live, interactive, self-contained HTML/SVG/CSS/JS animated widget directly onto the whiteboard.",
      inputSchema: embedAnimationInputSchema,
    }),
    search_youtube_videos: tool({
      description:
        "Searches YouTube for real, verified educational videos matching a query. Always call this before embed_youtube_video.",
      inputSchema: searchYouTubeInputSchema,
      execute: async ({ query, maxResults, duration }) => {
        return await searchYouTubeVideos({ query, maxResults, duration });
      },
    }),
    embed_youtube_video: tool({
      description:
        "Embeds a verified YouTube video player card onto the whiteboard with an optional start timestamp and teacher note.",
      inputSchema: embedYouTubeInputSchema,
    }),
    annotate_elements: tool({
      description:
        "Adds visual feedback overlays (highlights, checkmarks, corrections, callouts) pointing to specific element IDs on the board.",
      inputSchema: annotateElementsInputSchema,
    }),
    focus_camera: tool({
      description:
        "Pans and zooms the whiteboard camera smoothly to frame specific elements or the whole board.",
      inputSchema: focusCameraInputSchema,
    }),
    set_lesson_plan: tool({
      description:
        "Sets or updates the structured lesson roadmap checklist in the tutor sidebar.",
      inputSchema: setLessonPlanInputSchema,
    }),
  };

  const systemContent = body.boardSummary
    ? `${KOROSENSEI_SYSTEM_PROMPT}\n\n## Live Board Context\n${body.boardSummary}`
    : KOROSENSEI_SYSTEM_PROMPT;

  const modelMessages = await convertToModelMessages(messages, {
    tools,
    ignoreIncompleteToolCalls: true,
  });

  if (body.boardImageDataUrl?.startsWith("data:image/")) {
    const imagePart = {
      type: "file" as const,
      data: body.boardImageDataUrl,
      mediaType: "image/png",
      ...(supportsOpenRouterImageDetail
        ? {
            providerOptions: {
              openrouter: {
                imageDetail: "high",
              },
            },
          }
        : {}),
    };

    const lastMessage = modelMessages[modelMessages.length - 1];
    if (lastMessage?.role === "user") {
      if (typeof lastMessage.content === "string") {
        lastMessage.content = [
          { type: "text", text: lastMessage.content },
          imagePart,
        ];
      } else if (Array.isArray(lastMessage.content)) {
        lastMessage.content.push(imagePart);
      }
    } else {
      modelMessages.push({
        role: "user",
        content: [
          {
            type: "text",
            text: "Here is the live whiteboard visual snapshot you just requested:",
          },
          imagePart,
        ],
      });
    }
  }

  const result = streamText({
    model,
    instructions: supportsOpenRouterCacheControl
      ? {
          role: "system",
          content: systemContent,
          providerOptions: {
            openrouter: {
              cacheControl: { type: "ephemeral" },
            },
          },
        }
      : systemContent,
    messages: modelMessages,
    tools,
    stopWhen: stepCountIs(10),
  });

  return result.toUIMessageStreamResponse();
}
