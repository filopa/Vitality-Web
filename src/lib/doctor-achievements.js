export const MAX_DOCTOR_ACHIEVEMENTS = 20;
export const MAX_DOCTOR_ACHIEVEMENT_SIZE = 10 * 1024 * 1024;
export const MAX_DOCTOR_ACHIEVEMENT_DESCRIPTION_LENGTH = 500;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

export function isValidDoctorAchievementId(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isAllowedDoctorAchievementContentType(contentType) {
  return ALLOWED_CONTENT_TYPES.includes(contentType);
}

export function doctorAchievementUploadObjectKey(uid, achievementId, uploadId) {
  return `doctor-achievements-staging/${uid}/${achievementId}/${uploadId}/evidence`;
}

export function doctorAchievementObjectKey(uid, achievementId, uploadId) {
  return `doctor-achievements/${uid}/${achievementId}/${uploadId}/evidence`;
}

export function doctorAchievementObjectPrefix(uid, achievementId) {
  return `doctor-achievements/${uid}/${achievementId}/`;
}

export function safeDoctorAchievementFileName(value) {
  if (typeof value !== "string") return null;
  const fileName = value.replace(/[/\\\p{Cc}]/gu, "_").trim();
  return fileName.length > 0 && fileName.length <= 200 ? fileName : null;
}
