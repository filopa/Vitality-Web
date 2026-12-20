import { createHash } from "node:crypto";
import {
  CALL_STATUS,
  getCallAcceptDecision,
  getCallEndStatus,
  isCallActiveForUser,
  TERMINAL_CALL_STATUSES,
} from "@/lib/calls/call-state";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { isValidPostId } from "@/lib/server/post-interactions";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

const CALL_LEASE_MS = 60_000;

function normalizeCandidate(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (
    typeof value.candidate !== "string" ||
    !value.candidate ||
    value.candidate.length > 4096
  ) {
    return null;
  }

  const sdpMid =
    value.sdpMid === null || typeof value.sdpMid === "string"
      ? value.sdpMid
      : value.sdpMid === undefined
        ? null
        : undefined;
  const sdpMLineIndex =
    value.sdpMLineIndex === null ||
    (Number.isInteger(value.sdpMLineIndex) &&
      value.sdpMLineIndex >= 0 &&
      value.sdpMLineIndex <= 65_535)
      ? value.sdpMLineIndex
      : value.sdpMLineIndex === undefined
        ? null
        : undefined;
  if (sdpMid === undefined || sdpMLineIndex === undefined) return null;

  return {
    candidate: value.candidate,
    sdpMid,
    sdpMLineIndex,
    ...(typeof value.usernameFragment === "string"
      ? { usernameFragment: value.usernameFragment.slice(0, 256) }
      : {}),
  };
}

function isSessionDescription(value) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    value.type === "answer" &&
    typeof value.sdp === "string" &&
    value.sdp.length > 0 &&
    value.sdp.length <= 200_000
  );
}

function isParticipant(call, uid) {
  return call?.participants?.[uid] === true;
}

function logCallLifecycle(code, callId, action, status) {
  const callIdHash = createHash("sha256")
    .update(callId)
    .digest("hex")
    .slice(0, 12);
  console.warn(
    JSON.stringify({
      event: "call_lifecycle",
      code,
      action,
      callIdHash,
      ...(typeof status === "string" ? { status: status.slice(0, 32) } : {}),
    }),
  );
}

function callNotFound(callId, action) {
  logCallLifecycle("CALL_NOT_FOUND", callId, action);
  return fail(404, "CALL_NOT_FOUND", "This call could not be found.");
}

function userNotParticipant(callId, action, status) {
  logCallLifecycle("USER_NOT_PARTICIPANT", callId, action, status);
  return fail(404, "CALL_NOT_FOUND", "This call could not be found.");
}

function callStateConflict(callId, action, status) {
  logCallLifecycle("CALL_STATE_CONFLICT", callId, action, status);
  return fail(
    409,
    "CALL_STATE_CONFLICT",
    "The call changed while you were answering. Please try again.",
  );
}

function respondToAcceptDecision(decision, callId, status) {
  if (decision === "ready") return null;
  if (decision === "already_accepted_same_answer") {
    return ok({ status: CALL_STATUS.ACCEPTED, idempotent: true });
  }
  if (decision === "missing") return callNotFound(callId, "answer");
  if (decision === "not_participant") {
    return userNotParticipant(callId, "answer", status);
  }
  if (decision === "not_callee") {
    logCallLifecycle("CALL_STATE_CONFLICT", callId, "answer", status);
    return fail(403, "NOT_CALLEE", "Only the invited user can answer.");
  }
  if (decision === "already_accepted") {
    logCallLifecycle("CALL_ALREADY_ACCEPTED", callId, "answer", status);
    return fail(
      409,
      "CALL_ALREADY_ACCEPTED",
      "This call has already been answered on another device.",
    );
  }
  if (decision === "ended" || decision === "expired") {
    logCallLifecycle("CALL_ALREADY_ENDED", callId, "answer", status);
    return fail(
      decision === "expired" ? 410 : 409,
      "CALL_ALREADY_ENDED",
      "This call has already ended.",
    );
  }

  return callStateConflict(callId, "answer", status);
}

async function updateCallIndex(uid, callId, status, expiresAt, expectedStatus) {
  await runRtdbTransaction(
    adminRTDB.ref(`userCalls/${uid}/${callId}`),
    (current) => {
      if (
        !current ||
        current.callId !== callId ||
        current.status !== expectedStatus
      ) {
        return;
      }

      return { ...current, status, expiresAt };
    },
  );
}

