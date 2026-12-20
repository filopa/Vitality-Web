import { adminRTDB } from "@/lib/firebase-admin";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";
import { hidePost } from "@/lib/server/admin-post-moderation";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";

export async function PATCH(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const { reportId } = await params;
  if (typeof reportId !== "string" || !/^[a-f0-9]{64}$/.test(reportId)) {
    return fail(400, "INVALID_REPORT", "The report identifier is invalid.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "A valid JSON request body is required.");
  }
  if (body?.action !== "dismiss" && body?.action !== "hide") {
    return fail(400, "INVALID_ACTION", "Choose dismiss or hide.");
  }

  try {
    const reportRef = adminRTDB.ref(`postReports/${reportId}`);
    const reportSnapshot = await reportRef.get();
    const report = reportSnapshot.val();
    if (!report || report.status !== "pending") {
      return fail(
        409,
        "REPORT_NOT_PENDING",
        "This report has already been reviewed.",
      );
    }

    if (body.action === "hide") {
      const result = await hidePost(
        report.postUid,
        report.postId,
        authenticated.decoded.uid,
        `Reported: ${report.reason}`,
      );
      if (!result) {
        return fail(
          404,
          "POST_NOT_FOUND",
          "The reported post is no longer available.",
        );
      }
    }

    const transaction = await runRtdbTransaction(reportRef, (current) => {
      if (!current || current.status !== "pending") return;
      return {
        ...current,
        status: "resolved",
        resolution: body.action === "hide" ? "post_hidden" : "dismissed",
        resolvedAt: Date.now(),
        resolvedBy: authenticated.decoded.uid,
      };
    });
    if (!transaction.committed) {
      return fail(
        409,
        "REPORT_NOT_PENDING",
        "This report has already been reviewed.",
      );
    }
    return ok({ id: reportId, status: "resolved" });
  } catch (error) {
    console.error("PATCH /api/admin/reports/[reportId] failed:", error);
    return fail(500, "SERVER_ERROR", "Could not review this report.");
  }
}
