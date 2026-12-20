import {
  doctorAchievementUploadObjectKey,
  isAllowedDoctorAchievementContentType,
  isValidDoctorAchievementId,
  MAX_DOCTOR_ACHIEVEMENT_SIZE,
  MAX_DOCTOR_ACHIEVEMENTS,
} from "@/lib/doctor-achievements";
import { adminRTDB } from "@/lib/firebase-admin";
import {
  authenticate,
  fail,
  ok,
  requireVerifiedDoctor,
} from "@/lib/server/api";
import {
  createPrivatePresignedPut,
  isPrivateB2Configured,
} from "@/lib/server/storage";

export async function POST(request) {
  const authenticated = await authenticate(request);
  const denied = requireVerifiedDoctor(authenticated);
  if (denied) return denied;

  if (!isPrivateB2Configured()) {
    console.error("Private doctor achievement storage is not configured.");
    return fail(
      503,
      "STORAGE_UNAVAILABLE",
      "Private document storage is not configured.",
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_JSON", "The upload details are invalid.");
  }

  const achievementId = body?.achievementId;
  const uploadId = body?.uploadId;
  const contentType =
    typeof body?.contentType === "string" ? body.contentType.toLowerCase() : "";
  const size = body?.size;

  if (
    !isValidDoctorAchievementId(achievementId) ||
    !isValidDoctorAchievementId(uploadId) ||
    !isAllowedDoctorAchievementContentType(contentType) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_DOCTOR_ACHIEVEMENT_SIZE
  ) {
    return fail(
      400,
      "INVALID_UPLOAD",
      "The certificate upload details are invalid.",
    );
  }

  try {
    const snapshot = await adminRTDB
      .ref(`doctorAchievements/${authenticated.decoded.uid}`)
      .get();
    const achievements = snapshot.val() ?? {};
    if (achievements[achievementId]?.evidence?.uploadId === uploadId) {
      return fail(
        409,
        "UPLOAD_ALREADY_USED",
        "Use a new certificate upload when resubmitting an achievement.",
      );
    }
    if (
      !achievements[achievementId] &&
      Object.keys(achievements).length >= MAX_DOCTOR_ACHIEVEMENTS
    ) {
      return fail(
        409,
        "ACHIEVEMENT_LIMIT_REACHED",
        `A doctor can submit up to ${MAX_DOCTOR_ACHIEVEMENTS} achievements.`,
      );
    }

    const key = doctorAchievementUploadObjectKey(
      authenticated.decoded.uid,
      achievementId,
      uploadId,
    );
    const upload = await createPrivatePresignedPut({
      key,
      contentType,
      size,
    });
    return ok({ key, ...upload });
  } catch (error) {
    console.error(
      "POST /api/auth/doctor-achievements/upload-url failed:",
      error,
    );
    return fail(
      500,
      "UPLOAD_URL_FAILED",
      "Could not prepare certificate upload.",
    );
  }
}
