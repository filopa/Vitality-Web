import { CALL_STATUS, isCallActiveForUser } from "@/lib/calls/call-state";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { isBlockedBetween } from "@/lib/server/blocks";
import { sendCallPush } from "@/lib/server/call-push";
import { isValidPostId } from "@/lib/server/post-interactions";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

const RING_TIMEOUT_MS = 45_000;
const CALL_START_COOLDOWN_MS = 10_000;
const CALL_CREATION_LOCK_MS = 30_000;

function isSessionDescription(value, type) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    value.type === type &&
    typeof value.sdp === "string" &&
    value.sdp.length > 0 &&
    value.sdp.length <= 200_000
  );
}

function getPublicUser(user, uid) {
  return {
    uid,
    name: String(user?.name || user?.username || "Vitality Member").slice(
      0,
      80,
    ),
    avatar:
      user?.urlAvatar ||
      user?.photoURL ||
      user?.avatarURL ||
      user?.urlProfile ||
      "",
  };
}

async function hasActiveCall(uid) {
  const snapshot = await adminRTDB.ref(`userCalls/${uid}`).get();
  const activeEntries = Object.entries(snapshot.val() || {}).filter(
    ([, call]) => call && typeof call === "object",
  );
  const now = Date.now();
  const activeCalls = await Promise.all(
    activeEntries.map(async ([callId, index]) => {
      const indexRef = adminRTDB.ref(`userCalls/${uid}/${callId}`);
      if (!isValidPostId(callId)) {
        await indexRef.remove();
        return false;
      }

      const callSnapshot = await adminRTDB.ref(`calls/${callId}`).get();
      const call = callSnapshot.val();
      if (isCallActiveForUser(call, uid, now)) {
        return { source: "userCalls", status: call.status };
      }

      const owner = call || index;
      const callerUid = owner?.callerUid;
      const calleeUid = owner?.calleeUid;
      if (
        isValidPostId(callerUid) &&
        isValidPostId(calleeUid) &&
        (callerUid === uid || calleeUid === uid)
      ) {
        await adminRTDB.ref().update({
          [`userCalls/${callerUid}/${callId}`]: null,
          [`userCalls/${calleeUid}/${callId}`]: null,
        });
      } else {
        await indexRef.remove();
      }
      return null;
    }),
  );

  const activeIndexedCall = activeCalls.find(Boolean);
  if (activeIndexedCall) return activeIndexedCall;

  const [callerCalls, calleeCalls] = await Promise.all([
    adminRTDB.ref("calls").orderByChild("callerUid").equalTo(uid).get(),
    adminRTDB.ref("calls").orderByChild("calleeUid").equalTo(uid).get(),
  ]);
  const scanNow = Date.now();
  for (const snapshot of [callerCalls, calleeCalls]) {
    const activeCall = Object.values(snapshot.val() || {}).find((call) =>
      isCallActiveForUser(call, uid, scanNow),
    );
    if (activeCall) return { source: "calls", status: activeCall.status };
  }
  return null;
}

function logCallStartConflict(
  reason,
  callerActive,
  recipientActive,
  lockConflict = null,
) {
  const summarize = (active) =>
    active
      ? {
          source: active.source,
          status:
            typeof active.status === "string"
              ? active.status.slice(0, 32)
              : "unknown",
        }
      : null;
  console.warn(
    JSON.stringify({
      event: "call_start_conflict",
      reason,
      caller: summarize(callerActive),
      recipient: summarize(recipientActive),
      ...(lockConflict
        ? {
            stage: lockConflict.stage,
            blockedRole: lockConflict.blockedRole,
            lockExpiresInMs: lockConflict.lockExpiresInMs,
          }
        : {}),
    }),
  );
}

function userBusyResponse(callerActive, recipientActive) {
  logCallStartConflict("active_call", callerActive, recipientActive);
  return fail(
    409,
    "USER_BUSY",
    "A call is active or ringing for one of the users.",
  );
}

function callStartInProgressResponse(lockConflict) {
  logCallStartConflict("creation_in_progress", null, null, lockConflict);
  return fail(
    409,
    "CALL_START_IN_PROGRESS",
    "Another call request is being processed. Please try again.",
  );
}

