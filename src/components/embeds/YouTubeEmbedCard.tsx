"use client";

import React from "react";
import { ExternalLink, PlaySquare } from "lucide-react";
import type { YouTubeEmbedMeta } from "@/lib/types/korosensei";

interface YouTubeEmbedCardProps {
  meta: YouTubeEmbedMeta;
}

export function YouTubeEmbedCard({ meta }: YouTubeEmbedCardProps) {
  const startParam =
    typeof meta.startSeconds === "number" && meta.startSeconds > 0
      ? `?start=${Math.floor(meta.startSeconds)}&rel=0`
      : "?rel=0";
  const embedSrc = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    meta.videoId,
  )}${startParam}`;
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
    meta.videoId,
  )}${
    typeof meta.startSeconds === "number" && meta.startSeconds > 0
      ? `&t=${Math.floor(meta.startSeconds)}s`
      : ""
  }`;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-rose-200/80 bg-white shadow-sm dark:border-rose-500/30 dark:bg-slate-900">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-gradient-to-r from-rose-50 to-amber-50 px-3 py-1.5 dark:border-slate-700/80 dark:from-slate-800 dark:to-slate-800">
        <div className="flex min-w-0 items-center gap-1.5">
          <PlaySquare className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
            {meta.title}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {meta.channel ? (
            <span className="hidden max-w-[120px] truncate text-[11px] text-slate-500 sm:inline dark:text-slate-400">
              {meta.channel}
            </span>
          ) : null}
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="Open on YouTube"
            className="rounded p-1 text-slate-600 transition hover:bg-white/80 hover:text-rose-600 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      <div className="relative flex-1 bg-black">
        <iframe
          src={embedSrc}
          title={meta.title}
          className="h-full w-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>

      {meta.teacherNote ? (
        <div className="shrink-0 border-t border-slate-100 bg-amber-50/70 px-3 py-1.5 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
          <span className="font-semibold text-amber-800 dark:text-amber-300">
            Teacher note:{" "}
          </span>
          <span>{meta.teacherNote}</span>
        </div>
      ) : null}
    </div>
  );
}
