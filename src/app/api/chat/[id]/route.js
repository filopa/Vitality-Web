import { authenticate, fail, ok } from "@/lib/server/api";
import {
  deleteMessage,
  getConversation,
  MAX_CHAT_MESSAGE_LENGTH,
  sendMessage,
} from "@/lib/server/chats";
import { isValidPostId } from "@/lib/server/post-interactions";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  getOwnedKey,
  isOwnedPrivateKey,
  validateUploadRequest,
} from "@/lib/server/upload-policy";
import { getOwnedVideoId } from "@/lib/server/upload-registry";

function cleanMediaName(value, fallback) {
  if (typeof value !== "string") return fallback;
  const name = value.replace(/[\\/]/g, "").trim().slice(0, 120);
  return name || fallback;
}

function cleanAudioExtras(media) {
  const extras = {};
  const durationSec = Number(media?.durationSec);
  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec <= 3600) {
    extras.durationSec = Math.round(durationSec * 10) / 10;
  }
  if (Array.isArray(media?.waveform) && media.waveform.length > 0) {
    extras.waveform = media.waveform
      .slice(0, 48)
      .map((v) => {
        const n = Number(v);
        return Number.isFinite(n)
          ? Math.round(Math.min(1, Math.max(0.05, n)) * 100) / 100
          : 0.15;
      });
  }
  return extras;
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

  if (media.provider === "b2-private") {
    const key = typeof media.key === "string" ? media.key : "";
    if (!isOwnedPrivateKey(key, "chat-media", uid)) {
      return {
        error: {
          status: 403,
          code: "UPLOAD_NOT_OWNED",
          message: "That attachment is not owned by this account.",
        },
      };
    }

    const mediaKind = media.mimeType.startsWith("image/")
      ? "image"
      : media.mimeType === "application/pdf"
        ? "pdf"
        : "audio";

    return {
      media: {
        provider: "b2-private",
        kind: mediaKind,
        key,
        mimeType: check.contentType,
        name: cleanMediaName(media.name, "Attachment"),
        size: check.size,
        ...(mediaKind === "audio" ? cleanAudioExtras(media) : {}),
      },
    };
  }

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

    const mediaKind = media.mimeType.startsWith("image/")
      ? "image"
      : media.mimeType === "application/pdf"
        ? "pdf"
        : "audio";

    return {
      media: {
        provider: "b2",
        kind: mediaKind,
        key,
        publicUrl: media.publicUrl,
        mimeType: check.contentType,
        name: cleanMediaName(media.name, "Attachment"),
        size: check.size,
        ...(mediaKind === "audio" ? cleanAudioExtras(media) : {}),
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
  const beforeIdParam = searchParams.get("beforeId");
  const markSeen = searchParams.get("markSeen") !== "false";

  try {
    const data = await getConversation(decoded.uid, peerUid, {
      limit: limitParam ? Number(limitParam) : 50,
      before: beforeParam ? Number(beforeParam) : null,
      beforeId: beforeIdParam || null,
      markSeen,
    });
    return ok(data);
  } catch (err) {
    console.error("GET /api/chat/[id] error:", err);
    return fail(500, "SERVER_ERROR", "Failed to load conversation.");
  }
}

export async function POST(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const rateLimit = await checkRateLimit({
    bucket: "chat-send",
    identifier: decoded.uid,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rateLimit.allowed) {
    return fail(
      429,
      "RATE_LIMITED",
      "You are sending messages too quickly. Please wait a moment.",
    );
  }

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
    typeof body?.text === "string"
      ? body.text.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH)
      : "";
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
    if (err?.status && err?.code) {
      return fail(err.status, err.code, err.message);
    }
    console.error("POST /api/chat/[id] error:", err);
    return fail(500, "SERVER_ERROR", "Failed to send message.");
  }
}

export async function DELETE(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { id } = await params;
  const peerUid = resolvePeerUid(id);
  if (!peerUid || peerUid === decoded.uid) {
    return fail(400, "INVALID_ID", "Invalid conversation identifier.");
  }

  const url = new URL(request.url);
  let messageId = (url.searchParams.get("messageId") ?? "").trim();
  if (!messageId) {
    try {
      const body = await request.json();
      messageId =
        typeof body?.messageId === "string" ? body.messageId.trim() : "";
    } catch {
      messageId = "";
    }
  }

  if (!isValidPostId(messageId)) {
    return fail(400, "INVALID_MESSAGE_ID", "A valid messageId is required.");
  }

  try {
    const result = await deleteMessage({
      currentUid: decoded.uid,
      peerUid,
      messageId,
    });
    return ok(result);
  } catch (err) {
    if (err?.status && err?.code) {
      return fail(err.status, err.code, err.message);
    }
    console.error("DELETE /api/chat/[id] error:", err);
    return fail(500, "SERVER_ERROR", "Could not delete this message.");
  }
}