async function reserveCallStart(uid) {
  const now = Date.now();
  const result = await runRtdbTransaction(
    adminRTDB.ref(`callStartLimits/${uid}`),
    (current) => {
      if (current?.nextAllowedAt > now) return;
      return { nextAllowedAt: now + CALL_START_COOLDOWN_MS };
    },
  );
  return result.committed;
}

async function releaseCallStartLocks(uids, callId) {
  await Promise.all(
    uids.map((uid) =>
      runRtdbTransaction(
        adminRTDB.ref(`callStartLocks/${uid}`),
        (current) => {
          if (current?.callId !== callId) return;
          return null;
        },
      ),
    ),
  );
}

async function acquireCallStartLocks(uids, callId) {
  const acquired = [];
  const participants = [
    ...new Map(uids.map((item) => [item.uid, item])).values(),
  ].sort((a, b) => a.uid.localeCompare(b.uid));
  try {
    for (const { uid, role } of participants) {
      const now = Date.now();
      const result = await runRtdbTransaction(
        adminRTDB.ref(`callStartLocks/${uid}`),
        (current) => {
          if (current?.expiresAt > now) return;
          return { callId, expiresAt: now + CALL_CREATION_LOCK_MS };
        },
      );

      if (!result.committed) {
        await releaseCallStartLocks(acquired, callId);
        const currentLock = result.snapshot.val();
        return {
          acquired: false,
          conflict: {
            stage: "acquire",
            blockedRole: role,
            lockExpiresInMs:
              typeof currentLock?.expiresAt === "number"
                ? Math.max(0, currentLock.expiresAt - now)
                : null,
          },
        };
      }
      acquired.push(uid);
    }
  } catch (error) {
    if (acquired.length) {
      try {
        await releaseCallStartLocks(acquired, callId);
      } catch (releaseError) {
        console.error(
          "Could not release partially acquired call start locks:",
          releaseError,
        );
      }
    }
    throw error;
  }
  return { acquired: true, uids: acquired };
}

async function renewCallStartLocks(uids, callId, callerUid) {
  for (const uid of uids) {
    const now = Date.now();
    const result = await runRtdbTransaction(
      adminRTDB.ref(`callStartLocks/${uid}`),
      (current) => {
        if (current?.callId !== callId) return;
        return { callId, expiresAt: now + CALL_CREATION_LOCK_MS };
      },
    );
    if (!result.committed) {
      const currentLock = result.snapshot.val();
      return {
        renewed: false,
        conflict: {
          stage: "renew",
          blockedRole: uid === callerUid ? "caller" : "recipient",
          lockExpiresInMs:
            typeof currentLock?.expiresAt === "number"
              ? Math.max(0, currentLock.expiresAt - now)
              : null,
        },
      };
    }
  }
  return { renewed: true };
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const snapshot = await adminRTDB
    .ref("calls")
    .orderByChild("calleeUid")
    .equalTo(decoded.uid)
    .get();
  const now = Date.now();
  const activeIncomingCalls = [];
  snapshot.forEach((callSnapshot) => {
    const call = callSnapshot.val();
    if (
      call?.calleeUid === decoded.uid &&
      call?.participants?.[decoded.uid] === true &&
      call.status === CALL_STATUS.RINGING &&
      typeof call.expiresAt === "number" &&
      call.expiresAt > now
    ) {
      activeIncomingCalls.push({ callId: callSnapshot.key, call });
    }
  });

  const calls = await Promise.all(
    activeIncomingCalls.map(async ({ callId, call }) => {
      const peerSnapshot = await adminRTDB.ref(`users/${call.callerUid}`).get();
      const peer = getPublicUser(peerSnapshot.val(), call.callerUid);
      return {
        callId,
        callerUid: call.callerUid,
        calleeUid: call.calleeUid,
        participants: call.participants,
        mode: call.mode,
        status: call.status,
        createdAt: call.createdAt,
        expiresAt: call.expiresAt,
        remainingMs: Math.max(0, call.expiresAt - now),
        serverNow: now,
        peerUid: call.callerUid,
        peerName: peer.name,
        peerAvatar: peer.avatar,
      };
    }),
  );
  return ok({ calls });
}

