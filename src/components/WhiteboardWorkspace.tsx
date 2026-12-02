"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { getSceneVersion } from "@excalidraw/excalidraw";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { UIMessage } from "ai";
import {
  Eye,
  GraduationCap,
  Loader2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Sun,
} from "lucide-react";
import { BoardSwitcher } from "@/components/BoardSwitcher";
import {
  TutorSidebar,
  type ToolActivityState,
} from "@/components/TutorSidebar";
import { executeClientAgentTool } from "@/lib/canvas/executor";
import { buildCompactSceneIndex, captureBoardSnapshot } from "@/lib/canvas/vision";
import {
  createEmptyBoard,
  DEFAULT_SETTINGS,
  deleteBoard,
  ensureInitialBoard,
  exportBoardAsJson,
  loadBoard,
  loadSettings,
  parseImportedBoardJson,
  saveBoard,
  saveSettings,
  setActiveBoardId,
  type KorosenseiSettings,
} from "@/lib/storage/boards";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  type AiProviderId,
  type AnimationEntry,
  type BoardSummary,
  type BoardVisionSnapshot,
  type LessonBoard,
  type LessonPlan,
} from "@/lib/types/korosensei";

const ExcalidrawCanvas = dynamic(
  () => import("@/components/ExcalidrawCanvas"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-900 dark:text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading whiteboard...
      </div>
    ),
  },
);

