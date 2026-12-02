"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  getToolName,
  isTextUIPart,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from "ai";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Compass,
  Eye,
  EyeOff,
  Loader2,
  PencilLine,
  PlaySquare,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  GLM_MODEL_PRESETS,
  OPENROUTER_MODEL_PRESETS,
  PROVIDER_LABELS,
  type AiProviderId,
  type LessonPlan,
} from "@/lib/types/korosensei";

export interface ToolActivityState {
  toolName: string;
  label: string;
}

interface TutorSidebarProps {
  boardId: string;
  initialMessages: UIMessage[];
  lessonPlan: LessonPlan | null;
  provider: AiProviderId;
  modelId: string;
  autoVision: boolean;
  hasUnsyncedBoardEdits: boolean;
  onProviderChange: (provider: AiProviderId) => void;
  onModelChange: (modelId: string) => void;
  onToggleAutoVision: () => void;
  onMessagesChange: (messages: UIMessage[]) => void;
  onPrepareAgentContext: () => Promise<{
    boardSummary: string;
    boardImageDataUrl?: string;
  }>;
  onExecuteClientTool: (toolName: string, input: unknown) => Promise<unknown>;
  onToolActivityChange: (activity: ToolActivityState | null) => void;
  checkWorkTrigger: number;
}

const STARTER_PROMPTS = [
  {
    title: "Binary Search visually",
    prompt:
      "Teach me Binary Search step-by-step. Draw the array, set a lesson plan, and embed an interactive animation where I can step through low, mid, and high pointers!",
  },
  {
    title: "Fourier Transform intuition",
    prompt:
      "Explain the Fourier Transform visually. Draw the core idea on the board, build an interactive wave-superposition animation, and find a great YouTube video on it.",
  },
  {
    title: "Check my board work",
    prompt:
      "Please inspect the whiteboard right now, read what I drew or wrote, and annotate feedback directly next to my steps.",
  },
  {
    title: "Gradient Descent in ML",
    prompt:
      "Teach me Gradient Descent from scratch. Draw the loss curve diagram, embed an interactive learning-rate animation, and quiz me!",
  },
];

const TOOL_LABELS: Record<string, string> = {
  inspect_board: "Inspecting whiteboard...",
  draw_shapes: "Drawing diagram on board...",
  draw_mermaid_diagram: "Rendering Mermaid diagram...",
  embed_animation: "Building interactive animation...",
  search_youtube_videos: "Searching YouTube...",
  embed_youtube_video: "Embedding YouTube video...",
  annotate_elements: "Annotating your work...",
  focus_camera: "Panning board camera...",
  set_lesson_plan: "Updating lesson roadmap...",
};

function getToolPillIcon(toolName: string) {
  switch (toolName) {
    case "inspect_board":
      return <Eye className="h-3 w-3" />;
    case "embed_animation":
      return <Sparkles className="h-3 w-3" />;
    case "search_youtube_videos":
    case "embed_youtube_video":
      return <PlaySquare className="h-3 w-3" />;
    case "focus_camera":
      return <Compass className="h-3 w-3" />;
    default:
      return <PencilLine className="h-3 w-3" />;
  }
}

