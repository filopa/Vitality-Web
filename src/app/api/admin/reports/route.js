import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const status = new URL(request.url).searchParams.get("status") || "pending";
  if (!["pending", "resolved", "all"].includes(status)) {
    return fail(400, "INVALID_STATUS", "The report status is invalid.");
  }

  try {
    const snapshot = await adminRTDB.ref("postReports").get();
    const reports = Object.entries(snapshot.val() ?? {})
      .map(([id, report]) => ({ id, ...report }))
      .filter(
        (report) =>
          status === "all" ||
          (status === "resolved"
            ? report.status === "resolved"
            : report.status === "pending"),
      )
      .sort((left, right) => Number(right.createdAt) - Number(left.createdAt))
      .slice(0, 100);
    return ok({ reports });
  } catch (error) {
    console.error("GET /api/admin/reports failed:", error);
    return fail(500, "SERVER_ERROR", "Could not load post reports.");
  }
}
