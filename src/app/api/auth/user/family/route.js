import { authenticate, fail, ok } from "@/lib/server/api";
import { isValidPostId } from "@/lib/server/post-interactions";
import {
  addFamilyMember,
  removeFamilyMember,
  respondToFamilyRequest,
} from "@/lib/server/users";

export async function POST(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const members = Array.isArray(body?.members)
    ? body.members
    : body?.username || body?.targetUid
      ? [
          {
            targetUid: body.targetUid,
            username: body.username,
            type: body.type,
          },
        ]
      : [];

  if (!members.length || members.length > 20) {
    return fail(
      400,
      "VALIDATION_ERROR",
      "Select at least one family member and relationship.",
    );
  }

  try {
    let family = {};
    for (const member of members) {
      const identifier = String(
        member?.targetUid || member?.username || "",
      ).trim();
      const type = String(member?.type || "").trim();
      if (!identifier || !type) {
        return fail(
          400,
          "VALIDATION_ERROR",
          "Each family member requires a valid user and relationship.",
        );
      }
      family = await addFamilyMember(decoded.uid, identifier, type);
    }

    return ok({ family });
  } catch (err) {
    return fail(
      400,
      "FAMILY_LINK_ERROR",
      err.message || "Could not link family member.",
    );
  }
}

export async function DELETE(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const url = new URL(request.url);
  let targetUid = (url.searchParams.get("targetUid") ?? "").trim();

  if (!targetUid) {
    try {
      const body = await request.json();
      targetUid =
        typeof body?.targetUid === "string" ? body.targetUid.trim() : "";
    } catch {
      targetUid = "";
    }
  }

  if (!isValidPostId(targetUid)) {
    return fail(400, "VALIDATION_ERROR", "A valid targetUid is required.");
  }

  try {
    const family = await removeFamilyMember(decoded.uid, targetUid);
    return ok({ family });
  } catch (err) {
    console.error("DELETE /api/auth/user/family failed:", err);
    return fail(
      400,
      "FAMILY_REMOVE_ERROR",
      "Could not remove family member.",
    );
  }
}

export async function PATCH(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const requesterUid =
    typeof body?.requesterUid === "string" ? body.requesterUid.trim() : "";
  const action = typeof body?.action === "string" ? body.action.trim() : "";

  if (!isValidPostId(requesterUid)) {
    return fail(400, "VALIDATION_ERROR", "A valid requesterUid is required.");
  }
  if (!["accept", "decline"].includes(action)) {
    return fail(400, "VALIDATION_ERROR", "Choose accept or decline.");
  }

  try {
    const family = await respondToFamilyRequest(
      decoded.uid,
      requesterUid,
      action,
    );
    return ok({ family });
  } catch (err) {
    console.error("PATCH /api/auth/user/family failed:", err);
    return fail(
      400,
      "FAMILY_RESPOND_ERROR",
      err.message || "Could not update family request.",
    );
  }
}
