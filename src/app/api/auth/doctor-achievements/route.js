import {
  doctorAchievementObjectKey,
  doctorAchievementObjectPrefix,
  doctorAchievementUploadObjectKey,
  isAllowedDoctorAchievementContentType,
  isValidDoctorAchievementId,
  MAX_DOCTOR_ACHIEVEMENT_DESCRIPTION_LENGTH,
  MAX_DOCTOR_ACHIEVEMENT_SIZE,
  MAX_DOCTOR_ACHIEVEMENTS,
  safeDoctorAchievementFileName,
} from "@/lib/doctor-achievements";
import { adminRTDB } from "@/lib/firebase-admin";
import {
  authenticate,
  fail,
  ok,
  requireVerifiedDoctor,
} from "@/lib/server/api";
import {
  hasValidDoctorAchievementSignature,
  withRealtimeDatabaseCache,
} from "@/lib/server/doctor-achievements";
import {
  copyPrivateObject,
  deletePrivateObject,
  getPrivateObjectMetadata,
  getPrivateObjectPrefix,
  isPrivateB2Configured,
} from "@/lib/server/storage";

const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function toDoctorAchievement(id, achievement) {
  return {
    id,
    title: String(achievement.title ?? ""),
    issuer: String(achievement.issuer ?? ""),
    year: Number(achievement.year) || null,
    description: String(achievement.description ?? ""),
    status: achievement.status,
    rejectionReason: String(achievement.rejectionReason ?? ""),
    fileName: String(achievement.evidence?.fileName ?? ""),
    submittedAt: achievement.submittedAt ?? null,
    updatedAt: achievement.updatedAt ?? null,
  };
}

