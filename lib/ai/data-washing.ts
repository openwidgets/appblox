export type ChatMessage = { role: "user" | "assistant"; content: string };

export type WashingResult = {
  messages: ChatMessage[];
  redactions: { email: number; phone: number; credential: number; pan: number; aadhaarLike: number };
  totalRedactions: number;
};

// Best-effort baseline only. It is not anonymisation, DLP, or a guarantee that
// sensitive information cannot reach a provider. Higher-risk classifications
// are rejected by the gateway rather than relying on regular expressions.
export function washMessages(messages: ChatMessage[]): WashingResult {
  const redactions = { email: 0, phone: 0, credential: 0, pan: 0, aadhaarLike: 0 };
  const replace = (value: string, pattern: RegExp, key: keyof typeof redactions) =>
    value.replace(pattern, () => { redactions[key] += 1; return "[REDACTED]"; });

  const washed = messages.map(({ role, content }) => {
    let safe = content;
    safe = replace(safe, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "email");
    safe = replace(safe, /\b(?:sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+/-]{12,}|(?:api[_-]?key|secret|token)\s*[:=]\s*["']?[A-Za-z0-9._~+/-]{12,})\b/gi, "credential");
    safe = replace(safe, /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi, "pan");
    safe = replace(safe, /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, "aadhaarLike");
    safe = replace(safe, /(?<!\d)(?:\+?\d[\d ().-]{7,}\d)(?!\d)/g, "phone");
    return { role, content: safe };
  });

  return {
    messages: washed,
    redactions,
    totalRedactions: Object.values(redactions).reduce((sum, count) => sum + count, 0),
  };
}
