import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  try {
    const [posts, applications, reports] = await Promise.all([
      adminRTDB.ref("feedPosts").get(),
      adminRTDB.ref("doctorApplications").get(),
      adminRTDB.ref("postReports").get(),
    ]);

    return ok({
      postsCount: posts.numChildren(),
      pendingDoctorApplications: Object.values(applications.val() ?? {}).filter(
        (application) => application?.status === "pending",
      ).length,
      pendingReports: Object.values(reports.val() ?? {}).filter(
        (report) => report?.status === "pending",
      ).length,
    });
  } catch (error) {
    console.error("GET /api/admin/overview failed:", error);
    return fail(500, "SERVER_ERROR", "Could not load the admin overview.");
  }
}
