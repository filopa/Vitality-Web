import { authenticate, fail, ok } from "@/lib/server/api";
import { getConversation, sendMessage } from "@/lib/server/chats";
import { isValidPostId } from "@/lib/server/post-interactions";
import { getOwnedKey, validateUploadRequest } from "@/lib/server/upload-policy";
import { getOwnedVideoId } from "@/lib/server/upload-registry";

function cleanMediaName(value, fallback) {
  if (typeof value !== "string") return fallback;
  const name = value.replace(/[\\/]/g, "").trim().slice(0, 120);
  return name || fallback;
}

async function validateChatMedia(media, uid) {
  if (!media || typeof media !== "object" || Array.isArray(media)) {
    return {
      error: {
        status: 400,
        code: "INVALID_MEDIA",
        message: "The attachment is invalid.",
      },
    };
  }

  const isVideo = media.provider === "bunny";
  const kind = isVideo ? "chat-video" : "chat-media";
  const check = validateUploadRequest({
    kind,
    contentType: media.mimeType,
    size: media.size,
  });
  if (check.error) return check;

  if (media.provider === "b2") {
    const key = getOwnedKey(media.publicUrl, kind, uid);
    if (!key || key !== media.key) {
      return {
        error: {
          status: 403,
          code: "UPLOAD_NOT_OWNED",
          message: "That attachment is not owned by this account.",
        },
      };
    }

    return {
      media: {
        provider: "b2",
        kind: media.mimeType.startsWith("image/")
          ? "image"
          : media.mimeType === "application/pdf"
            ? "pdf"
            : "audio",
        key,
        publicUrl: media.publicUrl,
        mimeType: check.contentType,
        name: cleanMediaName(media.name, "Attachment"),
        size: check.size,
      },
    };
  }

  if (!isVideo || typeof media.videoId !== "string") {
    return {
      error: {
        status: 400,
        code: "INVALID_MEDIA",
        message: "The attachment provider is invalid.",
      },
    };
  }

  const videoId = await getOwnedVideoId(media.videoId, uid);
  if (!videoId) {
    return {
      error: {
        status: 403,
        code: "UPLOAD_NOT_OWNED",
        message: "That video is not owned by this account.",
      },
    };
  }

  return {
    media: {
      provider: "bunny",
      kind: "video",
      videoId,
      mimeType: check.contentType,
      name: cleanMediaName(media.name, "Video"),
      size: check.size,
    },
  };
}

function resolvePeerUid(identifier) {
  if (!identifier) return null;
  const clean = String(identifier).trim();
  return isValidPostId(clean) ? clean : null;
}

export async function GET(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { id } = await params;
  const peerUid = resolvePeerUid(id);

  if (!peerUid) {
    return fail(400, "INVALID_ID", "Invalid conversation identifier.");
  }
  if (peerUid === decoded.uid) {
    return fail(
      400,
      "SELF_CHAT",
      "You cannot open a conversation with yourself.",
    );
  }

  const { searchParams } = new URL(request.url);
  const limitParam = searchParams.get("limit");
  const beforeParam = searchParams.get("before");

  try {
    const data = await getConversation(decoded.uid, peerUid, {
      limit: limitParam ? Number(limitParam) : 50,
      before: beforeParam ? Number(beforeParam) : null,
    });
    return ok(data);
  } catch (err) {
    console.error("GET /api/chat/[id] error:", err);
    return fail(
      500,
      "SERVER_ERROR",
      err.message || "Failed to load conversation.",
    );
  }
}

export async function POST(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { id } = await params;
  const peerUid = resolvePeerUid(id);

  if (!peerUid) {
    return fail(400, "INVALID_ID", "Invalid conversation identifier.");
  }
  if (peerUid === decoded.uid) {
    return fail(400, "SELF_CHAT", "You cannot message yourself.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const text =
    typeof body?.text === "string" ? body.text.trim().slice(0, 200) : "";
  const reply = body?.reply || null;

  let media = null;
  if (body?.media != null) {
    try {
      const result = await validateChatMedia(body.media, decoded.uid);
      if (result.error) {
        return fail(
          result.error.status,
          result.error.code,
          result.error.message,
        );
      }
      media = result.media;
    } catch (err) {
      console.error("Validating chat media failed:", err);
      return fail(
        500,
        "MEDIA_VALIDATION_FAILED",
        "Could not verify the attachment.",
      );
    }
  }

  if (!text && !media) {
    return fail(400, "EMPTY_MESSAGE", "Add a message or attachment first.");
  }

  try {
    const result = await sendMessage({
      senderUid: decoded.uid,
      recipientUid: peerUid,
      text,
      reply: reply || null,
      media,
    });
    return ok(result);
  } catch (err) {
    console.error("POST /api/chat/[id] error:", err);
    return fail(400, "SEND_FAILED", err.message || "Could not send message.");
  }
}
