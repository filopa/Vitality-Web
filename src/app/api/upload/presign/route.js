import { NextResponse } from "next/server";
import { authenticate } from "@/lib/server/api";
import { BUNNY_UPLOAD_TTL_SECONDS, signTusUpload } from "@/lib/server/bunny";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { validateUploadRequest } from "@/lib/server/upload-policy";
import { getOwnedVideoId } from "@/lib/server/upload-registry";
import { createUpload } from "@/lib/server/uploads";

const respond = (body, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });

const fail = (status, code, message) =>
  respond({ success: false, code, message }, status);

/**
 * POST /api/upload/presign
 * Body: { kind, contentType, size, videoId? }
 *   images → data: { provider: "b2",    method: "PUT", uploadUrl, headers, key, publicUrl, expiresIn }
 *   videos → data: { provider: "bunny", videoId, tus: { endpoint, headers }, expiresIn }
 * The browser uploads directly to the provider; this server never touches the file.
 */
export async function POST(request) {
  // ── Half 1: who is asking? (authenticated profile required) ────────────────
  const { decoded, error: authError } = await authenticate(request);
  if (authError) return authError;
  const session = { uid: decoded.uid };

  const rateLimit = await checkRateLimit({
    bucket: "upload-presign",
    identifier: session.uid,
    limit: 30,
    windowMs: 60 * 1000,
    failClosed: true,
  });
  if (!rateLimit.allowed) {
    return fail(
      429,
      "RATE_LIMITED",
      "Too many upload requests. Please wait a moment and try again.",
    );
  }

  // ── Half 2: what may they upload, and where? ───────────────────────────────
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }

  const check = validateUploadRequest(body);
  if (check.error)
    return fail(check.error.status, check.error.code, check.error.message);

  try {
    let upload;
    if (body.videoId !== undefined) {
      if (
        !["post-video", "chat-video"].includes(check.kind) ||
        typeof body.videoId !== "string"
      ) {
        return fail(400, "INVALID_RESUME", "This upload cannot be resumed.");
      }

      const videoId = await getOwnedVideoId(body.videoId, session.uid);
      if (!videoId) {
        return fail(
          403,
          "UPLOAD_NOT_OWNED",
          "That video upload is not owned by this account.",
        );
      }

      upload = {
        provider: "bunny",
        videoId,
        tus: signTusUpload(videoId),
        expiresIn: BUNNY_UPLOAD_TTL_SECONDS,
      };
    } else {
      upload = await createUpload({
        kind: check.kind,
        rule: check.rule,
        uid: session.uid,
        contentType: check.contentType,
        size: check.size,
      });
    }

    return respond({
      success: true,
      data: { kind: check.kind, maxSize: check.rule.maxSize, ...upload },
    });
  } catch (error) {
    console.error("Creating the upload failed:", error);
    return fail(
      500,
      "PRESIGN_FAILED",
      "Couldn't prepare the upload. Please try again.",
    );
  }
}
