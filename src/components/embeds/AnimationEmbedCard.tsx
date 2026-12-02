"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Maximize2, Minimize2, RotateCcw, Sparkles, AlertTriangle } from "lucide-react";
import { buildSandboxedAnimationHtml } from "@/lib/canvas/animation-sandbox";
import type { AnimationEntry } from "@/lib/types/korosensei";

interface AnimationEmbedCardProps {
  embedId: string;
  animation: AnimationEntry | undefined;
  fallbackTitle?: string;
  fallbackDescription?: string;
  theme?: "light" | "dark";
}

export function AnimationEmbedCard({
  embedId,
  animation,
  fallbackTitle,
  fallbackDescription,
  theme = "light",
}: AnimationEmbedCardProps) {
  const [runKey, setRunKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { source?: string; embedId?: string; type?: string; message?: string }
        | undefined;
      if (
        data &&
        data.source === "korosensei-animation" &&
        data.embedId === embedId &&
        data.type === "error"
      ) {
        setRuntimeError(data.message ?? "Animation runtime error");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [embedId]);

  const title = animation?.title || fallbackTitle || "Interactive Animation";
  const description = animation?.description || fallbackDescription;
  const htmlCode = animation?.htmlCode ?? "";

  const srcDoc = useMemo(() => {
    if (!htmlCode) return "";
    return buildSandboxedAnimationHtml(htmlCode, embedId, theme);
  }, [htmlCode, embedId, theme]);

  const handleRestart = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRuntimeError(null);
    setRunKey((k) => k + 1);
  };

  const handleToggleExpand = (e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => !prev);
  };

  if (!animation) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
        <Sparkles className="mb-2 h-6 w-6 text-indigo-500" />
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-1 text-xs opacity-75">
          Animation data not found on this board.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-indigo-200/80 bg-white shadow-sm dark:border-indigo-500/30 dark:bg-slate-900">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-gradient-to-r from-indigo-50 to-sky-50 px-3 py-1.5 dark:border-slate-700/80 dark:from-slate-800 dark:to-slate-800">
          <div className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
              {title}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleRestart}
              title="Restart animation"
              className="rounded p-1 text-slate-600 transition hover:bg-white/80 hover:text-indigo-600 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleExpand}
              title="Expand animation"
              className="rounded p-1 text-slate-600 transition hover:bg-white/80 hover:text-indigo-600 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {runtimeError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
            <AlertTriangle className="h-6 w-6 text-amber-500" />
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Animation encountered an error: {runtimeError}
            </p>
            <button
              type="button"
              onClick={handleRestart}
              className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Reload Widget
            </button>
          </div>
        ) : (
          <iframe
            key={runKey}
            srcDoc={srcDoc}
            title={title}
            sandbox="allow-scripts"
            className="h-full w-full flex-1 border-0 bg-white dark:bg-slate-900"
          />
        )}

        {description ? (
          <div className="shrink-0 border-t border-slate-100 bg-slate-50/90 px-3 py-1 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            <span className="line-clamp-1">{description}</span>
          </div>
        ) : null}
      </div>

      {expanded ? (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={() => setExpanded(false)}
        >
          <div
            className="flex h-[85vh] w-[90vw] max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-white shadow-2xl dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-500" />
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {title}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restart
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  Close
                </button>
              </div>
            </div>
            <iframe
              key={`modal-${runKey}`}
              srcDoc={srcDoc}
              title={`${title} expanded`}
              sandbox="allow-scripts"
              className="h-full w-full flex-1 border-0 bg-white dark:bg-slate-900"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
