import { get, set } from "idb-keyval";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  type AiProviderId,
  type BoardSummary,
  type LessonBoard,
} from "@/lib/types/korosensei";

const BOARD_INDEX_KEY = "korosensei:board-index:v1";
const BOARD_PREFIX = "korosensei:board:v1:";
const ACTIVE_BOARD_KEY = "korosensei:active-board:v1";
const SETTINGS_KEY = "korosensei:settings:v1";

export interface KorosenseiSettings {
  provider: AiProviderId;
  modelId: string;
  autoVision: boolean;
  theme: "light" | "dark";
}

export const DEFAULT_SETTINGS: KorosenseiSettings = {
  provider: "openrouter",
  modelId: DEFAULT_MODEL_BY_PROVIDER.openrouter,
  autoVision: true,
  theme: "light",
};

function boardKey(id: string): string {
  return `${BOARD_PREFIX}${id}`;
}

export function createEmptyBoard(title = "Untitled Lesson"): LessonBoard {
  const now = Date.now();
  return {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `board_${now}_${Math.random().toString(36).slice(2, 8)}`,
    title,
    createdAt: now,
    updatedAt: now,
    scene: {
      elements: [],
      appState: {
        viewBackgroundColor: "#fcfcfd",
      },
      files: {},
    },
    animations: {},
    lessonPlan: null,
    messages: [],
  };
}

function toSummary(board: LessonBoard): BoardSummary {
  const nonDeletedCount = Array.isArray(board.scene.elements)
    ? board.scene.elements.filter((el) => !el.isDeleted).length
    : 0;

  return {
    id: board.id,
    title: board.title,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    elementCount: nonDeletedCount,
    messageCount: board.messages.length,
    topic: board.lessonPlan?.topic,
  };
}

export async function listBoardSummaries(): Promise<BoardSummary[]> {
  const index = (await get<BoardSummary[]>(BOARD_INDEX_KEY)) ?? [];
  return [...index].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadBoard(id: string): Promise<LessonBoard | null> {
  const board = await get<LessonBoard>(boardKey(id));
  return board ?? null;
}

export async function saveBoard(board: LessonBoard): Promise<BoardSummary[]> {
  const updated: LessonBoard = {
    ...board,
    updatedAt: Date.now(),
  };

  await set(boardKey(updated.id), updated);

  const index = (await get<BoardSummary[]>(BOARD_INDEX_KEY)) ?? [];
  const summary = toSummary(updated);
  const nextIndex = [summary, ...index.filter((item) => item.id !== updated.id)];
  nextIndex.sort((a, b) => b.updatedAt - a.updatedAt);
  await set(BOARD_INDEX_KEY, nextIndex);

  return nextIndex;
}

export async function deleteBoard(id: string): Promise<BoardSummary[]> {
  const index = (await get<BoardSummary[]>(BOARD_INDEX_KEY)) ?? [];
  const nextIndex = index.filter((item) => item.id !== id);
  await set(BOARD_INDEX_KEY, nextIndex);
  // Overwrite with undefined/null via idb-keyval del? Using del is cleaner, or set empty.
  const { del } = await import("idb-keyval");
  await del(boardKey(id));
  return nextIndex;
}

export async function getActiveBoardId(): Promise<string | null> {
  return (await get<string>(ACTIVE_BOARD_KEY)) ?? null;
}

export async function setActiveBoardId(id: string): Promise<void> {
  await set(ACTIVE_BOARD_KEY, id);
}

export async function loadSettings(): Promise<KorosenseiSettings> {
  const saved = await get<Partial<KorosenseiSettings>>(SETTINGS_KEY);
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
  };
}

export async function saveSettings(
  settings: Partial<KorosenseiSettings>,
): Promise<KorosenseiSettings> {
  const current = await loadSettings();
  const next = { ...current, ...settings };
  await set(SETTINGS_KEY, next);
  return next;
}

export async function ensureInitialBoard(): Promise<{
  board: LessonBoard;
  summaries: BoardSummary[];
}> {
  const summaries = await listBoardSummaries();
  const activeId = await getActiveBoardId();

  if (activeId) {
    const activeBoard = await loadBoard(activeId);
    if (activeBoard) {
      return { board: activeBoard, summaries };
    }
  }

  if (summaries.length > 0) {
    const firstBoard = await loadBoard(summaries[0].id);
    if (firstBoard) {
      await setActiveBoardId(firstBoard.id);
      return { board: firstBoard, summaries };
    }
  }

  const fresh = createEmptyBoard("Lesson 1: Welcome Board");
  const nextSummaries = await saveBoard(fresh);
  await setActiveBoardId(fresh.id);
  return { board: fresh, summaries: nextSummaries };
}

export function exportBoardAsJson(board: LessonBoard): string {
  return JSON.stringify(board, null, 2);
}

export function parseImportedBoardJson(raw: string): LessonBoard {
  const parsed = JSON.parse(raw) as Partial<LessonBoard>;
  if (!parsed || typeof parsed !== "object" || !parsed.scene) {
    throw new Error("Invalid Korosensei lesson board JSON.");
  }

  const now = Date.now();
  return {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `board_${now}`,
    title:
      typeof parsed.title === "string" && parsed.title.trim()
        ? `${parsed.title.trim()} (Imported)`
        : "Imported Lesson",
    createdAt: now,
    updatedAt: now,
    scene: {
      elements: Array.isArray(parsed.scene.elements) ? parsed.scene.elements : [],
      appState: parsed.scene.appState ?? { viewBackgroundColor: "#fcfcfd" },
      files: parsed.scene.files ?? {},
    },
    animations: parsed.animations ?? {},
    lessonPlan: parsed.lessonPlan ?? null,
    messages: Array.isArray(parsed.messages) ? parsed.messages : [],
  };
}
