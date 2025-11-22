'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  Download,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";

type MessageRole = "user" | "assistant" | "system";

type Message = {
  id: string;
  role: MessageRole;
  content: string;
  image?: string | null;
  timestamp: number;
  meta?: {
    enhancedPrompt?: string | null;
    mode?: string | null;
  };
};

type SafetyData = {
  categories?: string[];
  scores?: number[];
};

type RenderState = {
  image: string;
  mode: string;
  enhancedPrompt: string | null;
  safety: SafetyData | null;
  aspectRatio: string;
  steps: number;
  timestamp: number;
};

const ASPECT_OPTIONS = [
  { label: "Square", value: "1:1" },
  { label: "Portrait", value: "3:4" },
  { label: "Landscape", value: "4:3" },
  { label: "Vertical", value: "9:16" },
  { label: "Wide", value: "16:9" },
];

const DEFAULT_ASPECT = "1:1";

const makeId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

const createInitialMessages = (): Message[] => [
  {
    id: makeId(),
    role: "assistant",
    content:
      "Tell me what you want to create. I'll generate an image and we can iterate together in real time.",
    timestamp: Date.now(),
  },
];

const buildPrompt = (steps: string[]) => {
  if (!steps.length) return "";
  if (steps.length === 1) return steps[0];

  const [initial, ...rest] = steps;
  const adjustments = rest
    .map((step, index) => `${index + 1}. ${step}`)
    .join("\n");

  return `Maintain the key subjects and composition from the reference image while applying these refinements.\nBase concept: ${initial}\nRefinements:\n${adjustments}`;
};

