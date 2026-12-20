import "server-only";

import { adminRTDB } from "@/lib/firebase-admin";

export function hasValidDoctorAchievementSignature(contentType, contents) {
  if (contentType === "application/pdf") {
    return contents.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (contentType === "image/jpeg") {
    return (
      contents.length >= 3 &&
      contents[0] === 0xff &&
      contents[1] === 0xd8 &&
      contents[2] === 0xff
    );
  }
  if (contentType === "image/png") {
    return contents
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (contentType === "image/webp") {
    return (
      contents.subarray(0, 4).toString("ascii") === "RIFF" &&
      contents.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export async function getApprovedDoctorAchievements(uid) {
  if (typeof uid !== "string" || !uid) {
    throw new Error("A doctor ID is required to load public achievements.");
  }

  const snapshot = await adminRTDB.ref(`doctorAchievements/${uid}`).get();
  return Object.entries(snapshot.val() ?? {})
    .filter(([, achievement]) => achievement?.status === "approved")
    .map(([id, achievement]) => ({
      id,
      title: String(achievement.title ?? ""),
      issuer: String(achievement.issuer ?? ""),
      year: Number(achievement.year) || null,
      description: String(achievement.description ?? ""),
    }))
    .sort(
      (left, right) =>
        (right.year ?? 0) - (left.year ?? 0) ||
        left.title.localeCompare(right.title),
    );
}

export async function withRealtimeDatabaseCache(ref, callback) {
  let listener;
  let timeout;

  try {
    await new Promise((resolve, reject) => {
      listener = () => resolve();
      timeout = setTimeout(
        () =>
          reject(
            new Error("Timed out waiting for the database transaction cache."),
          ),
        10_000,
      );
      ref.on("value", listener, reject);
    });

    return await callback();
  } finally {
    clearTimeout(timeout);
    if (listener) ref.off("value", listener);
  }
}
