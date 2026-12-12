import { NextResponse } from "next/server";
import { z } from "zod";
import {
  APP_STORAGE_ALGORITHM,
  APP_STORAGE_MAX_CIPHERTEXT_BYTES,
  decodeCanonicalBase64,
  getAuthenticatedUser,
  isValidRecordKey,
  isValidUuid,
  sameOriginMutation,
  readJsonLimited,
} from "@/lib/apps/storage";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ appId: string }> };

const putSchema = z.object({
  key: z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/),
  ciphertext: z.string().min(1).max(90000),
  nonce: z.string().min(1).max(128),
  keyVersion: z.string().min(1).max(64),
  algorithm: z.literal("AES-256-GCM"),
}).strict();

function dbError(error: { code?: string; message?: string } | null, fallback: string) {
  if (error?.code === "42501") return NextResponse.json({ error: "Explicit app storage permission is required." }, { status: 403 });
  if (error?.code === "P0002") return NextResponse.json({ error: "Published app not found." }, { status: 404 });
  if (error?.code === "54000") return NextResponse.json({ error: "App storage quota reached." }, { status: 413 });
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function GET(request: Request, context: RouteContext) {
  const { appId } = await context.params;
  if (!isValidUuid(appId)) return NextResponse.json({ error: "Invalid app ID." }, { status: 400 });
  const { supabase, user } = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const rawKey = new URL(request.url).searchParams.get("key");
  if (rawKey !== null && !isValidRecordKey(rawKey)) return NextResponse.json({ error: "Invalid storage key." }, { status: 400 });

  const { data, error } = await supabase.rpc("get_app_storage", {
    p_app_id: appId,
    p_record_key: rawKey,
  });
  if (error) return dbError(error, "Could not read app storage.");
  return NextResponse.json({ records: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request, context: RouteContext) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "Expected application/json." }, { status: 415 });
  }
  const { appId } = await context.params;
  if (!isValidUuid(appId)) return NextResponse.json({ error: "Invalid app ID." }, { status: 400 });
  const { supabase, user } = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = await readJsonLimited(request, 100_000);
  if (!body.ok) return NextResponse.json({ error: body.status === 413 ? "Request body is too large." : "Invalid JSON body." }, { status: body.status });
  const parsed = putSchema.safeParse(body.value);
  if (!parsed.success || parsed.data.algorithm !== APP_STORAGE_ALGORITHM) {
    return NextResponse.json({ error: "Provide a valid encrypted storage envelope." }, { status: 400 });
  }
  const ciphertext = decodeCanonicalBase64(parsed.data.ciphertext, 1, APP_STORAGE_MAX_CIPHERTEXT_BYTES);
  const nonce = decodeCanonicalBase64(parsed.data.nonce, 12, 12);
  if (!ciphertext || !nonce) return NextResponse.json({ error: "Ciphertext or nonce encoding is invalid." }, { status: 400 });

  const { data, error } = await supabase.rpc("put_app_storage", {
    p_app_id: appId,
    p_record_key: parsed.data.key,
    p_ciphertext: parsed.data.ciphertext,
    p_nonce: parsed.data.nonce,
    p_key_version: parsed.data.keyVersion,
  });
  if (error) return dbError(error, "Could not save app storage.");
  return NextResponse.json({ saved: true, updatedAt: data }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  const { appId } = await context.params;
  if (!isValidUuid(appId)) return NextResponse.json({ error: "Invalid app ID." }, { status: 400 });
  const key = new URL(request.url).searchParams.get("key");
  if (!isValidRecordKey(key)) return NextResponse.json({ error: "A valid storage key is required." }, { status: 400 });
  const { supabase, user } = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data, error } = await supabase.rpc("delete_app_storage", { p_app_id: appId, p_record_key: key });
  if (error) return dbError(error, "Could not delete app storage.");
  return NextResponse.json({ deleted: data === true }, { headers: { "Cache-Control": "no-store" } });
}