const ratioToCss = (ratio: string) => {
  const [w, h] = ratio.split(":").map(Number);
  if (!Number.isFinite(w) || !Number.isFinite(h) || h === 0) {
    return "1 / 1";
  }
  return `${w} / ${h}`;
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>(() => createInitialMessages());
  const [promptHistory, setPromptHistory] = useState<string[]>([]);
  const [renderState, setRenderState] = useState<RenderState | null>(null);
  const [draft, setDraft] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<string>(DEFAULT_ASPECT);
  const [isLoading, setIsLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const currentImage = renderState?.image ?? null;

  const handleReset = useCallback(() => {
    setMessages(createInitialMessages());
    setPromptHistory([]);
    setRenderState(null);
    setDraft("");
    setNegativePrompt("");
    setAspectRatio(DEFAULT_ASPECT);
  }, []);

  const sendMessage = useCallback(async () => {
    const trimmed = draft.trim();
    if (!trimmed || isLoading) return;

    const userMessage: Message = {
      id: makeId(),
      role: "user",
      content: trimmed,
      timestamp: Date.now(),
    };

    const nextHistory = [...promptHistory, trimmed];
    const composedPrompt = buildPrompt(nextHistory);
    const baseImagePayload = renderState?.image && promptHistory.length > 0 ? renderState.image : undefined;

    setMessages((prev) => [...prev, userMessage]);
    setDraft("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/image", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt: composedPrompt,
          aspectRatio,
          negativePrompt: negativePrompt.trim() || undefined,
          baseImage: baseImagePayload,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage =
          typeof data?.error === "string"
            ? data.error
            : "Something went wrong while generating the image.";

        setMessages((prev) => [
          ...prev,
          {
            id: makeId(),
            role: "system",
            content: errorMessage,
            timestamp: Date.now(),
          },
        ]);
        return;
      }

      const assistantContent =
        data?.enhancedPrompt?.trim() ||
        (promptHistory.length === 0
          ? "Here's the first render based on your vision."
          : "Updated the artwork with your latest direction.");

      const assistantMessage: Message = {
        id: makeId(),
        role: "assistant",
        content: assistantContent,
        image: data?.image ?? null,
        timestamp: Date.now(),
        meta: {
          enhancedPrompt: data?.enhancedPrompt ?? null,
          mode: data?.mode ?? (promptHistory.length === 0 ? "generate" : "edit"),
        },
      };

      if (typeof data?.image === "string") {
        setRenderState({
          image: data.image,
          mode: assistantMessage.meta?.mode ?? "generate",
          enhancedPrompt: data?.enhancedPrompt ?? null,
          safety: data?.safety ?? null,
          aspectRatio,
          steps: nextHistory.length,
          timestamp: Date.now(),
        });
        setPromptHistory(nextHistory);
      }

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      console.error("Failed to generate image", error);
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "system",
          content: "Network error – please try again.",
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  }, [draft, isLoading, promptHistory, renderState?.image, aspectRatio, negativePrompt]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void sendMessage();
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [sendMessage]);

  const handleDownload = useCallback(() => {
    if (!renderState?.image) return;
    const link = document.createElement("a");
    link.href = renderState.image;
    const extension = renderState.image.startsWith("data:image/jpeg") ? "jpg" : "png";
    link.download = `hypercanvas-${Date.now()}.${extension}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [renderState]);

  const previewAspect = useMemo(
    () => ratioToCss(renderState?.aspectRatio ?? aspectRatio),
    [renderState?.aspectRatio, aspectRatio],
  );

  const safetyCategories = renderState?.safety?.categories ?? [];
  const safetyScores = renderState?.safety?.scores ?? [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-4 py-10 md:flex-row md:px-8">
        <section className="flex w-full flex-1 flex-col rounded-3xl border border-slate-800/80 bg-slate-900/70 p-6 shadow-[0_20px_60px_-35px_rgba(15,118,110,0.65)] backdrop-blur">
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/60 pb-5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400">
                <Sparkles className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-slate-300">
                  HyperCanvas Studio
                </p>
                <p className="text-xs text-slate-400">
                  Chat with your image and iterate live using Imagen 3
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-transparent px-4 py-2 text-xs font-medium text-slate-300 transition hover:border-emerald-500 hover:text-emerald-300"
            >
              <RotateCcw className="h-4 w-4" /> Reset session
            </button>
          </header>

          <div className="mt-5 flex flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto pr-2">
              {messages.map((message) => {
                const isUser = message.role === "user";
                const isSystem = message.role === "system";
                return (
                  <div
                    key={message.id}
                    className={`flex flex-col gap-2 ${isUser ? "items-end text-right" : "items-start text-left"}`}
                  >
                    <span className="text-xs uppercase tracking-wide text-slate-500">
                      {isUser ? "You" : message.role === "assistant" ? "Studio" : "System"}
                    </span>
                    <div
                      className={`max-w-full rounded-2xl border px-4 py-3 text-sm leading-relaxed shadow-md ${
                        isSystem
                          ? "border-red-400/30 bg-red-500/10 text-red-200"
                          : isUser
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
                            : "border-slate-700 bg-slate-800/70 text-slate-100"
                      }`}
                    >
                      {message.content}
                      {message.meta?.enhancedPrompt && (
                        <p className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
                          Enhanced prompt · {message.meta.enhancedPrompt}
                        </p>
                      )}
                    </div>
                    {message.image && (
                      <div className="overflow-hidden rounded-2xl border border-slate-800/60 bg-slate-900">
                        <Image
                          src={message.image}
                          alt="Generated preview"
                          width={320}
                          height={320}
                          unoptimized
                          className="h-auto w-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            <form
              className="mt-6 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage();
              }}
            >
              <div className="rounded-3xl border border-slate-700 bg-slate-900/60 p-4 shadow-inner">
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Describe a scene, character, product…"
                  className="h-32 w-full resize-none rounded-2xl border border-transparent bg-transparent text-sm text-slate-100 outline-none focus:border-emerald-500 focus:bg-slate-900/80"
                  disabled={isLoading}
                />
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <label className="inline-flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-950/60 px-3 py-1">
                      <span className="text-[11px] uppercase tracking-wide">Aspect</span>
                      <select
                        value={aspectRatio}
                        onChange={(event) => setAspectRatio(event.target.value)}
                        className="bg-transparent text-slate-200 outline-none"
                        disabled={isLoading}
                      >
                        {ASPECT_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value} className="bg-slate-900 text-slate-100">
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <input
                      value={negativePrompt}
                      onChange={(event) => setNegativePrompt(event.target.value)}
                      placeholder="Things to avoid (optional)"
                      className="w-full min-w-[200px] flex-1 rounded-full border border-slate-700/80 bg-slate-950/40 px-3 py-1 text-xs text-slate-200 outline-none placeholder:text-slate-500 focus:border-emerald-500"
                      disabled={isLoading}
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 py-2 text-sm font-semibold text-emerald-950 shadow-lg shadow-emerald-500/30 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-emerald-500/40"
                    disabled={isLoading || !draft.trim()}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Rendering…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        Render
                      </>
                    )}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Pro tip: Press ⌘⏎ / Ctrl⏎ to render instantly. The model keeps the latest image as context for refinements.
              </p>
            </form>
          </div>
        </section>

        <aside className="flex w-full max-w-xl flex-col gap-4 rounded-3xl border border-slate-800/80 bg-slate-900/60 p-6 shadow-[0_30px_80px_-50px_rgba(3,105,161,0.7)] backdrop-blur">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">
                Live canvas
              </p>
              <h2 className="text-lg font-semibold text-slate-100">
                {renderState ? `Iteration ${renderState.steps}` : "Awaiting first render"}
              </h2>
            </div>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-400 hover:text-emerald-300 disabled:cursor-not-allowed disabled:border-slate-800 disabled:text-slate-600"
              disabled={!renderState?.image}
            >
              <Download className="h-4 w-4" /> Download
            </button>
          </div>

          <div
            className="relative w-full overflow-hidden rounded-3xl border border-slate-800/70 bg-slate-950/70"
            style={{ aspectRatio: previewAspect }}
          >
            {currentImage ? (
              <Image
                src={currentImage}
                alt="Generated artwork"
                fill
                priority
                unoptimized
                className="object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-center text-slate-500">
                <Sparkles className="h-8 w-8 text-emerald-400" />
                <p className="text-sm text-slate-400">
                  Describe your vision to start generating. Each follow-up message refines the same canvas.
                </p>
              </div>
            )}
          </div>

          {renderState?.enhancedPrompt && (
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-sm text-emerald-100">
              <p className="text-xs uppercase tracking-wide text-emerald-300">
                Model rewrite
              </p>
              <p className="mt-2 leading-relaxed">{renderState.enhancedPrompt}</p>
            </div>
          )}

          {renderState?.mode && (
            <div className="grid grid-cols-2 gap-3 text-xs text-slate-400">
              <div className="rounded-2xl border border-slate-800/60 bg-slate-900/60 p-3">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Mode</p>
                <p className="mt-1 text-sm text-slate-200 capitalize">{renderState.mode}</p>
              </div>
              <div className="rounded-2xl border border-slate-800/60 bg-slate-900/60 p-3">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Aspect</p>
                <p className="mt-1 text-sm text-slate-200">{renderState.aspectRatio}</p>
              </div>
            </div>
          )}

          {safetyCategories.length ? (
            <div className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-3 text-xs text-slate-400">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Safety filters</p>
              <ul className="mt-2 space-y-1">
                {safetyCategories.map((category, index) => (
                  <li key={`${category}-${index}`} className="flex items-center justify-between">
                    <span>{category}</span>
                    {safetyScores[index] != null ? (
                      <span className="text-slate-500">
                        {Number(safetyScores[index]).toFixed(2)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