export function TutorSidebar({
  boardId,
  initialMessages,
  lessonPlan,
  provider,
  modelId,
  autoVision,
  hasUnsyncedBoardEdits,
  onProviderChange,
  onModelChange,
  onToggleAutoVision,
  onMessagesChange,
  onPrepareAgentContext,
  onExecuteClientTool,
  onToolActivityChange,
  checkWorkTrigger,
}: TutorSidebarProps) {
  const [input, setInput] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [customModelDraft, setCustomModelDraft] = useState(modelId);
  const [roadmapExpanded, setRoadmapExpanded] = useState(true);
  const [configuredProviders, setConfiguredProviders] = useState<
    Record<AiProviderId, boolean> | null
  >(null);

  useEffect(() => {
    let active = true;
    fetch("/api/agent")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: { configuredProviders?: Record<AiProviderId, boolean> } | null,
        ) => {
          if (active && data?.configuredProviders) {
            setConfiguredProviders(data.configuredProviders);
          }
        },
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const scrollEndRef = useRef<HTMLDivElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/agent",
        prepareSendMessagesRequest: async ({ messages }) => {
          const ctx = await onPrepareAgentContext();
          return {
            body: {
              messages,
              provider,
              modelId,
              boardSummary: ctx.boardSummary,
              ...(ctx.boardImageDataUrl
                ? { boardImageDataUrl: ctx.boardImageDataUrl }
                : {}),
            },
          };
        },
      }),
    [provider, modelId, onPrepareAgentContext],
  );

  const {
    messages,
    setMessages,
    sendMessage,
    stop,
    status,
    error,
    clearError,
    addToolOutput,
  } = useChat({
    id: boardId,
    messages: initialMessages,
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall: async ({ toolCall }) => {
      if (toolCall.dynamic) return;
      const toolName = toolCall.toolName;
      onToolActivityChange({
        toolName,
        label: TOOL_LABELS[toolName] ?? `Running ${toolName}...`,
      });

      try {
        const output = await onExecuteClientTool(toolName, toolCall.input);
        addToolOutput({
          tool: toolName as never,
          toolCallId: toolCall.toolCallId,
          output: output as never,
        });
      } catch (err) {
        console.error(`[Korosensei] Tool "${toolName}" failed:`, err, toolCall.input);
        addToolOutput({
          tool: toolName as never,
          toolCallId: toolCall.toolCallId,
          state: "output-error",
          errorText:
            err instanceof Error ? err.message : "Failed to run canvas tool",
        });
      } finally {
        onToolActivityChange(null);
      }
    },
  });

  useEffect(() => {
    onMessagesChange(messages);
  }, [messages, onMessagesChange]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const lastCheckTriggerRef = useRef(checkWorkTrigger);
  useEffect(() => {
    if (checkWorkTrigger > lastCheckTriggerRef.current) {
      lastCheckTriggerRef.current = checkWorkTrigger;
      if (status === "ready" || status === "error") {
        void sendMessage({
          text: "Please inspect what I have on the whiteboard right now, check my work, and annotate helpful feedback directly on the board.",
        });
      }
    }
  }, [checkWorkTrigger, sendMessage, status]);

  const isBusy = status === "submitted" || status === "streaming";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    clearError();
    void sendMessage({ text: trimmed });
  };

  const handlePromptClick = (promptText: string) => {
    if (isBusy) return;
    clearError();
    void sendMessage({ text: promptText });
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-xs">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold leading-tight text-slate-900 dark:text-slate-100">
              Korosensei
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {PROVIDER_LABELS[provider]} · {modelId.split("/").pop()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleAutoVision}
            title={
              autoVision
                ? "Auto-Vision ON: teacher sees board edits automatically"
                : "Auto-Vision OFF: teacher inspects board only when asked"
            }
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              autoVision
                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
            }`}
          >
            {autoVision ? (
              <Eye className="h-3 w-3" />
            ) : (
              <EyeOff className="h-3 w-3" />
            )}
            <span>Vision</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomModelDraft(modelId);
              setShowSettings((s) => !s);
            }}
            title="Model & Tutor Settings"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Settings2 className="h-4 w-4" />
          </button>

          {messages.length > 0 ? (
            <button
              type="button"
              onClick={() => setMessages([])}
              title="Clear chat history on this board"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Provider & Model Selector Drawer */}
      {showSettings ? (
        <div className="space-y-3 border-b border-slate-200 bg-slate-50/90 px-3.5 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div>
            <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">
              AI Provider
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(["openrouter", "glm"] as const).map((pid) => {
                const isSelected = provider === pid;
                const isConfigured = configuredProviders?.[pid];
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => {
                      onProviderChange(pid);
                      setCustomModelDraft(DEFAULT_MODEL_BY_PROVIDER[pid]);
                    }}
                    className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    <span>{PROVIDER_LABELS[pid]}</span>
                    {configuredProviders ? (
                      <span
                        title={
                          isConfigured
                            ? "API key configured"
                            : "API key missing in .env"
                        }
                        className={`h-2 w-2 rounded-full ${
                          isConfigured ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"
                        }`}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">
              {PROVIDER_LABELS[provider]} Model
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {(provider === "glm"
                ? GLM_MODEL_PRESETS
                : OPENROUTER_MODEL_PRESETS
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onModelChange(preset.id);
                    setCustomModelDraft(preset.id);
                  }}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    modelId === preset.id
                      ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customModelDraft}
                onChange={(e) => setCustomModelDraft(e.target.value)}
                placeholder={
                  provider === "glm" ? "glm-5.3-flashx" : "provider/model-slug"
                }
                className="h-7 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  if (customModelDraft.trim()) {
                    onModelChange(customModelDraft.trim());
                  }
                  setShowSettings(false);
                }}
                className="h-7 rounded-md bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Lesson Roadmap */}
      {lessonPlan && lessonPlan.steps.length > 0 ? (
        <div className="border-b border-slate-200 bg-indigo-50/40 dark:border-slate-800 dark:bg-indigo-950/20">
          <button
            type="button"
            onClick={() => setRoadmapExpanded((e) => !e)}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Lesson Roadmap
              </div>
              <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                {lessonPlan.topic}
              </div>
            </div>
            {roadmapExpanded ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            )}
          </button>
          {roadmapExpanded ? (
            <div className="space-y-1 px-3.5 pb-2.5">
              {lessonPlan.steps.map((step) => (
                <div
                  key={step.id}
                  className={`flex items-start gap-2 rounded-md px-2 py-1 text-xs ${
                    step.status === "active"
                      ? "bg-white/90 font-medium text-indigo-900 shadow-2xs dark:bg-slate-900 dark:text-indigo-200"
                      : step.status === "completed"
                        ? "text-slate-500 line-through dark:text-slate-400"
                        : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {step.status === "completed" ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  ) : step.status === "active" ? (
                    <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-indigo-500" />
                  ) : (
                    <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div>{step.title}</div>
                    {step.summary && step.status === "active" ? (
                      <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        {step.summary}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Chat Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {messages.length === 0 ? (
          <div className="space-y-3 py-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Ready to learn on the whiteboard
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Ask me to teach any concept visually, sketch a problem on the
                canvas for feedback, or request an interactive animation or
                curated YouTube clip.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Try a visual lesson:
              </div>
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => handlePromptClick(item.prompt)}
                  className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800"
                >
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {item.title}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                    {item.prompt}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const isUser = message.role === "user";
            return (
              <div
                key={message.id}
                className={`flex flex-col ${
                  isUser ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[92%] space-y-1.5 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    isUser
                      ? "bg-indigo-600 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                  }`}
                >
                  {message.parts.map((part, idx) => {
                    if (isTextUIPart(part)) {
                      if (!part.text.trim()) return null;
                      return (
                        <div
                          key={idx}
                          className="whitespace-pre-wrap break-words"
                        >
                          {part.text}
                        </div>
                      );
                    }

                    if (isToolUIPart(part)) {
                      const toolName = getToolName(part);
                      const isDone = part.state === "output-available";
                      const isErr = part.state === "output-error";
                      const errText =
                        isErr && "errorText" in part && typeof part.errorText === "string"
                          ? part.errorText
                          : undefined;
                      return (
                        <div
                          key={part.toolCallId}
                          title={errText}
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                            isErr
                              ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
                              : isDone
                                ? "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                : "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                          }`}
                        >
                          {!isDone && !isErr ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            getToolPillIcon(toolName)
                          )}
                          <span className="truncate">
                            {isDone
                              ? toolName.replaceAll("_", " ")
                              : isErr
                                ? `${toolName} failed${errText ? `: ${errText}` : ""}`
                                : (TOOL_LABELS[toolName] ?? toolName)}
                          </span>
                        </div>
                      );
                    }

                    return null;
                  })}
                </div>
              </div>
            );
          })
        )}

        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            <div className="font-semibold">Agent error</div>
            <div className="mt-0.5 break-words">{error.message}</div>
          </div>
        ) : null}

        <div ref={scrollEndRef} />
      </div>

      {/* Input Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950"
      >
        {hasUnsyncedBoardEdits && autoVision ? (
          <div className="mb-1.5 flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
            <Eye className="h-3 w-3" />
            <span>Board edits will be visible to Korosensei on send</span>
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            rows={2}
            placeholder="Ask Korosensei to explain, draw, animate, or check your work..."
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:bg-slate-800"
          />
          {isBusy ? (
            <button
              type="button"
              onClick={stop}
              title="Stop response"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white transition hover:bg-rose-700"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              title="Send message"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
