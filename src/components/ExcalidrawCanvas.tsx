"use client";

import React, { useCallback } from "react";
import { Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type {
  ExcalidrawElement,
  ExcalidrawEmbeddableElement,
  NonDeleted,
} from "@excalidraw/excalidraw/element/types";
import { AnimationEmbedCard } from "@/components/embeds/AnimationEmbedCard";
import { YouTubeEmbedCard } from "@/components/embeds/YouTubeEmbedCard";
import type { AnimationEntry, YouTubeEmbedMeta } from "@/lib/types/korosensei";

interface ExcalidrawCanvasProps {
  boardId: string;
  initialData: ExcalidrawInitialDataState;
  theme: "light" | "dark";
  animations: Record<string, AnimationEntry>;
  onApiReady: (api: ExcalidrawImperativeAPI) => void;
  onSceneChange: (
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles,
  ) => void;
}

function parseYouTubeUrl(link: string): { videoId: string; startSeconds?: number } | null {
  try {
    const url = new URL(link);
    if (url.hostname === "korosensei.local" && url.pathname.startsWith("/youtube/")) {
      const videoId = url.pathname.replace("/youtube/", "").trim();
      const startRaw = url.searchParams.get("start");
      const startSeconds = startRaw ? Number(startRaw) : undefined;
      if (videoId) {
        return {
          videoId,
          startSeconds: Number.isFinite(startSeconds) ? startSeconds : undefined,
        };
      }
    }
    if (url.hostname.includes("youtube.com")) {
      const v = url.searchParams.get("v");
      if (v) return { videoId: v };
      const embedMatch = url.pathname.match(/\/embed\/([^/?]+)/);
      if (embedMatch?.[1]) return { videoId: embedMatch[1] };
    }
    if (url.hostname === "youtu.be") {
      const id = url.pathname.replace(/^\//, "");
      if (id) return { videoId: id };
    }
  } catch {
    return null;
  }
  return null;
}

export default function ExcalidrawCanvas({
  boardId,
  initialData,
  theme,
  animations,
  onApiReady,
  onSceneChange,
}: ExcalidrawCanvasProps) {
  const validateEmbeddable = useCallback((link: string): boolean | undefined => {
    if (!link) return undefined;
    if (link.startsWith("https://korosensei.local/")) {
      return true;
    }
    return undefined;
  }, []);

  const renderEmbeddable = useCallback(
    (element: NonDeleted<ExcalidrawEmbeddableElement>, appState: AppState) => {
      const link = element.link ?? "";
      const customData = (element.customData ?? {}) as Record<string, unknown>;

      if (
        link.startsWith("https://korosensei.local/animation/") ||
        customData.korosenseiEmbedType === "animation"
      ) {
        const animId =
          (typeof customData.animationId === "string" && customData.animationId) ||
          link.replace("https://korosensei.local/animation/", "").split("?")[0];
        return (
          <AnimationEmbedCard
            embedId={animId}
            animation={animations[animId]}
            fallbackTitle={
              typeof customData.title === "string" ? customData.title : undefined
            }
            fallbackDescription={
              typeof customData.description === "string"
                ? customData.description
                : undefined
            }
            theme={appState.theme}
          />
        );
      }

      if (
        link.startsWith("https://korosensei.local/youtube/") ||
        customData.korosenseiEmbedType === "youtube"
      ) {
        const parsed = parseYouTubeUrl(link);
        const videoId =
          (typeof customData.videoId === "string" && customData.videoId) ||
          parsed?.videoId;

        if (videoId) {
          const meta: YouTubeEmbedMeta = {
            videoId,
            title:
              typeof customData.title === "string"
                ? customData.title
                : "Recommended Video",
            channel:
              typeof customData.channel === "string" ? customData.channel : "",
            startSeconds:
              typeof customData.startSeconds === "number"
                ? customData.startSeconds
                : parsed?.startSeconds,
            teacherNote:
              typeof customData.teacherNote === "string"
                ? customData.teacherNote
                : "",
          };
          return <YouTubeEmbedCard meta={meta} />;
        }
      }

      return null;
    },
    [animations],
  );

  return (
    <div className="h-full w-full">
      <Excalidraw
        key={boardId}
        initialData={initialData}
        theme={theme}
        excalidrawAPI={onApiReady}
        onChange={onSceneChange}
        validateEmbeddable={validateEmbeddable}
        renderEmbeddable={renderEmbeddable}
        UIOptions={{
          canvasActions: {
            export: { saveFileToDisk: true },
            loadScene: false,
            saveToActiveFile: false,
          },
        }}
      />
    </div>
  );
}
