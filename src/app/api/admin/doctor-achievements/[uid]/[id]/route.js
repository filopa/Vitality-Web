import { isValidDoctorAchievementId } from "@/lib/doctor-achievements";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import { withRealtimeDatabaseCache } from "@/lib/server/doctor-achievements";

const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export async function PATCH(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const { uid, id } = await params;
  if (!UID_PATTERN.test(uid) || !isValidDoctorAchievementId(id)) {
    return fail(
      400,
      "INVALID_ACHIEVEMENT",
      "The achievement identifier is invalid.",
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_JSON", "The review decision is invalid.");
  }

  const decision = body?.decision;
  const rejectionReason = String(body?.rejectionReason ?? "").trim();
  if (
    !["approve", "reject"].includes(decision) ||
    (decision === "reject" &&
      (rejectionReason.length < 3 || rejectionReason.length > 500))
  ) {
    return fail(400, "INVALID_DECISION", "Provide a valid review decision.");
  }

  try {
    const achievementRef = adminRTDB.ref(`doctorAchievements/${uid}/${id}`);
    const existing = await achievementRef.get();
    if (!existing.exists()) {
      return fail(
        404,
        "ACHIEVEMENT_NOT_FOUND",
        "This achievement was not found.",
      );
    }

    const finalStatus = decision === "approve" ? "approved" : "rejected";
    const reviewedAt = Date.now();
    const result = await withRealtimeDatabaseCache(achievementRef, () =>
      achievementRef.transaction((achievement) => {
        if (achievement?.status !== "pending") return;
        return {
          ...achievement,
          status: finalStatus,
          rejectionReason: decision === "reject" ? rejectionReason : null,
          reviewedAt,
          reviewedBy: authenticated.decoded.uid,
          updatedAt: reviewedAt,
        };
      }),
    );

    const reviewedAchievement = result.snapshot.val();
    if (!result.committed || reviewedAchievement?.status !== finalStatus) {
      return fail(
        409,
        "ACHIEVEMENT_ALREADY_REVIEWED",
        "This achievement is no longer pending review.",
      );
    }

    return ok({ uid, id, status: finalStatus });
  } catch (error) {
    console.error(
      "PATCH /api/admin/doctor-achievements/[uid]/[id] failed:",
      error,
    );
    return fail(500, "SERVER_ERROR", "Could not save this achievement review.");
  }
}
