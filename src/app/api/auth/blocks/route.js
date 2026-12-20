import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  blockUser,
  getBlockedUids,
  unblockUser,
} from "@/lib/server/blocks";
import { isValidPostId } from "@/lib/server/post-interactions";

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  try {
    const entries = await getBlockedUids(decoded.uid);
    const blocked = await Promise.all(
      entries.map(async ({ uid, blockedAt }) => {
        const snap = await adminRTDB.ref(`users/${uid}`).get();
        const user = snap.val() || {};
        return {
          uid,
          blockedAt,
          name: user.name || user.username || "Vitality Member",
          username: user.username || "",
          avatar:
            user.urlProfile ||
            user.photoURL ||
            user.avatarURL ||
            user.urlAvatar ||
            "",
        };
      }),
    );

    return ok({ blocked });
  } catch (err) {
    console.error("GET /api/auth/blocks failed:", err);
    return fail(500, "BLOCKS_UNAVAILABLE", "Could not load blocked accounts.");
  }
}

export async function POST(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const targetUid =
    typeof body?.targetUid === "string" ? body.targetUid.trim() : "";
  if (!isValidPostId(targetUid)) {
    return fail(400, "INVALID_UID", "A valid user identifier is required.");
  }
  if (targetUid === decoded.uid) {
    return fail(400, "SELF_BLOCK", "You cannot block yourself.");
  }

  try {
    const targetSnap = await adminRTDB.ref(`users/${targetUid}`).get();
    if (!targetSnap.exists()) {
      return fail(404, "USER_NOT_FOUND", "That user could not be found.");
    }
    const result = await blockUser(decoded.uid, targetUid);
    return ok(result, 201);
  } catch (err) {
    console.error("POST /api/auth/blocks failed:", err);
    return fail(500, "BLOCK_FAILED", "Could not block this user.");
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
    return fail(400, "INVALID_UID", "A valid user identifier is required.");
  }

  try {
    const result = await unblockUser(decoded.uid, targetUid);
    return ok(result);
  } catch (err) {
    console.error("DELETE /api/auth/blocks failed:", err);
    return fail(500, "UNBLOCK_FAILED", "Could not unblock this user.");
  }
}