export async function GET(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { callId } = await params;
  if (!isValidPostId(callId)) {
    return fail(400, "INVALID_CALL", "The call identifier is invalid.");
  }

  const snapshot = await adminRTDB.ref(`calls/${callId}`).get();
  const call = snapshot.val();
  if (!snapshot.exists()) return callNotFound(callId, "get");
  if (!isParticipant(call, decoded.uid)) {
    return userNotParticipant(callId, "get", call?.status);
  }
  if (call.callId && call.callId !== callId) {
    logCallLifecycle("CALL_ID_MISMATCH", callId, "get", call.status);
  }

  const serverNow = Date.now();
  const remainingMs =
    typeof call.expiresAt === "number"
      ? Math.max(0, call.expiresAt - serverNow)
      : 0;

  let callerName = call.callerName || "";
  let callerAvatar = call.callerAvatar || "";
  if (!callerName && call.callerUid) {
    try {
      const callerSnap = await adminRTDB
        .ref(`users/${call.callerUid}`)
        .get();
      const callerUser = callerSnap.val();
      if (callerUser) {
        callerName =
          callerUser.name || callerUser.username || "Vitality Member";
        callerAvatar =
          callerUser.urlProfile ||
          callerUser.photoURL ||
          callerUser.avatarURL ||
          callerUser.urlAvatar ||
          "";
      }
    } catch {
      // Best-effort caller enrichment.
    }
  }

  return ok({
    call: {
      ...call,
      callId,
      ...(callerName ? { callerName } : {}),
      ...(callerAvatar ? { callerAvatar } : {}),
      remainingMs,
      serverNow,
    },
    serverNow,
  });
}

