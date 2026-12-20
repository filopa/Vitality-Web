import { createHash } from "node:crypto";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { isValidPostId } from "@/lib/server/post-interactions";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

const REPORT_REASONS = new Set([
  "spam",
  "misinformation",
  "harassment",
  "inappropriate",
  "other",
]);

export async function POST(request) {
  const authenticated = await authenticate(request);
  if (authenticated.error) return authenticated.error;

  const rateLimit = await checkRateLimit({
    bucket: "post-report",
    identifier: authenticated.decoded.uid,
    limit: 15,
    windowMs: 10 * 60 * 1000,
  });
  if (!rateLimit.allowed) {
    return fail(
      429,
      "RATE_LIMITED",
      "Too many reports submitted. Please try again later.",
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "A valid JSON request body is required.");
  }

  const uid = typeof body?.uid === "string" ? body.uid : "";
  const postId = typeof body?.postId === "string" ? body.postId : "";
  const reason = typeof body?.reason === "string" ? body.reason : "";
  const details =
    typeof body?.details === "string" ? body.details.trim().slice(0, 500) : "";

  if (
    !uid ||
    uid.length > 128 ||
    [".", "#", "$", "/", "[", "]"].some((character) =>
      uid.includes(character),
    ) ||
    !isValidPostId(postId) ||
    !REPORT_REASONS.has(reason)
  ) {
    return fail(400, "INVALID_REPORT", "The report details are invalid.");
  }
  if (uid === authenticated.decoded.uid) {
    return fail(400, "SELF_REPORT", "You cannot report your own post.");
  }

  try {
    const postSnapshot = await adminRTDB.ref(`posts/${uid}/${postId}`).get();
    if (!postSnapshot.exists()) {
      return fail(404, "POST_NOT_FOUND", "This post is no longer available.");
    }

    const post = postSnapshot.val();
    const userSnapshot = await adminRTDB.ref(`users/${uid}`).get();
    const author = userSnapshot.val() ?? {};
    const reporter = authenticated.user ?? {};
    const reportId = createHash("sha256")
      .update(JSON.stringify([authenticated.decoded.uid, uid, postId]))
      .digest("hex");
    const reportRef = adminRTDB.ref(`postReports/${reportId}`);
    const result = await runRtdbTransaction(reportRef, (current) => {
      if (current) return;
      return {
        status: "pending",
        reason,
        details,
        postUid: uid,
        postId,
        postExcerpt: String(post.text ?? "").slice(0, 500),
        postAuthorName: author.name || author.username || "Vitality member",
        reporterUid: authenticated.decoded.uid,
        reporterName: reporter.name || reporter.username || "Vitality member",
        createdAt: Date.now(),
      };
    });

    if (!result.committed) {
      return fail(
        409,
        "ALREADY_REPORTED",
        "You have already reported this post.",
      );
    }
    return ok({ submitted: true }, 201);
  } catch (error) {
    console.error("POST /api/auth/reports failed:", error);
    return fail(500, "SERVER_ERROR", "Could not submit this report.");
  }
}