async function removePrivateObject(key, label) {
  try {
    await deletePrivateObject(key);
  } catch (error) {
    console.error(`Could not clean up ${label}.`, error);
  }
}

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireVerifiedDoctor(authenticated);
  if (denied) return denied;

  try {
    const snapshot = await adminRTDB
      .ref(`doctorAchievements/${authenticated.decoded.uid}`)
      .get();
    const achievements = Object.entries(snapshot.val() ?? {})
      .map(([id, achievement]) => toDoctorAchievement(id, achievement))
      .sort((left, right) => Number(right.updatedAt) - Number(left.updatedAt));
    return ok({ achievements });
  } catch (error) {
    console.error("GET /api/auth/doctor-achievements failed:", error);
    return fail(500, "SERVER_ERROR", "Could not load your achievements.");
  }
}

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
    return fail(400, "INVALID_JSON", "The achievement details are invalid.");
  }

  const { decoded } = authenticated;
  const achievementId = body?.achievementId;
  const uploadId = body?.uploadId;
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const issuer = typeof body?.issuer === "string" ? body.issuer.trim() : "";
  const description =
    typeof body?.description === "string" ? body.description.trim() : "";
  const year = Number(body?.year);
  const fileName = safeDoctorAchievementFileName(body?.fileName);
  const currentYear = new Date().getFullYear();

  if (
    !UID_PATTERN.test(decoded.uid) ||
    !isValidDoctorAchievementId(achievementId) ||
    !isValidDoctorAchievementId(uploadId) ||
    title.length < 2 ||
    title.length > 120 ||
    issuer.length < 2 ||
    issuer.length > 120 ||
    !Number.isInteger(year) ||
    year < 1900 ||
    year > currentYear ||
    description.length > MAX_DOCTOR_ACHIEVEMENT_DESCRIPTION_LENGTH ||
    !fileName
  ) {
    return fail(
      400,
      "INVALID_ACHIEVEMENT",
      "Enter a valid title, issuer, year, description, and certificate file name.",
    );
  }

  const uploadKey = doctorAchievementUploadObjectKey(
    decoded.uid,
    achievementId,
    uploadId,
  );
  if (body?.key !== uploadKey) {
    return fail(400, "INVALID_DOCUMENT", "The certificate upload is invalid.");
  }

  const finalKey = doctorAchievementObjectKey(
    decoded.uid,
    achievementId,
    uploadId,
  );
  let copied = false;
  let saved = false;

  try {
    const collectionRef = adminRTDB.ref(`doctorAchievements/${decoded.uid}`);
    const snapshot = await collectionRef.get();
    const existing = snapshot.child(achievementId).val();
    const count = Object.keys(snapshot.val() ?? {}).length;
    if (existing?.evidence?.uploadId === uploadId) {
      await removePrivateObject(uploadKey, "a reused staged certificate");
      return fail(
        409,
        "UPLOAD_ALREADY_USED",
        "Use a new certificate upload when resubmitting an achievement.",
      );
    }
    if (!existing && count >= MAX_DOCTOR_ACHIEVEMENTS) {
      await removePrivateObject(uploadKey, "an over-limit staged certificate");
      return fail(
        409,
        "ACHIEVEMENT_LIMIT_REACHED",
        `A doctor can submit up to ${MAX_DOCTOR_ACHIEVEMENTS} achievements.`,
      );
    }

    let metadata;
    try {
      metadata = await getPrivateObjectMetadata(uploadKey);
    } catch (error) {
      if (
        error?.$metadata?.httpStatusCode === 404 ||
        error?.name === "NotFound" ||
        error?.Code === "NoSuchKey"
      ) {
        metadata = null;
      } else {
        throw error;
      }
    }

    const contentType = String(metadata?.ContentType ?? "").toLowerCase();
    const size = Number(metadata?.ContentLength);
    if (
      !metadata ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > MAX_DOCTOR_ACHIEVEMENT_SIZE ||
      !isAllowedDoctorAchievementContentType(contentType)
    ) {
      await removePrivateObject(uploadKey, "an invalid staged certificate");
      return fail(
        400,
        "INVALID_DOCUMENT",
        "The certificate has an unsupported type or size.",
      );
    }

    const contents = await getPrivateObjectPrefix(uploadKey);
    if (!hasValidDoctorAchievementSignature(contentType, contents)) {
      await removePrivateObject(
        uploadKey,
        "a certificate with invalid contents",
      );
      return fail(
        400,
        "INVALID_DOCUMENT",
        "The uploaded certificate file is not valid.",
      );
    }

    await copyPrivateObject(
      uploadKey,
      finalKey,
      {
        achievementId,
        ownerUid: decoded.uid,
        uploadId,
      },
      contentType,
    );
    copied = true;

    const submittedAt = Date.now();
    let replacedPath = existing?.evidence?.path;
    let wasExisting = Boolean(existing);
    const transaction = await withRealtimeDatabaseCache(collectionRef, () =>
      collectionRef.transaction((current) => {
        const achievements =
          current && typeof current === "object" ? current : {};
        const currentAchievement = achievements[achievementId];
        replacedPath = currentAchievement?.evidence?.path;
        wasExisting = Boolean(currentAchievement);
        if (
          !currentAchievement &&
          Object.keys(achievements).length >= MAX_DOCTOR_ACHIEVEMENTS
        ) {
          return;
        }

        return {
          ...achievements,
          [achievementId]: {
            title,
            issuer,
            year,
            description,
            status: "pending",
            rejectionReason: null,
            createdAt: currentAchievement?.createdAt ?? submittedAt,
            submittedAt,
            updatedAt: submittedAt,
            reviewedAt: null,
            reviewedBy: null,
            evidence: {
              path: finalKey,
              fileName,
              contentType,
              size,
              uploadId,
            },
          },
        };
      }),
    );

    const updated = transaction.snapshot.child(achievementId).val();
    if (!transaction.committed || updated?.evidence?.path !== finalKey) {
      await removePrivateObject(finalKey, "an unreferenced certificate");
      copied = false;
      await removePrivateObject(uploadKey, "a staged certificate");
      return fail(
        409,
        "ACHIEVEMENT_LIMIT_REACHED",
        `A doctor can submit up to ${MAX_DOCTOR_ACHIEVEMENTS} achievements.`,
      );
    }

    saved = true;
    if (
      typeof replacedPath === "string" &&
      replacedPath.startsWith(
        doctorAchievementObjectPrefix(decoded.uid, achievementId),
      ) &&
      replacedPath !== finalKey
    ) {
      await removePrivateObject(replacedPath, "a replaced certificate");
    }
    await removePrivateObject(uploadKey, "a staged certificate");

    return ok(
      { achievement: toDoctorAchievement(achievementId, updated) },
      wasExisting ? 200 : 201,
    );
  } catch (error) {
    if (copied && !saved) {
      await removePrivateObject(finalKey, "an uncommitted certificate");
    }
    await removePrivateObject(uploadKey, "a staged certificate");
    console.error("POST /api/auth/doctor-achievements failed:", error);
    return fail(500, "SERVER_ERROR", "Could not submit your achievement.");
  }
}
