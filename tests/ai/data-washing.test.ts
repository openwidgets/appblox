import assert from "node:assert/strict";
import test from "node:test";
import { washMessages, type ChatMessage } from "../../lib/ai/data-washing";

const userMessage = (content: string): ChatMessage[] => [{ role: "user", content }];

test("blocks requests explicitly classified as sensitive", () => {
  const result = washMessages(userMessage("Please help me plan a meal."), "sensitive");
  assert.equal(result.decision, "block");
  assert.equal(result.reason, "declared_sensitive");
  assert.equal(result.effectiveClassification, "sensitive");
  assert.deepEqual(result.messages, []);
});

test("blocks a valid Luhn payment-card number before redaction", () => {
  const result = washMessages(userMessage("Card 4111 1111 1111 1111"), "general");
  assert.equal(result.decision, "block");
  assert.ok(result.detectedCategories.includes("payment_card"));
  assert.deepEqual(result.messages, []);
});

test("blocks government identifier patterns", () => {
  const pan = washMessages(userMessage("PAN ABCDE1234F"), "personal");
  const aadhaar = washMessages(userMessage("ID 1234 5678 9012"), "general");
  assert.equal(pan.decision, "block");
  assert.equal(aadhaar.decision, "block");
  assert.ok(pan.detectedCategories.includes("government_identifier"));
  assert.ok(aadhaar.detectedCategories.includes("government_identifier"));
});

test("blocks supported health and financial context indicators", () => {
  const health = washMessages(userMessage("This is my medical record; explain the diagnosis."), "personal");
  const finance = washMessages(userMessage("Please review my bank account number."), "general");
  assert.equal(health.decision, "block");
  assert.equal(finance.decision, "block");
  assert.ok(health.detectedCategories.includes("health"));
  assert.ok(finance.detectedCategories.includes("financial_account"));
});

test("redacts email, phone and credential-like values in allowed content", () => {
  const result = washMessages(userMessage("Contact me at person@example.com or +1 (415) 555-0134. token=sk-1234567890abcdefghijklmnop"), "personal");
  assert.equal(result.decision, "allow");
  assert.equal(result.redactions.email, 1);
  assert.equal(result.redactions.phone, 1);
  assert.equal(result.redactions.credential, 1);
  assert.equal(result.totalRedactions, 3);
  assert.ok(!result.messages[0].content.includes("person@example.com"));
  assert.ok(!result.messages[0].content.includes("415"));
  assert.ok(!result.messages[0].content.includes("sk-1234567890"));
  assert.equal(result.effectiveClassification, "personal");
});

test("preserves input objects and message roles", () => {
  const original = userMessage("Hello from person@example.com");
  const snapshot = structuredClone(original);
  const result = washMessages(original, "general");
  assert.deepEqual(original, snapshot);
  assert.equal(result.messages[0].role, "user");
  assert.ok(result.messages[0].content.includes("[REDACTED]"));
});

test("does not block an ordinary general-purpose request without indicators", () => {
  const result = washMessages(userMessage("Help me write a friendly welcome message for a community app."), "general");
  assert.equal(result.decision, "allow");
  assert.equal(result.effectiveClassification, "general");
  assert.equal(result.totalRedactions, 0);
  assert.ok(result.transformations.includes("no_pattern_match"));
});

test("does not treat a non-Luhn long number as a detected payment card", () => {
  const result = washMessages(userMessage("The sample sequence is 4111 1111 1111 1112."), "general");
  assert.equal(result.decision, "allow");
  assert.ok(!result.detectedCategories.includes("payment_card"));
});
