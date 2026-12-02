import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  type AiProviderId,
} from "@/lib/types/korosensei";

export interface ResolvedAgentProvider {
  provider: AiProviderId;
  modelId: string;
  model: LanguageModel;
  supportsOpenRouterCacheControl: boolean;
  supportsOpenRouterImageDetail: boolean;
}

export function getProviderAvailability() {
  const openrouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const glm = Boolean(
    process.env.GLM_API_KEY?.trim() ||
      process.env.ZAI_API_KEY?.trim() ||
      process.env.ZHIPU_API_KEY?.trim(),
  );

  const defaultProvider: AiProviderId =
    process.env.DEFAULT_AI_PROVIDER?.trim() === "glm" || (!openrouter && glm)
      ? "glm"
      : "openrouter";

  return {
    configuredProviders: {
      openrouter,
      glm,
    },
    defaults: {
      provider: defaultProvider,
      models: {
        openrouter:
          process.env.OPENROUTER_MODEL?.trim() ||
          DEFAULT_MODEL_BY_PROVIDER.openrouter,
        glm: process.env.GLM_MODEL?.trim() || DEFAULT_MODEL_BY_PROVIDER.glm,
      },
    },
  };
}

export function resolveAgentProvider(opts: {
  provider?: string;
  modelId?: string;
}):
  | { ok: true; value: ResolvedAgentProvider }
  | { ok: false; status: number; error: string } {
  const requestedProvider: AiProviderId =
    opts.provider === "glm" || opts.provider === "openrouter"
      ? opts.provider
      : process.env.DEFAULT_AI_PROVIDER?.trim() === "glm"
        ? "glm"
        : "openrouter";

  if (requestedProvider === "glm") {
    const apiKey =
      process.env.GLM_API_KEY?.trim() ||
      process.env.ZAI_API_KEY?.trim() ||
      process.env.ZHIPU_API_KEY?.trim();

    if (!apiKey) {
      return {
        ok: false,
        status: 500,
        error:
          "GLM API key is not configured. Add GLM_API_KEY (or ZAI_API_KEY / ZHIPU_API_KEY) to .env or .env.local and restart the dev server.",
      };
    }

    const baseURL = (
      process.env.GLM_BASE_URL?.trim() || "https://api.z.ai/api/paas/v4"
    ).replace(/\/+$/, "");

    const modelId =
      opts.modelId?.trim() ||
      process.env.GLM_MODEL?.trim() ||
      DEFAULT_MODEL_BY_PROVIDER.glm;

    const glmProvider = createOpenAICompatible({
      name: "glm",
      apiKey,
      baseURL,
    });

    return {
      ok: true,
      value: {
        provider: "glm",
        modelId,
        model: glmProvider.chatModel(modelId),
        supportsOpenRouterCacheControl: false,
        supportsOpenRouterImageDetail: false,
      },
    };
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!openRouterKey) {
    return {
      ok: false,
      status: 500,
      error:
        "OPENROUTER_API_KEY is not configured. Add it to .env or .env.local (or switch provider to GLM in settings) and restart the dev server.",
    };
  }

  const modelId =
    opts.modelId?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    DEFAULT_MODEL_BY_PROVIDER.openrouter;

  const openrouter = createOpenRouter({
    apiKey: openRouterKey,
    appName: "Korosensei AI Whiteboard Tutor",
  });

  return {
    ok: true,
    value: {
      provider: "openrouter",
      modelId,
      model: openrouter.chat(modelId),
      supportsOpenRouterCacheControl: true,
      supportsOpenRouterImageDetail: true,
    },
  };
}
