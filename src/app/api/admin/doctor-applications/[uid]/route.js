import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import { syncPublicProfile } from "@/lib/server/public-profiles";

const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const APPLICATION_CACHE_TIMEOUT_MS = 10_000;

async function withApplicationCache(ref, callback) {
  let listener;
  let timeout;

  try {
    await new Promise((resolve, reject) => {
      listener = (snapshot) => {
        if (snapshot.exists()) resolve();
      };
      timeout = setTimeout(
        () =>
          reject(
            new Error("Timed out waiting for the doctor application data."),
          ),
        APPLICATION_CACHE_TIMEOUT_MS,
      );
      ref.on("value", listener, (error) => reject(error));
    });

    return await callback();
  } finally {
    clearTimeout(timeout);
    if (listener) ref.off("value", listener);
  }
}

export async function PATCH(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const { uid } = await params;
  if (!UID_PATTERN.test(uid)) {
    return fail(400, "INVALID_UID", "The account identifier is invalid.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_JSON", "The review decision is invalid.");
  }

  const decision = body?.decision;
  const rejectionReason = String(body?.rejectionReason ?? "").trim();
  if (
    !["approve", "reject", "reopen"].includes(decision) ||
    (decision === "reject" &&
      (rejectionReason.length < 3 || rejectionReason.length > 500))
  ) {
    return fail(400, "INVALID_DECISION", "Provide a valid review decision.");
  }

  try {
    const userRef = adminRTDB.ref(`users/${uid}`);
    const applicationRef = adminRTDB.ref(`doctorApplications/${uid}`);
    const [userSnapshot, applicationSnapshot] = await Promise.all([
      userRef.get(),
      applicationRef.get(),
    ]);

    if (!userSnapshot.exists() || !applicationSnapshot.exists()) {
      return fail(
        404,
        "APPLICATION_NOT_FOUND",
        "This application was not found.",
      );
    }

    if (decision === "reopen") {
      const reopenedAt = Date.now();
      const result = await withApplicationCache(applicationRef, () =>
        applicationRef.transaction((application) => {
          if (application?.status !== "rejected") return;
          return {
            ...application,
            status: "pending",
            rejectionReason: null,
            reviewedAt: null,
            reviewedBy: null,
            reopenedAt,
            reopenedBy: authenticated.decoded.uid,
            reviewHistory: [
              ...(Array.isArray(application.reviewHistory)
                ? application.reviewHistory
                : []),
              {
                status: "rejected",
                rejectionReason: application.rejectionReason ?? null,
                reviewedAt: application.reviewedAt ?? null,
                reviewedBy: application.reviewedBy ?? null,
                reopenedAt,
                reopenedBy: authenticated.decoded.uid,
              },
            ],
            updatedAt: reopenedAt,
          };
        }),
      );

      if (!result.committed && result.snapshot.val()?.status !== "pending") {
        return fail(
          409,
          "APPLICATION_NOT_REOPENABLE",
          "Only rejected applications can be reopened.",
        );
      }

      await userRef.update({ doctorApplicationStatus: "pending" });
      const updatedApplication = await applicationRef.get();
      return ok({
        uid,
        status: "pending",
        application: updatedApplication.val(),
      });
    }

    const finalStatus = decision === "approve" ? "approved" : "rejected";
    const reviewedAt = Date.now();
    let reviewedApplication;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await withApplicationCache(applicationRef, () =>
        applicationRef.transaction((application) => {
          if (application?.status !== "pending") return;
          return {
            ...application,
            status: finalStatus,
            rejectionReason: decision === "reject" ? rejectionReason : null,
            reviewedAt,
            reviewedBy: authenticated.decoded.uid,
            updatedAt: reviewedAt,
          };
        }),
      );
      reviewedApplication = result.snapshot.val();
      if (result.committed || reviewedApplication?.status === finalStatus) {
        break;
      }

      reviewedApplication = (await applicationRef.get()).val();
      if (reviewedApplication?.status === finalStatus) break;
      if (reviewedApplication?.status !== "pending") {
        const message =
          reviewedApplication?.status === "rejected"
            ? "This application was rejected. Reopen it before approval."
            : reviewedApplication?.status === "approved"
              ? "This application is already approved."
              : "This application is no longer pending.";
        return fail(409, "APPLICATION_ALREADY_REVIEWED", message);
      }
    }

    if (reviewedApplication?.status !== finalStatus) {
      console.error(
        "Doctor application review transaction did not commit while the application remained pending.",
      );
      return fail(
        503,
        "APPLICATION_REVIEW_UNAVAILABLE",
        "The application is still pending. Please try the review again.",
      );
    }

    if (decision === "approve") {
      await userRef.update({
        type: "doctor",
        verified: true,
        specialty: String(reviewedApplication.specialty ?? ""),
        licenseNumber: String(reviewedApplication.licenseNumber ?? ""),
        licenseIssuer: String(reviewedApplication.licenseIssuer ?? ""),
        licenseYear: String(reviewedApplication.licenseYear ?? ""),
        doctorApplicationStatus: "approved",
      });
      await syncPublicProfile(uid);
    } else {
      await userRef.update({ doctorApplicationStatus: "rejected" });
    }

    const updatedApplication = await applicationRef.get();
    return ok({
      uid,
      status: finalStatus,
      application: updatedApplication.val(),
    });
  } catch (err) {
    console.error("PATCH /api/admin/doctor-applications/[uid] failed:", err);
    return fail(500, "SERVER_ERROR", "Could not save the application review.");
  }
}
