import { adminRTDB } from "@/lib/firebase-admin";
import {
  canDecideRecordAccess,
  canRequestRecordAccess,
  isValidUid,
  isVerifiedDoctor,
  RECORD_ACCESS_STATUS,
} from "@/lib/records-access";
import { authenticate, fail, ok } from "@/lib/server/api";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

export async function GET(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const patientUid = (
    new URL(request.url).searchParams.get("patientUid") ?? ""
  ).trim();

  try {
    // Doctor checking their own access status for a specific patient
    if (patientUid) {
      if (!isValidUid(patientUid)) {
        return fail(400, "INVALID_UID", "A valid patient ID is required.");
      }
      const canRequest =
        isVerifiedDoctor(user) && patientUid !== decoded.uid;
      if (!canRequest) {
        return ok({
          canRequest: false,
          status:
            patientUid === decoded.uid
              ? RECORD_ACCESS_STATUS.APPROVED
              : RECORD_ACCESS_STATUS.NONE,
        });
      }

      const snap = await adminRTDB
        .ref(`recordAccess/${patientUid}/${decoded.uid}`)
        .get();
      const access = snap.val();
      return ok({
        canRequest: true,
        status: access?.status || RECORD_ACCESS_STATUS.NONE,
        requestedAt: access?.requestedAt ?? null,
        decidedAt: access?.decidedAt ?? null,
      });
    }

    // Patient listing all doctor requests & active grants for their own records
    const snap = await adminRTDB.ref(`recordAccess/${decoded.uid}`).get();
    const raw = snap.val() || {};
    const requests = Object.entries(raw)
      .filter(([, entry]) => entry && typeof entry === "object")
      .map(([doctorUid, entry]) => ({
        doctorUid,
        doctorName: entry.doctorName || "Verified Doctor",
        doctorUsername: entry.doctorUsername || "",
        doctorSpecialty: entry.doctorSpecialty || "",
        doctorAvatar: entry.doctorAvatar || "",
        status: entry.status || RECORD_ACCESS_STATUS.PENDING,
        note: entry.note || "",
        requestedAt: entry.requestedAt ?? 0,
        decidedAt: entry.decidedAt ?? null,
      }))
      .sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));

    return ok({ requests });
  } catch (err) {
    console.error("GET /api/auth/records/access failed:", err);
    return fail(
      500,
      "ACCESS_UNAVAILABLE",
      "Could not load medical records access permissions.",
    );
  }
}

export async function POST(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const patientUid =
    typeof body?.patientUid === "string" ? body.patientUid.trim() : "";
  const note =
    typeof body?.note === "string" ? body.note.trim().slice(0, 250) : "";

  const check = canRequestRecordAccess({
    requester: user,
    requesterUid: decoded.uid,
    patientUid,
  });
  if (!check.allowed) {
    return fail(
      check.code === "VERIFIED_DOCTOR_REQUIRED" ? 403 : 400,
      check.code,
      check.message,
    );
  }

  try {
    const patientSnap = await adminRTDB.ref(`users/${patientUid}`).get();
    if (!patientSnap.exists()) {
      return fail(404, "USER_NOT_FOUND", "That user could not be found.");
    }

    const accessRef = adminRTDB.ref(`recordAccess/${patientUid}/${decoded.uid}`);
    const now = Date.now();
    const doctorName =
      user?.name || user?.username || "Verified Doctor";
    const doctorAvatar =
      user?.urlProfile || user?.photoURL || user?.avatarURL || user?.urlAvatar || "";

    let alreadyStatus = null;
    const tx = await runRtdbTransaction(accessRef, (current) => {
      alreadyStatus = null;
      if (
        current?.status === RECORD_ACCESS_STATUS.PENDING ||
        current?.status === RECORD_ACCESS_STATUS.APPROVED
      ) {
        alreadyStatus = current.status;
        return;
      }
      return {
        doctorUid: decoded.uid,
        doctorName,
        doctorUsername: user?.username || "",
        doctorSpecialty: user?.specialty || "",
        doctorAvatar,
        status: RECORD_ACCESS_STATUS.PENDING,
        note,
        requestedAt: now,
        updatedAt: now,
      };
    });

    if (!tx.committed) {
      return ok({
        status: alreadyStatus || RECORD_ACCESS_STATUS.PENDING,
        alreadyExists: true,
      });
    }

    const notifRef = adminRTDB.ref(`notifications/${patientUid}`).push();
    if (notifRef.key) {
      await notifRef.set({
        id: notifRef.key,
        type: "recordAccessRequest",
        from: decoded.uid,
        doctorUid: decoded.uid,
        doctorName,
        doctorSpecialty: user?.specialty || "",
        note,
        title: "Medical records access request",
        message: `Dr. ${doctorName}${user?.specialty ? ` (${user.specialty})` : ""} requested permission to view your medical reports and vitals.`,
        createdAt: now,
        read: false,
      });
    }

    return ok({ status: RECORD_ACCESS_STATUS.PENDING, requestedAt: now }, 201);
  } catch (err) {
    console.error("POST /api/auth/records/access failed:", err);
    return fail(
      500,
      "REQUEST_FAILED",
      "Could not send the medical records access request.",
    );
  }
}

