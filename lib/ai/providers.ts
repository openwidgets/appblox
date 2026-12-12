import type { ChatMessage } from "@/lib/ai/data-washing";

export type ProviderName = "openai" | "anthropic";
export type ProviderResult = {
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

function safeUsage(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export async function callProvider(input: {
  provider: ProviderName;
  model: string;
  apiKey: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
}): Promise<ProviderResult> {
  const { provider, model, apiKey, messages, maxOutputTokens } = input;
  const response = provider === "openai"
    ? await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxOutputTokens,
          stream: false,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      })
    : await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: maxOutputTokens,
          messages,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });

  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    const providerMessage = payload && typeof payload.error === "object" && payload.error !== null &&
      "message" in payload.error && typeof payload.error.message === "string"
      ? payload.error.message.slice(0, 300)
      : "The selected AI provider returned an error.";
    throw new Error(`AI provider error (${response.status}): ${providerMessage}`);
  }
  if (!payload) throw new Error("The selected AI provider returned an unreadable response.");

  if (provider === "openai") {
    const choices = Array.isArray(payload.choices) ? payload.choices : [];
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    const text = typeof first?.message?.content === "string" ? first.message.content : "";
    const usage = payload.usage as { prompt_tokens?: unknown; completion_tokens?: unknown } | undefined;
    if (!text) throw new Error("The selected AI model returned no text.");
    return { text, inputTokens: safeUsage(usage?.prompt_tokens), outputTokens: safeUsage(usage?.completion_tokens) };
  }

  const content = Array.isArray(payload.content) ? payload.content : [];
  const text = content
    .filter((item): item is { type: string; text: string } => !!item && typeof item === "object" &&
      "type" in item && item.type === "text" && "text" in item && typeof item.text === "string")
    .map((item) => item.text).join("\n");
  const usage = payload.usage as { input_tokens?: unknown; output_tokens?: unknown } | undefined;
  if (!text) throw new Error("The selected AI model returned no text.");
  return { text, inputTokens: safeUsage(usage?.input_tokens), outputTokens: safeUsage(usage?.output_tokens) };
}
