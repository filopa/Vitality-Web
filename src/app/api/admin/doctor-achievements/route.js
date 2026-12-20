import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  try {
    const snapshot = await adminRTDB.ref("doctorAchievements").get();
    const pending = [];

    for (const [uid, entries] of Object.entries(snapshot.val() ?? {})) {
      for (const [id, achievement] of Object.entries(entries ?? {})) {
        if (achievement?.status !== "pending") continue;
        pending.push({ uid, id, achievement });
      }
    }

    const applications = await Promise.all(
      pending.map(async ({ uid, id, achievement }) => {
        const userSnapshot = await adminRTDB.ref(`users/${uid}`).get();
        const user = userSnapshot.val() ?? {};

        return {
          uid,
          id,
          name: user.name || user.username || "Vitality member",
          username: user.username || "",
          email: user.email || "",
          achievement: {
            title: String(achievement.title ?? ""),
            issuer: String(achievement.issuer ?? ""),
            year: Number(achievement.year) || null,
            description: String(achievement.description ?? ""),
            fileName: String(achievement.evidence?.fileName ?? ""),
            contentType: String(achievement.evidence?.contentType ?? ""),
            submittedAt: achievement.submittedAt ?? null,
          },
        };
      }),
    );

    applications.sort(
      (left, right) =>
        Number(left.achievement.submittedAt) -
        Number(right.achievement.submittedAt),
    );
    return ok({ achievements: applications });
  } catch (error) {
    console.error("GET /api/admin/doctor-achievements failed:", error);
    return fail(500, "SERVER_ERROR", "Could not load doctor achievements.");
  }
}
