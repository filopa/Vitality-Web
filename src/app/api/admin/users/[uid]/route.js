import { adminAuth, adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import { syncPublicProfile } from "@/lib/server/public-profiles";

export async function PATCH(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const { uid } = await params;
  if (
    !uid ||
    uid.length > 128 ||
    [".", "#", "$", "/", "[", "]"].some((character) => uid.includes(character))
  ) {
    return fail(400, "INVALID_USER", "The user identifier is invalid.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "A valid JSON request body is required.");
  }
  const disabled =
    body?.action === "suspend"
      ? true
      : body?.action === "restore"
        ? false
        : null;
  if (disabled === null) {
    return fail(400, "INVALID_ACTION", "Choose suspend or restore.");
  }
  if (uid === authenticated.decoded.uid && disabled) {
    return fail(400, "SELF_SUSPENSION", "You cannot suspend your own account.");
  }

  try {
    const target = await adminAuth.getUser(uid);
    if (target.customClaims?.admin === true) {
      return fail(
        403,
        "ADMIN_PROTECTED",
        "Administrator accounts cannot be suspended.",
      );
    }

    if (target.disabled !== disabled) {
      await adminAuth.updateUser(uid, { disabled });
      if (disabled) await adminAuth.revokeRefreshTokens(uid);
    }

    const userSnap = await adminRTDB.ref(`users/${uid}`).get();
    if (userSnap.exists()) {
      await adminRTDB.ref(`users/${uid}`).update({
        active: !disabled,
        updatedAt: new Date().toISOString(),
      });
      if (disabled) {
        await adminRTDB.ref(`publicProfiles/${uid}`).remove();
      } else {
        await syncPublicProfile(uid);
      }
    }

    return ok({ uid, disabled });
  } catch (error) {
    if (error?.code === "auth/user-not-found") {
      return fail(404, "USER_NOT_FOUND", "This user account was not found.");
    }
    console.error("PATCH /api/admin/users/[uid] failed:", error);
    return fail(500, "SERVER_ERROR", "Could not update this user account.");
  }
}