export async function PATCH(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const doctorUid =
    typeof body?.doctorUid === "string" ? body.doctorUid.trim() : "";
  const action = typeof body?.action === "string" ? body.action.trim() : "";

  if (!isValidUid(doctorUid)) {
    return fail(400, "INVALID_UID", "A valid doctor ID is required.");
  }
  if (!["approve", "decline", "revoke"].includes(action)) {
    return fail(400, "INVALID_ACTION", "Choose approve, decline, or revoke.");
  }

  try {
    const accessRef = adminRTDB.ref(`recordAccess/${decoded.uid}/${doctorUid}`);
    const now = Date.now();
    let decisionError = null;
    let nextStatus = null;

    const tx = await runRtdbTransaction(accessRef, (current) => {
      decisionError = null;
      const decision = canDecideRecordAccess({
        actorUid: decoded.uid,
        patientUid: decoded.uid,
        doctorUid,
        action,
        currentRecord: current,
      });
      if (!decision.allowed) {
        decisionError = decision;
        return;
      }
      nextStatus = decision.nextStatus;
      return {
        ...current,
        status: nextStatus,
        decidedAt: now,
        updatedAt: now,
      };
    });

    if (!tx.committed) {
      const code = decisionError?.code || "REQUEST_NOT_FOUND";
      const status = code === "REQUEST_NOT_FOUND" ? 404 : 409;
      return fail(
        status,
        code,
        decisionError?.message || "Could not update this access request.",
      );
    }

    const patientName = user?.name || user?.username || "A patient";
    const notifRef = adminRTDB.ref(`notifications/${doctorUid}`).push();
    if (notifRef.key) {
      const label =
        action === "approve"
          ? `${patientName} approved your request to view their medical reports.`
          : action === "decline"
            ? `${patientName} declined your request to view their medical reports.`
            : `${patientName} revoked access to their medical reports.`;
      await notifRef.set({
        id: notifRef.key,
        type: "recordAccessResponse",
        from: decoded.uid,
        patientUid: decoded.uid,
        action,
        title:
          action === "approve"
            ? "Records access approved"
            : action === "decline"
              ? "Records access declined"
              : "Records access revoked",
        message: label,
        createdAt: now,
        read: false,
      });
    }

    return ok({ doctorUid, status: nextStatus, decidedAt: now });
  } catch (err) {
    console.error("PATCH /api/auth/records/access failed:", err);
    return fail(
      500,
      "ACCESS_UPDATE_FAILED",
      "Could not update medical records access.",
    );
  }
}
