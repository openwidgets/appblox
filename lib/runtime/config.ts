export type RuntimeConfigResult =
  | { ok: true; origin: string }
  | { ok: false; reason: string };

export function getIsolatedRuntimeOrigin(
  runtimeValue = process.env.APPBLOX_RUNTIME_ORIGIN ?? "",
  appValue = process.env.NEXT_PUBLIC_APP_URL ?? "",
): RuntimeConfigResult {
  if (!runtimeValue.trim()) {
    return { ok: false, reason: "The isolated runtime host has not been configured." };
  }
  let runtime: URL;
  let app: URL;
  try {
    runtime = new URL(runtimeValue);
    app = new URL(appValue);
  } catch {
    return { ok: false, reason: "Configure valid absolute URLs for the AppBlox site and runtime host." };
  }
  if (runtime.origin !== runtimeValue || runtime.username || runtime.password ||
      runtime.pathname !== "/" || runtime.search || runtime.hash) {
    return { ok: false, reason: "The runtime host must be configured as a bare origin without a path or credentials." };
  }
  if (runtime.protocol !== "https:" && runtime.hostname !== "localhost") {
    return { ok: false, reason: "The isolated runtime host must use HTTPS." };
  }
  if (app.origin === runtime.origin) {
    return { ok: false, reason: "The isolated runtime must use a different origin from the AppBlox site." };
  }
  return { ok: true, origin: runtime.origin };
}
