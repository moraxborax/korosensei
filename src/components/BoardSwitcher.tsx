"use client";

import React, { useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  FilePlus2,
  FolderOpen,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import type { BoardSummary } from "@/lib/types/korosensei";

interface BoardSwitcherProps {
  boards: BoardSummary[];
  activeBoardId: string;
  activeBoardTitle: string;
  onSelectBoard: (id: string) => void;
  onCreateBoard: () => void;
  onRenameBoard: (title: string) => void;
  onDeleteBoard: (id: string) => void;
  onExportBoard: () => void;
  onImportBoard: (jsonText: string) => void;
}

export function BoardSwitcher({
  boards,
  activeBoardId,
  activeBoardTitle,
  onSelectBoard,
  onCreateBoard,
  onRenameBoard,
  onDeleteBoard,
  onExportBoard,
  onImportBoard,
}: BoardSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(activeBoardTitle);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const commitRename = () => {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== activeBoardTitle) {
      onRenameBoard(trimmed);
    }
    setEditingTitle(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportBoard(text);
    e.target.value = "";
    setOpen(false);
  };

  return (
    <div className="relative flex items-center gap-1.5">
      {editingTitle ? (
        <input
          type="text"
          value={draftTitle}
          autoFocus
          onChange={(e) => setDraftTitle(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            if (e.key === "Escape") {
              setDraftTitle(activeBoardTitle);
              setEditingTitle(false);
            }
          }}
          className="h-8 w-52 rounded-lg border border-indigo-400 bg-white px-2.5 text-sm font-medium text-slate-900 outline-none dark:bg-slate-800 dark:text-slate-100"
        />
      ) : (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 shadow-2xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-500" />
            <span className="max-w-[180px] truncate">{activeBoardTitle}</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>
          <button
            type="button"
            onClick={() => {
              setDraftTitle(activeBoardTitle);
              setEditingTitle(true);
            }}
            title="Rename lesson board"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {open ? (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute left-0 top-10 z-50 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Lesson Boards ({boards.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  onCreateBoard();
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-1 text-xs font-medium text-white hover:bg-indigo-700"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                New Lesson
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5">
              {boards.map((board) => {
                const isActive = board.id === activeBoardId;
                return (
                  <div
                    key={board.id}
                    className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition ${
                      isActive
                        ? "bg-indigo-50 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-100"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBoard(board.id);
                        setOpen(false);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-medium">{board.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {board.elementCount} items · {board.messageCount} msgs
                      </div>
                    </button>

                    {boards.length > 1 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBoard(board.id);
                        }}
                        title="Delete lesson"
                        className="ml-2 rounded p-1 text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
              <button
                type="button"
                onClick={() => {
                  onExportBoard();
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
