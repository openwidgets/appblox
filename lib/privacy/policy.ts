export type DataCategory =
  | "public"
  | "basic_profile"
  | "personal"
  | "financial"
  | "confidential_business"
  | "highly_sensitive"
  | "credential"
  | "unknown";

export type PrivacyDecision =
  | "allow"
  | "transform"
  | "block"
  | "require_consent"
  | "private_processing";

export interface AdaptivePolicyInput {
  categories: DataCategory[];
  hasPurpose: boolean;
  consentValid: boolean;
  providerApproved: boolean;
  privateProcessingAvailable: boolean;
}

export interface AdaptivePolicyResult {
  decision: PrivacyDecision;
  transformations: string[];
  reason: string;
}

const ALWAYS_BLOCK = new Set<DataCategory>(["credential", "unknown"]);
const SENSITIVE_EXTERNAL_BLOCK = new Set<DataCategory>(["highly_sensitive"]);

export function evaluateAdaptivePrivacy(
  input: AdaptivePolicyInput,
): AdaptivePolicyResult {
  if (!input.categories.length || !input.hasPurpose) {
    return {
      decision: "block",
      transformations: [],
      reason: "Missing data classification or declared processing purpose.",
    };
  }

  if (input.categories.some((category) => ALWAYS_BLOCK.has(category))) {
    return {
      decision: "block",
      transformations: [],
      reason: "Credentials and unclassified data are never sent to external AI.",
    };
  }

  if (!input.providerApproved) {
    return {
      decision: "block",
      transformations: [],
      reason: "The selected AI provider is not approved for this processing.",
    };
  }

  if (
    input.categories.some((category) =>
      SENSITIVE_EXTERNAL_BLOCK.has(category),
    )
  ) {
    if (input.privateProcessingAvailable && input.consentValid) {
      return {
        decision: "private_processing",
        transformations: ["minimize", "redact_unnecessary_identifiers"],
        reason:
          "Highly sensitive data requires an approved private-processing path.",
      };
    }
    return {
      decision: "block",
      transformations: [],
      reason:
        "Highly sensitive data is blocked from external AI by default.",
    };
  }

  const requiresConsent = input.categories.some((category) =>
    ["personal", "financial", "confidential_business"].includes(category),
  );

  if (requiresConsent && !input.consentValid) {
    return {
      decision: "require_consent",
      transformations: [],
      reason:
        "This data category requires a valid, purpose-specific authorization.",
    };
  }

  const transformations: string[] = [];
  if (input.categories.includes("basic_profile")) {
    transformations.push("minimize_profile_fields", "pseudonymize_identifiers");
  }
  if (input.categories.includes("personal")) {
    transformations.push("redact_unnecessary_identifiers", "pseudonymize");
  }
  if (input.categories.includes("financial")) {
    transformations.push("mask_account_identifiers", "minimize");
  }
  if (input.categories.includes("confidential_business")) {
    transformations.push("remove_business_identifiers", "minimize");
  }

  if (transformations.length) {
    return {
      decision: "transform",
      transformations: [...new Set(transformations)],
      reason: "Apply the minimum necessary transformations before routing.",
    };
  }

  return {
    decision: "allow",
    transformations: [],
    reason: "Classified public data may proceed for the declared purpose.",
  };
}
