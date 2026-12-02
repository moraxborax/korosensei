import type { UIMessage } from "ai";

export interface AnimationEntry {
  id: string;
  title: string;
  description: string;
  htmlCode: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface YouTubeEmbedMeta {
  videoId: string;
  title: string;
  channel: string;
  startSeconds?: number;
  teacherNote: string;
  duration?: string;
}

export interface LessonStep {
  id: string;
  title: string;
  summary?: string;
  status: "pending" | "active" | "completed";
}

export interface LessonPlan {
  topic: string;
  steps: LessonStep[];
  updatedAt: number;
}

export interface StoredSceneData {
  elements: readonly Record<string, unknown>[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
}

export interface LessonBoard {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  scene: StoredSceneData;
  animations: Record<string, AnimationEntry>;
  lessonPlan: LessonPlan | null;
  messages: UIMessage[];
}

export interface BoardSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  elementCount: number;
  messageCount: number;
  topic?: string;
}

export interface BoardVisionSnapshot {
  pngDataUrl: string;
  sceneVersion: number;
  capturedAt: number;
  viewport: {
    x: number;
    y: number;
    width: number;
    height: number;
    zoom: number;
  };
}

export type AiProviderId = "openrouter" | "glm";

export const DEFAULT_MODEL_BY_PROVIDER: Record<AiProviderId, string> = {
  openrouter: "google/gemini-4-hydrogen",
  glm: "glm-5.3-flashx",
};

export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  openrouter: "OpenRouter",
  glm: "GLM (Z.ai)",
};

export const OPENROUTER_MODEL_PRESETS = [
  {
    id: "google/gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen (Default)",
  },
  {
    id: "google/gemini-3.1-pro-preview",
    label: "Gemini 3.1 Pro Preview",
  },
  {
    id: "anthropic/claude-sonnet-4",
    label: "Claude Sonnet 4",
  },
  {
    id: "openai/gpt-4o",
    label: "GPT-4o",
  },
] as const;

export const GLM_MODEL_PRESETS = [
  {
    id: "glm-5.3-flashx",
    label: "GLM-5.3 FlashX (Vision, Default)",
  },
  {
    id: "glm-5.3-flash",
    label: "GLM-5.3 Flash (Vision)",
  },
  {
    id: "glm-4.6v",
    label: "GLM-4.6V (Vision)",
  },
  {
    id: "glm-5.3",
    label: "GLM-5.3 (Text / Reasoning)",
  },
  {
    id: "glm-4.7",
    label: "GLM-4.7",
  },
] as const;