export function WhiteboardWorkspace() {
  const [board, setBoard] = useState<LessonBoard | null>(null);
  const [summaries, setSummaries] = useState<BoardSummary[]>([]);
  const [settings, setSettings] = useState<KorosenseiSettings>(DEFAULT_SETTINGS);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [toolActivity, setToolActivity] = useState<ToolActivityState | null>(
    null,
  );
  const [hasUnsyncedEdits, setHasUnsyncedEdits] = useState(false);
  const [checkWorkTrigger, setCheckWorkTrigger] = useState(0);

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const boardRef = useRef<LessonBoard | null>(null);
  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  const sceneVersionRef = useRef(0);
  const lastVisionVersionRef = useRef(-1);
  const pendingVisionSnapshotRef = useRef<BoardVisionSnapshot | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [{ board: initialBoard, summaries: initialSummaries }, loadedSettings] =
        await Promise.all([ensureInitialBoard(), loadSettings()]);
      if (!mounted) return;
      setBoard(initialBoard);
      setSummaries(initialSummaries);
      setSettings(loadedSettings);
      lastVisionVersionRef.current = -1;
      setHasUnsyncedEdits(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const scheduleBoardSave = useCallback((nextBoard: LessonBoard) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void saveBoard(nextBoard).then((nextSummaries) => {
        setSummaries(nextSummaries);
      });
    }, 350);
  }, []);

  const handleSceneChange = useCallback(
    (
      elements: readonly ExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      const version = getSceneVersion(elements);
      sceneVersionRef.current = version;

      if (
        lastVisionVersionRef.current !== -1 &&
        version !== lastVisionVersionRef.current
      ) {
        setHasUnsyncedEdits(true);
      } else if (lastVisionVersionRef.current === -1 && elements.length > 0) {
        setHasUnsyncedEdits(true);
      }

      const current = boardRef.current;
      if (!current) return;

      const updated: LessonBoard = {
        ...current,
        scene: {
          elements: elements as unknown as readonly Record<string, unknown>[],
          appState: {
            viewBackgroundColor: appState.viewBackgroundColor,
            gridSize: appState.gridSize,
          },
          files: files as unknown as Record<string, unknown>,
        },
      };
      boardRef.current = updated;
      scheduleBoardSave(updated);
    },
    [scheduleBoardSave],
  );

  const handleMessagesChange = useCallback(
    (messages: UIMessage[]) => {
      setBoard((prev) => {
        if (!prev) return prev;
        if (prev.messages === messages) return prev;
        const next = { ...prev, messages };
        scheduleBoardSave(next);
        return next;
      });
    },
    [scheduleBoardSave],
  );

  const registerAnimation = useCallback(
    (entry: AnimationEntry) => {
      setBoard((prev) => {
        if (!prev) return prev;
        const next: LessonBoard = {
          ...prev,
          animations: {
            ...prev.animations,
            [entry.id]: entry,
          },
        };
        scheduleBoardSave(next);
        return next;
      });
    },
    [scheduleBoardSave],
  );

  const updateLessonPlan = useCallback(
    (plan: LessonPlan) => {
      setBoard((prev) => {
        if (!prev) return prev;
        const next: LessonBoard = {
          ...prev,
          lessonPlan: plan,
        };
        scheduleBoardSave(next);
        return next;
      });
    },
    [scheduleBoardSave],
  );

  const handlePrepareAgentContext = useCallback(async () => {
    const api = apiRef.current;
    if (!api) {
      return { boardSummary: "Whiteboard is initializing." };
    }

    const index = buildCompactSceneIndex(api);
    let boardImageDataUrl: string | undefined;

    if (pendingVisionSnapshotRef.current) {
      boardImageDataUrl = pendingVisionSnapshotRef.current.pngDataUrl;
      lastVisionVersionRef.current =
        pendingVisionSnapshotRef.current.sceneVersion;
      pendingVisionSnapshotRef.current = null;
      setHasUnsyncedEdits(false);
    } else if (
      settings.autoVision &&
      sceneVersionRef.current !== lastVisionVersionRef.current
    ) {
      const snap = await captureBoardSnapshot(api, sceneVersionRef.current);
      if (snap) {
        boardImageDataUrl = snap.pngDataUrl;
        lastVisionVersionRef.current = snap.sceneVersion;
        setHasUnsyncedEdits(false);
      }
    }

    return {
      boardSummary: index.summaryText,
      boardImageDataUrl,
    };
  }, [settings.autoVision]);

  const handleExecuteClientTool = useCallback(
    async (toolName: string, input: unknown) => {
      const api = apiRef.current;
      if (!api) {
        throw new Error("Whiteboard canvas API is not ready yet.");
      }
      return await executeClientAgentTool(toolName, input, {
        api,
        getSceneVersion: () => sceneVersionRef.current,
        setPendingVisionSnapshot: (snap) => {
          pendingVisionSnapshotRef.current = snap;
        },
        registerAnimation,
        updateLessonPlan,
      });
    },
    [registerAnimation, updateLessonPlan],
  );

  const handleSelectBoard = async (id: string) => {
    const loaded = await loadBoard(id);
    if (!loaded) return;
    await setActiveBoardId(loaded.id);
    pendingVisionSnapshotRef.current = null;
    lastVisionVersionRef.current = -1;
    setHasUnsyncedEdits(false);
    setBoard(loaded);
  };

  const handleCreateBoard = async () => {
    const fresh = createEmptyBoard(`Lesson ${summaries.length + 1}`);
    const nextSummaries = await saveBoard(fresh);
    await setActiveBoardId(fresh.id);
    pendingVisionSnapshotRef.current = null;
    lastVisionVersionRef.current = -1;
    setHasUnsyncedEdits(false);
    setSummaries(nextSummaries);
    setBoard(fresh);
  };

  const handleRenameBoard = async (title: string) => {
    if (!board) return;
    const next = { ...board, title };
    setBoard(next);
    const nextSummaries = await saveBoard(next);
    setSummaries(nextSummaries);
  };

  const handleDeleteBoard = async (id: string) => {
    const nextSummaries = await deleteBoard(id);
    setSummaries(nextSummaries);
    if (board?.id === id && nextSummaries.length > 0) {
      await handleSelectBoard(nextSummaries[0].id);
    }
  };

  const handleExportBoard = () => {
    if (!board) return;
    const json = exportBoardAsJson(board);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${board.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "lesson"}.korosensei.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBoard = async (jsonText: string) => {
    try {
      const imported = parseImportedBoardJson(jsonText);
      const nextSummaries = await saveBoard(imported);
      await setActiveBoardId(imported.id);
      setSummaries(nextSummaries);
      setBoard(imported);
    } catch (err) {
      console.error("Failed to import board:", err);
    }
  };

  const handleUpdateSettings = async (patch: Partial<KorosenseiSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
  };

  const handleProviderChange = async (provider: AiProviderId) => {
    const nextModelId = DEFAULT_MODEL_BY_PROVIDER[provider];
    await handleUpdateSettings({ provider, modelId: nextModelId });
  };

  const initialData: ExcalidrawInitialDataState | null = useMemo(() => {
    if (!board) return null;
    return {
      elements:
        board.scene.elements as unknown as ExcalidrawInitialDataState["elements"],
      appState:
        board.scene.appState as unknown as ExcalidrawInitialDataState["appState"],
      files: board.scene.files as unknown as ExcalidrawInitialDataState["files"],
    };
    // Only recompute initialData when switching to a different board ID
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.id]);

  if (!board || !initialData) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
        Preparing Korosensei workspace...
      </div>
    );
  }

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden ${
        settings.theme === "dark" ? "dark bg-slate-950" : "bg-white"
      }`}
    >
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <GraduationCap className="h-4 w-4" />
            </div>
            <span className="hidden text-sm font-bold tracking-tight text-slate-900 sm:inline dark:text-slate-100">
              Korosensei
            </span>
          </div>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />

          <BoardSwitcher
            boards={summaries}
            activeBoardId={board.id}
            activeBoardTitle={board.title}
            onSelectBoard={handleSelectBoard}
            onCreateBoard={handleCreateBoard}
            onRenameBoard={handleRenameBoard}
            onDeleteBoard={handleDeleteBoard}
            onExportBoard={handleExportBoard}
            onImportBoard={handleImportBoard}
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!sidebarOpen) setSidebarOpen(true);
              setCheckWorkTrigger((c) => c + 1);
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
          >
            <Eye className="h-3.5 w-3.5 shrink-0" />
            <span>Check My Work</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void handleUpdateSettings({
                theme: settings.theme === "dark" ? "light" : "dark",
              })
            }
            title="Toggle light/dark mode"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {settings.theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            title={sidebarOpen ? "Hide tutor panel" : "Show tutor panel"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {sidebarOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
            <span className="hidden md:inline">Tutor</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-w-0 flex-1">
          <ExcalidrawCanvas
            boardId={board.id}
            initialData={initialData}
            theme={settings.theme}
            animations={board.animations}
            onApiReady={(api) => {
              apiRef.current = api;
            }}
            onSceneChange={handleSceneChange}
          />

          {toolActivity ? (
            <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-indigo-200 bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-lg backdrop-blur-xs dark:border-indigo-700 dark:bg-slate-900/95 dark:text-indigo-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{toolActivity.label}</span>
            </div>
          ) : null}
        </div>

        {sidebarOpen ? (
          <div className="absolute inset-y-0 right-0 z-30 h-full w-full max-w-[380px] shadow-xl md:static md:z-auto md:w-[340px] md:shadow-none lg:w-[390px] shrink-0">
            <TutorSidebar
              key={board.id}
              boardId={board.id}
              initialMessages={board.messages}
              lessonPlan={board.lessonPlan}
              provider={settings.provider}
              modelId={settings.modelId}
              autoVision={settings.autoVision}
              hasUnsyncedBoardEdits={hasUnsyncedEdits}
              onProviderChange={(provider) => void handleProviderChange(provider)}
              onModelChange={(modelId) => void handleUpdateSettings({ modelId })}
              onToggleAutoVision={() =>
                void handleUpdateSettings({ autoVision: !settings.autoVision })
              }
              onMessagesChange={handleMessagesChange}
              onPrepareAgentContext={handlePrepareAgentContext}
              onExecuteClientTool={handleExecuteClientTool}
              onToolActivityChange={setToolActivity}
              checkWorkTrigger={checkWorkTrigger}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
