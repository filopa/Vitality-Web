import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  try {
    const snapshot = await adminRTDB.ref("doctorApplications").get();
    const entries = Object.entries(snapshot.val() ?? {}).filter(
      ([, application]) =>
        application?.status === "pending" || application?.status === "rejected",
    );

    const applications = await Promise.all(
      entries.map(async ([uid, application]) => {
        const userSnapshot = await adminRTDB.ref(`users/${uid}`).get();
        const user = userSnapshot.val() ?? {};

        return {
          uid,
          name: user.name || user.username || "Vitality member",
          username: user.username || "",
          email: user.email || "",
          application,
        };
      }),
    );

    applications.sort(
      (left, right) =>
        Number(left.application.submittedAt) -
        Number(right.application.submittedAt),
    );

    return ok({ applications });
  } catch (err) {
    console.error("GET /api/admin/doctor-applications failed:", err);
    return fail(500, "SERVER_ERROR", "Could not load doctor applications.");
  }
}
