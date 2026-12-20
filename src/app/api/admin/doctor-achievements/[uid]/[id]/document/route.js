import {
  doctorAchievementObjectKey,
  isValidDoctorAchievementId,
} from "@/lib/doctor-achievements";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import {
  createPrivatePresignedGet,
  isPrivateB2Configured,
} from "@/lib/server/storage";

const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export async function GET(request, { params }) {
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
  if (!isPrivateB2Configured()) {
    return fail(
      503,
      "STORAGE_UNAVAILABLE",
      "Private document storage is not configured.",
    );
  }

  try {
    const snapshot = await adminRTDB
      .ref(`doctorAchievements/${uid}/${id}`)
      .get();
    const achievement = snapshot.val();
    const uploadId = achievement?.evidence?.uploadId;
    const expectedKey = isValidDoctorAchievementId(uploadId)
      ? doctorAchievementObjectKey(uid, id, uploadId)
      : "";

    if (!achievement || achievement.evidence?.path !== expectedKey) {
      return fail(
        404,
        "DOCUMENT_NOT_FOUND",
        "This certificate file was not found.",
      );
    }

    const signed = await createPrivatePresignedGet({
      key: expectedKey,
      contentType: achievement.evidence.contentType,
    });
    return ok({
      ...signed,
      contentType:
        achievement.evidence.contentType || "application/octet-stream",
      fileName: achievement.evidence.fileName || "certificate",
    });
  } catch (error) {
    console.error(
      "GET /api/admin/doctor-achievements/[uid]/[id]/document failed:",
      error,
    );
    return fail(
      500,
      "DOCUMENT_UNAVAILABLE",
      "Could not open this certificate.",
    );
  }
}
