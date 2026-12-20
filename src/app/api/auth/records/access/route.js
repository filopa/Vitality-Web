import { adminRTDB } from "@/lib/firebase-admin";
import {
  canDecideRecordAccess,
  canRequestRecordAccess,
  isValidUid,
  isVerifiedDoctor,
  RECORD_ACCESS_STATUS,
} from "@/lib/records-access";
import { authenticate, fail, ok } from "@/lib/server/api";
import { isBlockedBetween } from "@/lib/server/blocks";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

const RE_REQUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export async function GET(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const searchParams = new URL(request.url).searchParams;
  const patientUid = (searchParams.get("patientUid") ?? "").trim();
  const roleParam = (searchParams.get("role") ?? "").trim();

  try {
    // Verified doctor listing their approved & pending patients ("My Patients")
    if (roleParam === "doctor") {
      if (!isVerifiedDoctor(user)) {
        return fail(
          403,
          "VERIFIED_DOCTOR_REQUIRED",
          "Only verified doctors can view patient access grants.",
        );
      }

      const grantsSnap = await adminRTDB
        .ref(`doctorRecordGrants/${decoded.uid}`)
        .get();
      const rawGrants = grantsSnap.val() || {};
      const entries = Object.entries(rawGrants).filter(
        ([uid, val]) => isValidUid(uid) && val && typeof val === "object",
      );

      const patients = await Promise.all(
        entries.map(async ([pUid, grant]) => {
          const [uSnap, accessSnap] = await Promise.all([
            adminRTDB.ref(`users/${pUid}`).get(),
            adminRTDB.ref(`recordAccess/${pUid}/${decoded.uid}`).get(),
          ]);
          const u = uSnap.val() || {};
          const access = accessSnap.val() || grant;
          return {
            patientUid: pUid,
            name: u.name || u.username || "Patient",
            username: u.username || "",
            avatar:
              u.urlProfile || u.photoURL || u.avatarURL || u.urlAvatar || "",
            status: access.status || RECORD_ACCESS_STATUS.PENDING,
            requestedAt: access.requestedAt ?? grant.requestedAt ?? 0,
            decidedAt: access.decidedAt ?? grant.decidedAt ?? null,
          };
        }),
      );

      patients.sort(
        (a, b) =>
          (b.decidedAt || b.requestedAt || 0) -
          (a.decidedAt || a.requestedAt || 0),
      );
      return ok({ patients });
    }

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

    // Patient listing all doctor requests, active grants & recent view audit logs
    const [snap, logsSnap] = await Promise.all([
      adminRTDB.ref(`recordAccess/${decoded.uid}`).get(),
      adminRTDB
        .ref(`recordAccessLogs/${decoded.uid}`)
        .limitToLast(50)
        .get(),
    ]);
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

    const rawLogs = logsSnap.val() || {};
    const auditLogs = Object.entries(rawLogs)
      .filter(([, entry]) => entry && typeof entry === "object")
      .map(([id, entry]) => ({
        id,
        doctorUid: entry.doctorUid || "",
        doctorName: entry.doctorName || "Verified Doctor",
        recordId: entry.recordId || "",
        recordTitle: entry.recordTitle || "Medical report",
        action: entry.action || "viewed_file",
        at: entry.at || 0,
      }))
      .sort((a, b) => (b.at || 0) - (a.at || 0));

    return ok({ requests, auditLogs });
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
    const rateLimit = await checkRateLimit({
      bucket: "record-access-request",
      identifier: decoded.uid,
      limit: 10,
      windowMs: 10 * 60 * 1000,
    });
    if (!rateLimit.allowed) {
      return fail(
        429,
        "RATE_LIMITED",
        "Too many access requests. Please wait before requesting again.",
      );
    }

    if (await isBlockedBetween(decoded.uid, patientUid)) {
      return fail(
        403,
        "BLOCKED",
        "You cannot request medical records access for this user.",
      );
    }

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
    let cooldownRemainingMs = 0;
    const tx = await runRtdbTransaction(accessRef, (current) => {
      alreadyStatus = null;
      cooldownRemainingMs = 0;
      if (
        current?.status === RECORD_ACCESS_STATUS.PENDING ||
        current?.status === RECORD_ACCESS_STATUS.APPROVED
      ) {
        alreadyStatus = current.status;
        return;
      }
      if (
        (current?.status === RECORD_ACCESS_STATUS.DECLINED ||
          current?.status === RECORD_ACCESS_STATUS.REVOKED) &&
        typeof current.decidedAt === "number" &&
        now - current.decidedAt < RE_REQUEST_COOLDOWN_MS
      ) {
        cooldownRemainingMs = RE_REQUEST_COOLDOWN_MS - (now - current.decidedAt);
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
      if (cooldownRemainingMs > 0) {
        return fail(
          429,
          "REQUEST_COOLDOWN",
          "Please wait 24 hours before requesting access from this patient again.",
        );
      }
      return ok({
        status: alreadyStatus || RECORD_ACCESS_STATUS.PENDING,
        alreadyExists: true,
      });
    }

    await adminRTDB
      .ref(`doctorRecordGrants/${decoded.uid}/${patientUid}`)
      .set({
        patientUid,
        status: RECORD_ACCESS_STATUS.PENDING,
        requestedAt: now,
        updatedAt: now,
      });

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
    await adminRTDB
      .ref(`doctorRecordGrants/${doctorUid}/${decoded.uid}`)
      .update({
        patientUid: decoded.uid,
        status: nextStatus,
        decidedAt: now,
        updatedAt: now,
      });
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
