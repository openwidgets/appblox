export type ChatMessage = { role: "user" | "assistant"; content: string };
export type DataClassification = "general" | "personal" | "sensitive";
export type RedactionCounts = { email: number; phone: number; credential: number; governmentId: number; paymentCard: number };
export type WashingDecision = {
  decision: "allow" | "block"; messages: ChatMessage[];
  declaredClassification: DataClassification; effectiveClassification: DataClassification;
  detectedCategories: string[]; transformations: string[]; redactions: RedactionCounts;
  totalRedactions: number; policyVersion: "adaptive-wash-v1";
  reason?: "declared_sensitive" | "sensitive_pattern_detected";
};
const emptyCounts = (): RedactionCounts => ({ email: 0, phone: 0, credential: 0, governmentId: 0, paymentCard: 0 });
function luhnValid(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0, doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (doubleDigit) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit; doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}
function hasPaymentCard(value: string): boolean {
  return (value.match(/(?:\d[ -]?){13,19}/g) ?? []).some(luhnValid);
}
// High-confidence indicators only; these heuristics cannot identify every sensitive disclosure.
function hasHealthContext(value: string): boolean {
  return /\b(?:diagnos(?:is|ed)|medical record|patient record|prescription|lab result|blood test|mental health|HIV status|pregnan(?:t|cy)|oncolog(?:y|ical)|therapy notes)\b/i.test(value);
}
function hasFinancialContext(value: string): boolean {
  return /\b(?:bank account number|routing number|swift code|IBAN|salary slip|tax return|credit card statement)\b/i.test(value);
}
export function washMessages(messages: ChatMessage[], declaredClassification: DataClassification): WashingDecision {
  const counts = emptyCounts(), detected = new Set<string>(), transformations = new Set<string>();
  const combined = messages.map((message) => message.content).join("\n");
  const card = hasPaymentCard(combined), health = hasHealthContext(combined), financial = hasFinancialContext(combined);
  const pan = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i.test(combined);
  const aadhaar = /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/.test(combined);
  if (card) detected.add("payment_card");
  if (health) detected.add("health");
  if (financial) detected.add("financial_account");
  if (pan || aadhaar) detected.add("government_identifier");
  const blocked = declaredClassification === "sensitive" || detected.size > 0;
  const effectiveClassification: DataClassification = blocked ? "sensitive" : declaredClassification;
  if (blocked) return {
    decision: "block", messages: [], declaredClassification, effectiveClassification,
    detectedCategories: [...detected], transformations: [], redactions: counts, totalRedactions: 0,
    policyVersion: "adaptive-wash-v1",
    reason: declaredClassification === "sensitive" ? "declared_sensitive" : "sensitive_pattern_detected",
  };
  const replace = (value: string, pattern: RegExp, key: keyof RedactionCounts, action: string) =>
    value.replace(pattern, () => { counts[key] += 1; transformations.add(action); return "[REDACTED]"; });
  const washed = messages.map(({ role, content }) => {
    let safe = content;
    safe = replace(safe, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "email", "email_redaction");
    safe = replace(safe, /\b(?:sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+/-]{12,}|(?:api[_-]?key|secret|token)\s*[:=]\s*["']?[A-Za-z0-9._~+/-]{12,})\b/gi, "credential", "credential_redaction");
    safe = replace(safe, /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi, "governmentId", "government_id_redaction");
    safe = replace(safe, /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, "governmentId", "government_id_redaction");
    safe = replace(safe, /(?<!\d)(?:\+?\d[\d ().-]{7,}\d)(?!\d)/g, "phone", "phone_redaction");
    return { role, content: safe };
  });
  for (const key of Object.keys(counts) as (keyof RedactionCounts)[]) if (counts[key] > 0)
    detected.add(key === "governmentId" ? "government_identifier" : key);
  if (!transformations.size) transformations.add("no_pattern_match");
  return {
    decision: "allow", messages: washed, declaredClassification, effectiveClassification,
    detectedCategories: [...detected], transformations: [...transformations], redactions: counts,
    totalRedactions: Object.values(counts).reduce((sum, count) => sum + count, 0),
    policyVersion: "adaptive-wash-v1",
  };
}
