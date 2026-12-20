export const CALL_STATUS = Object.freeze({
  RINGING: "ringing",
  ACCEPTED: "accepted",
  CONNECTING: "connecting",
  CONNECTED: "connected",
  DECLINED: "declined",
  CANCELLED: "cancelled",
  MISSED: "missed",
  ENDED: "ended",
  FAILED: "failed",
});

export const ACTIVE_CALL_STATUSES = new Set([
  CALL_STATUS.RINGING,
  CALL_STATUS.ACCEPTED,
]);

export const TERMINAL_CALL_STATUSES = new Set([
  CALL_STATUS.DECLINED,
  CALL_STATUS.CANCELLED,
  CALL_STATUS.MISSED,
  CALL_STATUS.ENDED,
  CALL_STATUS.FAILED,
]);

export function isCallActiveForUser(call, uid, now = Date.now()) {
  return (
    call?.participants?.[uid] === true &&
    ACTIVE_CALL_STATUSES.has(call.status) &&
    typeof call.expiresAt === "number" &&
    call.expiresAt > now
  );
}

export function getCallAcceptDecision(call, uid, answer, now = Date.now()) {
  if (!call) return "missing";
  if (call?.participants?.[uid] !== true) return "not_participant";
  if (uid !== call.calleeUid) return "not_callee";
  if (TERMINAL_CALL_STATUSES.has(call.status)) return "ended";
  if (typeof call.expiresAt !== "number" || call.expiresAt <= now) {
    return "expired";
  }
  if (call.status === CALL_STATUS.ACCEPTED) {
    return call.answer?.sdp === answer?.sdp
      ? "already_accepted_same_answer"
      : "already_accepted";
  }
  if (call.status !== CALL_STATUS.RINGING) return "state_conflict";
  return "ready";
}

export function getIncomingCallEntries(userCalls) {
  if (!userCalls || typeof userCalls !== "object" || Array.isArray(userCalls)) {
    return [];
  }

  return Object.entries(userCalls)
    .filter(
      ([callId, entry]) =>
        /^[A-Za-z0-9_-]{1,128}$/.test(callId) &&
        entry?.direction === "incoming" &&
        entry.status === CALL_STATUS.RINGING,
    )
    .map(([callId, entry]) => ({ ...entry, callId }))
    .sort(
      (a, b) =>
        (typeof b.createdAt === "number" ? b.createdAt : 0) -
        (typeof a.createdAt === "number" ? a.createdAt : 0),
    );
}

export function getCallEndStatus(call, uid, reason) {
  if (!call || TERMINAL_CALL_STATUSES.has(call.status)) return null;

  if (
    ["declined", "missed"].includes(reason) &&
    call.status !== CALL_STATUS.RINGING
  ) {
    return null;
  }

  if (reason === "missed") return CALL_STATUS.MISSED;
  if (
    reason === "cancelled" &&
    uid === call.callerUid &&
    call.status === CALL_STATUS.RINGING
  ) {
    return CALL_STATUS.CANCELLED;
  }
  if (reason === "declined" && uid === call.calleeUid) {
    return CALL_STATUS.DECLINED;
  }
  return CALL_STATUS.ENDED;
}
