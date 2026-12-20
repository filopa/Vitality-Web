import {
  doctorAchievementObjectPrefix,
  isValidDoctorAchievementId,
} from "@/lib/doctor-achievements";
import { adminRTDB } from "@/lib/firebase-admin";
import {
  authenticate,
  fail,
  ok,
  requireVerifiedDoctor,
} from "@/lib/server/api";
import { withRealtimeDatabaseCache } from "@/lib/server/doctor-achievements";
import { deletePrivateObject } from "@/lib/server/storage";

export async function DELETE(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireVerifiedDoctor(authenticated);
  if (denied) return denied;

  const { id } = await params;
  if (!isValidDoctorAchievementId(id)) {
    return fail(
      400,
      "INVALID_ACHIEVEMENT",
      "The achievement identifier is invalid.",
    );
  }

  const uid = authenticated.decoded.uid;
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

    let removedAchievement;
    const result = await withRealtimeDatabaseCache(achievementRef, () =>
      achievementRef.transaction((achievement) => {
        if (!achievement) return;
        removedAchievement = achievement;
        return null;
      }),
    );
    if (!result.committed) {
      return fail(
        409,
        "ACHIEVEMENT_CHANGED",
        "This achievement changed before it could be removed. Try again.",
      );
    }

    const path = removedAchievement?.evidence?.path;
    if (
      typeof path === "string" &&
      path.startsWith(doctorAchievementObjectPrefix(uid, id))
    ) {
      try {
        await deletePrivateObject(path);
      } catch (error) {
        console.error(
          "Could not delete a removed doctor achievement file.",
          error,
        );
      }
    }

    return ok({ id, deleted: true });
  } catch (error) {
    console.error("DELETE /api/auth/doctor-achievements/[id] failed:", error);
    return fail(500, "SERVER_ERROR", "Could not remove this achievement.");
  }
}