export async function POST(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  let body;
  let callId = null;
  let creationLocks = [];
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON.");
  }

  const peerUid = typeof body?.peerUid === "string" ? body.peerUid : "";
  const mode = body?.mode;
  if (
    !isValidPostId(peerUid) ||
    peerUid === decoded.uid ||
    !["audio", "video"].includes(mode) ||
    !isSessionDescription(body?.offer, "offer")
  ) {
    return fail(
      400,
      "INVALID_CALL",
      "The call recipient, type, or offer is invalid.",
    );
  }

  try {
    const [
      peerSnapshot,
      callerChatSnapshot,
      peerChatSnapshot,
      callerActive,
      peerActive,
    ] = await Promise.all([
      adminRTDB.ref(`users/${peerUid}`).get(),
      adminRTDB.ref(`chats/${decoded.uid}/${peerUid}`).get(),
      adminRTDB.ref(`chats/${peerUid}/${decoded.uid}`).get(),
      hasActiveCall(decoded.uid),
      hasActiveCall(peerUid),
    ]);
    if (!peerSnapshot.exists()) {
      return fail(404, "USER_NOT_FOUND", "That user could not be found.");
    }
    if (await isBlockedBetween(decoded.uid, peerUid)) {
      return fail(403, "BLOCKED", "You cannot call this user.");
    }
    const peerProfile = peerSnapshot.val() || {};
    const callPref = peerProfile?.privacy?.callPermission || "everyone";
    if (callPref === "doctors") {
      const isVerifiedDoc =
        user?.type === "doctor" && user?.verified === true;
      if (!isVerifiedDoc) {
        return fail(
          403,
          "CALL_RESTRICTED",
          "This member only accepts calls from verified doctors.",
        );
      }
    } else if (callPref === "following") {
      const peerFollowsCaller = await adminRTDB
        .ref(`following/${peerUid}/${decoded.uid}`)
        .get();
      if (!peerFollowsCaller.exists()) {
        return fail(
          403,
          "CALL_RESTRICTED",
          "This member only accepts calls from people they follow.",
        );
      }
    }
    if (callerActive || peerActive) {
      return userBusyResponse(callerActive, peerActive);
    }

    const callRef = adminRTDB.ref("calls").push();
    callId = callRef.key;
    if (!callId) {
      throw new Error("Could not allocate a call identifier.");
    }

    const lockAttempt = await acquireCallStartLocks(
      [
        { uid: decoded.uid, role: "caller" },
        { uid: peerUid, role: "recipient" },
      ],
      callId,
    );
    if (!lockAttempt.acquired) {
      const [callerActiveAfterLockConflict, peerActiveAfterLockConflict] =
        await Promise.all([hasActiveCall(decoded.uid), hasActiveCall(peerUid)]);
      if (callerActiveAfterLockConflict || peerActiveAfterLockConflict) {
        return userBusyResponse(
          callerActiveAfterLockConflict,
          peerActiveAfterLockConflict,
        );
      }
      return callStartInProgressResponse(lockAttempt.conflict);
    }
    creationLocks = lockAttempt.uids;

    const [callerActiveAfterLock, peerActiveAfterLock] = await Promise.all([
      hasActiveCall(decoded.uid),
      hasActiveCall(peerUid),
    ]);
    if (callerActiveAfterLock || peerActiveAfterLock) {
      await releaseCallStartLocks(creationLocks, callId);
      creationLocks = [];
      return userBusyResponse(callerActiveAfterLock, peerActiveAfterLock);
    }

    if (!(await reserveCallStart(decoded.uid))) {
      await releaseCallStartLocks(creationLocks, callId);
      creationLocks = [];
      return fail(
        429,
        "CALL_RATE_LIMITED",
        "Wait a few seconds before starting another call.",
      );
    }

    const lockRenewal = await renewCallStartLocks(
      creationLocks,
      callId,
      decoded.uid,
    );
    if (!lockRenewal.renewed) {
      await releaseCallStartLocks(creationLocks, callId);
      creationLocks = [];
      const [callerActiveAfterRenew, peerActiveAfterRenew] = await Promise.all([
        hasActiveCall(decoded.uid),
        hasActiveCall(peerUid),
      ]);
      if (callerActiveAfterRenew || peerActiveAfterRenew) {
        return userBusyResponse(callerActiveAfterRenew, peerActiveAfterRenew);
      }

      const recoveredLockAttempt = await acquireCallStartLocks(
        [
          { uid: decoded.uid, role: "caller" },
          { uid: peerUid, role: "recipient" },
        ],
        callId,
      );
      if (!recoveredLockAttempt.acquired) {
        const [
          callerActiveAfterRecoveryConflict,
          peerActiveAfterRecoveryConflict,
        ] = await Promise.all([
          hasActiveCall(decoded.uid),
          hasActiveCall(peerUid),
        ]);
        if (
          callerActiveAfterRecoveryConflict ||
          peerActiveAfterRecoveryConflict
        ) {
          return userBusyResponse(
            callerActiveAfterRecoveryConflict,
            peerActiveAfterRecoveryConflict,
          );
        }
        return callStartInProgressResponse(recoveredLockAttempt.conflict);
      }
      creationLocks = recoveredLockAttempt.uids;

      const [callerActiveAfterRecovery, peerActiveAfterRecovery] =
        await Promise.all([hasActiveCall(decoded.uid), hasActiveCall(peerUid)]);
      if (callerActiveAfterRecovery || peerActiveAfterRecovery) {
        await releaseCallStartLocks(creationLocks, callId);
        creationLocks = [];
        return userBusyResponse(
          callerActiveAfterRecovery,
          peerActiveAfterRecovery,
        );
      }
      console.warn(
        JSON.stringify({
          event: "call_start_lock_recovered",
          stage: lockRenewal.conflict.stage,
          blockedRole: lockRenewal.conflict.blockedRole,
          lockExpiresInMs: lockRenewal.conflict.lockExpiresInMs,
        }),
      );
    }

    const caller = getPublicUser(user, decoded.uid);
    const peer = getPublicUser(peerSnapshot.val(), peerUid);

    const createdAt = Date.now();
    const expiresAt = createdAt + RING_TIMEOUT_MS;
    const call = {
      callId,
      callerUid: decoded.uid,
      calleeUid: peerUid,
      participants: { [decoded.uid]: true, [peerUid]: true },
      mode,
      status: "ringing",
      offer: body.offer,
      createdAt,
      expiresAt,
    };
    const callerIndex = {
      callId,
      peerUid,
      peerName: peer.name,
      peerAvatar: peer.avatar,
      callerUid: decoded.uid,
      calleeUid: peerUid,
      mode,
      direction: "outgoing",
      status: "ringing",
      createdAt,
      expiresAt,
    };
    const calleeIndex = {
      callId,
      peerUid: decoded.uid,
      peerName: caller.name,
      peerAvatar: caller.avatar,
      callerUid: decoded.uid,
      calleeUid: peerUid,
      mode,
      direction: "incoming",
      status: "ringing",
      createdAt,
      expiresAt,
    };

    await adminRTDB.ref().update({
      [`calls/${callId}`]: call,
      [`userCalls/${decoded.uid}/${callId}`]: callerIndex,
      [`userCalls/${peerUid}/${callId}`]: calleeIndex,
    });
    try {
      await releaseCallStartLocks(creationLocks, callId);
    } catch (lockError) {
      console.error(
        "Could not release committed call creation locks:",
        lockError,
      );
    }
    creationLocks = [];

    let pushDelivery;
    try {
      pushDelivery = await sendCallPush(peerUid, callId);
    } catch (pushError) {
      console.error("Could not send incoming call push:", pushError);
      pushDelivery = { configured: true, delivered: 0 };
    }

    return ok({
      callId,
      peer,
      expiresAt,
      remainingMs: Math.max(0, expiresAt - createdAt),
      serverNow: createdAt,
      pushDelivery,
    });
  } catch (err) {
    if (callId && creationLocks.length) {
      try {
        await releaseCallStartLocks(creationLocks, callId);
      } catch (lockError) {
        console.error("Could not release call creation locks:", lockError);
      }
    }
    console.error("POST /api/chat/calls failed:", err);
    return fail(500, "CALL_START_FAILED", "Could not start the call.");
  }
}
