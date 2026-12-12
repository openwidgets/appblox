export type AppAiEntitlementInput = {
  appStatus: string;
  appVisibility: string;
  isCreator: boolean;
  hasActiveInstallation: boolean;
  aiEnabled: boolean;
  requestedOutputTokens: number;
  policyMaxOutputTokens: number;
};

export type AppAiEntitlementDecision =
  | { allowed: true; principal: "creator" | "installed_user" }
  | { allowed: false; reason: "not_installed" | "app_not_publicly_published" | "ai_disabled" | "output_limit_exceeded" };

export function evaluateAppAiEntitlement(input: AppAiEntitlementInput): AppAiEntitlementDecision {
  if (!input.isCreator) {
    if (input.appStatus !== "published" || input.appVisibility !== "public") {
      return { allowed: false, reason: "app_not_publicly_published" };
    }
    if (!input.hasActiveInstallation) return { allowed: false, reason: "not_installed" };
  }
  if (!input.aiEnabled) return { allowed: false, reason: "ai_disabled" };
  if (input.requestedOutputTokens > input.policyMaxOutputTokens) {
    return { allowed: false, reason: "output_limit_exceeded" };
  }
  return { allowed: true, principal: input.isCreator ? "creator" : "installed_user" };
}