export async function POST(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { callId } = await params;
  if (!isValidPostId(callId)) {
    return fail(400, "INVALID_CALL", "The call identifier is invalid.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON.");
  }

  const callRef = adminRTDB.ref(`calls/${callId}`);
  if (body?.action === "cleanup") {
    const indexRef = adminRTDB.ref(`userCalls/${decoded.uid}/${callId}`);
    const [callSnapshot, indexSnapshot] = await Promise.all([
      callRef.get(),
      indexRef.get(),
    ]);
    const index = indexSnapshot.val();
    const currentCall = callSnapshot.val();
    const isCallParticipant = isParticipant(currentCall, decoded.uid);
    const isIndexParticipant =
      index?.callerUid === decoded.uid || index?.calleeUid === decoded.uid;

    if (isCallParticipant && isCallActiveForUser(currentCall, decoded.uid)) {
      return ok({
        cleaned: false,
        status: currentCall.status,
        expiresAt: currentCall.expiresAt,
      });
    }

    if (currentCall && !isCallParticipant) {
      logCallLifecycle(
        "USER_NOT_PARTICIPANT",
        callId,
        "cleanup",
        currentCall.status,
      );
      if (isIndexParticipant) {
        await indexRef.remove();
        return ok({ cleaned: true, status: "unavailable" });
      }
      return ok({ cleaned: false, status: "unavailable" });
    }

    if (!currentCall && !isIndexParticipant) {
      logCallLifecycle("CALL_NOT_FOUND", callId, "cleanup");
      return ok({ cleaned: false, status: "missing" });
    }

    const indexSource = isCallParticipant ? currentCall : index;
    if (
      !isValidPostId(indexSource?.callerUid) ||
      !isValidPostId(indexSource?.calleeUid) ||
      (indexSource.callerUid !== decoded.uid &&
        indexSource.calleeUid !== decoded.uid)
    ) {
      await indexRef.remove();
      return ok({
        cleaned: true,
        status: currentCall?.status || "missing",
      });
    }

    await adminRTDB.ref().update({
      [`userCalls/${indexSource.callerUid}/${callId}`]: null,
      [`userCalls/${indexSource.calleeUid}/${callId}`]: null,
    });
    return ok({ cleaned: true, status: currentCall?.status || "missing" });
  }

  const snapshot = await callRef.get();
  const storedCall = snapshot.val();
  if (!snapshot.exists())
    return callNotFound(callId, body?.action || "unknown");
  if (!isParticipant(storedCall, decoded.uid)) {
    return userNotParticipant(
      callId,
      body?.action || "unknown",
      storedCall?.status,
    );
  }
  const call = { ...storedCall, callId };
  if (storedCall.callId && storedCall.callId !== callId) {
    logCallLifecycle(
      "CALL_ID_MISMATCH",
      callId,
      body?.action || "unknown",
      storedCall.status,
    );
  }

  if (body?.action === "candidates") {
    const rawList = Array.isArray(body.candidates) ? body.candidates : [];
    const candidates = rawList
      .slice(0, 40)
      .map((item) => normalizeCandidate(item))
      .filter(Boolean);
    if (!candidates.length) {
      return fail(400, "INVALID_CANDIDATE", "No valid ICE candidates provided.");
    }
    if (!["ringing", "accepted"].includes(call.status)) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "candidates", call.status);
      return fail(409, "CALL_ALREADY_ENDED", "This call has already ended.");
    }
    if (typeof call.expiresAt !== "number" || call.expiresAt <= Date.now()) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "candidates", call.status);
      return fail(410, "CALL_EXPIRED", "This call has expired.");
    }

    const side = decoded.uid === call.callerUid ? "caller" : "callee";
    const batchUpdates = {};
    const ids = [];
    for (const candidate of candidates) {
      const candidateRef = callRef.child(`${side}Candidates`).push();
      if (candidateRef.key) {
        batchUpdates[`${side}Candidates/${candidateRef.key}`] = candidate;
        ids.push(candidateRef.key);
      }
    }
    if (ids.length) {
      await callRef.update(batchUpdates);
    }
    return ok({ candidateIds: ids });
  }

  if (body?.action === "reoffer") {
    if (
      !body.offer ||
      typeof body.offer !== "object" ||
      body.offer.type !== "offer" ||
      typeof body.offer.sdp !== "string" ||
      body.offer.sdp.length > 65_536
    ) {
      return fail(400, "INVALID_OFFER", "The ICE restart offer is invalid.");
    }
    if (call.status !== CALL_STATUS.ACCEPTED) {
      return fail(409, "CALL_STATE_CONFLICT", "This call is not active.");
    }
    const seq = Date.now();
    await callRef.child("renegotiation").set({
      seq,
      fromUid: decoded.uid,
      offer: { type: "offer", sdp: body.offer.sdp },
      answer: null,
    });
    return ok({ seq });
  }

  if (body?.action === "reanswer") {
    if (!isSessionDescription(body.answer)) {
      return fail(400, "INVALID_ANSWER", "The ICE restart answer is invalid.");
    }
    if (call.status !== CALL_STATUS.ACCEPTED) {
      return fail(409, "CALL_STATE_CONFLICT", "This call is not active.");
    }
    await callRef.child("renegotiation/answer").set({
      type: "answer",
      sdp: body.answer.sdp,
      answeredAt: Date.now(),
      fromUid: decoded.uid,
    });
    return ok({ applied: true });
  }

  if (body?.action === "candidate") {
    const candidate = normalizeCandidate(body.candidate);
    if (!candidate) {
      return fail(400, "INVALID_CANDIDATE", "The ICE candidate is invalid.");
    }
    if (!["ringing", "accepted"].includes(call.status)) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "candidate", call.status);
      return fail(409, "CALL_ALREADY_ENDED", "This call has already ended.");
    }
    if (typeof call.expiresAt !== "number" || call.expiresAt <= Date.now()) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "candidate", call.status);
      return fail(410, "CALL_EXPIRED", "This call has expired.");
    }

    const side = decoded.uid === call.callerUid ? "caller" : "callee";
    const candidateRef = callRef.child(`${side}Candidates`).push();
    if (!candidateRef.key) {
      return fail(500, "CANDIDATE_FAILED", "Could not add the ICE candidate.");
    }
    await candidateRef.set(candidate);
    return ok({ candidateId: candidateRef.key });
  }

  if (body?.action === "answer") {
    if (!isSessionDescription(body.answer)) {
      return fail(400, "INVALID_ANSWER", "The call answer is invalid.");
    }
    const decision = getCallAcceptDecision(
      call,
      decoded.uid,
      body.answer,
      Date.now(),
    );
    const decisionResponse = respondToAcceptDecision(
      decision,
      callId,
      call.status,
    );
    if (decisionResponse) return decisionResponse;

    const answeredAt = Date.now();
    const expiresAt = answeredAt + CALL_LEASE_MS;
    const transaction = await runRtdbTransaction(callRef, (current) => {
      if (
        getCallAcceptDecision(current, decoded.uid, body.answer, answeredAt) !==
        "ready"
      )
        return;
      return {
        ...current,
        callId,
        answer: body.answer,
        status: CALL_STATUS.ACCEPTED,
        answeredAt,
        expiresAt,
      };
    });
    if (!transaction.committed) {
      const latestCall = transaction.snapshot.val();
      const latestDecision = getCallAcceptDecision(
        latestCall,
        decoded.uid,
        body.answer,
        Date.now(),
      );
      return (
        respondToAcceptDecision(latestDecision, callId, latestCall?.status) ||
        callStateConflict(callId, "answer", latestCall?.status)
      );
    }

    const acceptedCall = transaction.snapshot.val();
    await Promise.all([
      updateCallIndex(
        acceptedCall.callerUid,
        callId,
        CALL_STATUS.ACCEPTED,
        expiresAt,
        CALL_STATUS.RINGING,
      ),
      updateCallIndex(
        acceptedCall.calleeUid,
        callId,
        CALL_STATUS.ACCEPTED,
        expiresAt,
        CALL_STATUS.RINGING,
      ),
    ]);

    const latestSnapshot = await callRef.get();
    const latestCall = latestSnapshot.val();
    if (
      !latestSnapshot.exists() ||
      latestCall?.status !== CALL_STATUS.ACCEPTED ||
      latestCall?.answer?.sdp !== body.answer.sdp
    ) {
      const latestDecision = getCallAcceptDecision(
        latestCall,
        decoded.uid,
        body.answer,
        Date.now(),
      );
      return (
        respondToAcceptDecision(latestDecision, callId, latestCall?.status) ||
        callStateConflict(callId, "answer", latestCall?.status)
      );
    }
    return ok({ status: CALL_STATUS.ACCEPTED });
  }

  if (body?.action === "heartbeat") {
    if (call.status !== CALL_STATUS.ACCEPTED) {
      const code = TERMINAL_CALL_STATUSES.has(call.status)
        ? "CALL_ALREADY_ENDED"
        : "CALL_STATE_CONFLICT";
      logCallLifecycle(code, callId, "heartbeat", call.status);
      return fail(409, code, "This call is not active.");
    }
    if (typeof call.expiresAt !== "number" || call.expiresAt <= Date.now()) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "heartbeat", call.status);
      return fail(410, "CALL_EXPIRED", "This call has expired.");
    }

    const heartbeatAt = Date.now();
    const expiresAt = heartbeatAt + CALL_LEASE_MS;
    const isCallerSide = decoded.uid === call.callerUid;
    const myBeatField = isCallerSide ? "callerHeartbeatAt" : "calleeHeartbeatAt";
    const peerBeatField = isCallerSide
      ? "calleeHeartbeatAt"
      : "callerHeartbeatAt";
    const PEER_STALE_MS = 75_000;

    let peerTimedOut = false;
    const transaction = await runRtdbTransaction(callRef, (current) => {
      peerTimedOut = false;
      if (
        !current ||
        current.status !== CALL_STATUS.ACCEPTED ||
        typeof current.expiresAt !== "number" ||
        current.expiresAt <= heartbeatAt
      ) {
        return;
      }
      const peerLastSeen =
        current[peerBeatField] || current.answeredAt || current.createdAt || 0;
      if (peerLastSeen && heartbeatAt - peerLastSeen > PEER_STALE_MS) {
        peerTimedOut = true;
        return {
          callId,
          callerUid: current.callerUid,
          calleeUid: current.calleeUid,
          participants: current.participants,
          status: CALL_STATUS.ENDED,
          endedAt: heartbeatAt,
          endedBy: "peer_timeout",
        };
      }
      return { ...current, [myBeatField]: heartbeatAt, expiresAt };
    });

    if (peerTimedOut) {
      await adminRTDB.ref().update({
        [`userCalls/${call.callerUid}/${callId}`]: null,
        [`userCalls/${call.calleeUid}/${callId}`]: null,
      });
      return fail(410, "CALL_EXPIRED", "The other participant disconnected.");
    }

    if (!transaction.committed) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "heartbeat", call.status);
      return fail(410, "CALL_EXPIRED", "This call has expired.");
    }

    await Promise.all([
      updateCallIndex(
        call.callerUid,
        callId,
        CALL_STATUS.ACCEPTED,
        expiresAt,
        CALL_STATUS.ACCEPTED,
      ),
      updateCallIndex(
        call.calleeUid,
        callId,
        CALL_STATUS.ACCEPTED,
        expiresAt,
        CALL_STATUS.ACCEPTED,
      ),
    ]);
    return ok({ expiresAt });
  }

  if (body?.action === "end") {
    const endedAt = Date.now();
    const transaction = await runRtdbTransaction(callRef, (current) => {
      const status = getCallEndStatus(current, decoded.uid, body.reason);
      if (!status) return;
      return {
        callId,
        callerUid: current.callerUid,
        calleeUid: current.calleeUid,
        participants: current.participants,
        status,
        endedAt,
        endedBy: decoded.uid,
      };
    });
    const finalCall = transaction.snapshot.val();
    if (!finalCall) {
      return callNotFound(callId, "end");
    }

    if (!TERMINAL_CALL_STATUSES.has(finalCall.status)) {
      return ok({ status: finalCall.status });
    }
    if (!transaction.committed) {
      logCallLifecycle("CALL_ALREADY_ENDED", callId, "end", finalCall.status);
    }

    await adminRTDB.ref().update({
      [`userCalls/${finalCall.callerUid}/${callId}`]: null,
      [`userCalls/${finalCall.calleeUid}/${callId}`]: null,
    });
    return ok({ status: finalCall.status });
  }

  return fail(400, "INVALID_ACTION", "The call action is invalid.");
}
