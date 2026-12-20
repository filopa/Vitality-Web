import assert from "node:assert/strict";
import test from "node:test";
import {
  CALL_STATUS,
  getCallAcceptDecision,
  getCallEndStatus,
  getIncomingCallEntries,
  isCallActiveForUser,
} from "./call-state.js";

test("incoming calls use the RTDB key as the authoritative call ID", () => {
  const [incoming] = getIncomingCallEntries({
    "-P-call-key": {
      callId: "stale-embedded-id",
      direction: "incoming",
      status: CALL_STATUS.RINGING,
    },
  });

  assert.equal(incoming.callId, "-P-call-key");
});

test("incoming call selection excludes outgoing and non-ringing indexes", () => {
  const incoming = getIncomingCallEntries({
    incoming: { direction: "incoming", status: CALL_STATUS.RINGING },
    accepted: { direction: "incoming", status: CALL_STATUS.ACCEPTED },
    outgoing: { direction: "outgoing", status: CALL_STATUS.RINGING },
  });

  assert.deepEqual(
    incoming.map(({ callId }) => callId),
    ["incoming"],
  );
});

test("active call validation requires participant, active status, and lease", () => {
  const call = {
    participants: { alice: true },
    status: CALL_STATUS.ACCEPTED,
    expiresAt: 200,
  };

  assert.equal(isCallActiveForUser(call, "alice", 100), true);
  assert.equal(isCallActiveForUser(call, "bob", 100), false);
  assert.equal(isCallActiveForUser(call, "alice", 200), false);
});

test("accept decisions distinguish stale, unauthorized, repeated, and conflicting requests", () => {
  const ringing = {
    callerUid: "alice",
    calleeUid: "bob",
    participants: { alice: true, bob: true },
    status: CALL_STATUS.RINGING,
    expiresAt: 200,
  };
  const answer = { type: "answer", sdp: "answer-sdp" };

  assert.equal(getCallAcceptDecision(null, "bob", answer, 100), "missing");
  assert.equal(
    getCallAcceptDecision(ringing, "mallory", answer, 100),
    "not_participant",
  );
  assert.equal(
    getCallAcceptDecision(ringing, "alice", answer, 100),
    "not_callee",
  );
  assert.equal(getCallAcceptDecision(ringing, "bob", answer, 100), "ready");
  assert.equal(
    getCallAcceptDecision(
      { ...ringing, status: CALL_STATUS.ACCEPTED, answer },
      "bob",
      answer,
      100,
    ),
    "already_accepted_same_answer",
  );
  assert.equal(
    getCallAcceptDecision(
      { ...ringing, status: CALL_STATUS.ACCEPTED },
      "bob",
      answer,
      100,
    ),
    "already_accepted",
  );
  assert.equal(
    getCallAcceptDecision(
      { ...ringing, status: CALL_STATUS.ENDED },
      "bob",
      answer,
      100,
    ),
    "ended",
  );
  assert.equal(
    getCallAcceptDecision(
      { ...ringing, status: CALL_STATUS.CONNECTED },
      "bob",
      answer,
      100,
    ),
    "state_conflict",
  );
  assert.equal(
    getCallAcceptDecision({ ...ringing, expiresAt: 100 }, "bob", answer, 100),
    "expired",
  );
});

test("end transitions distinguish decline, cancel, miss, and hangup", () => {
  const ringing = {
    callerUid: "alice",
    calleeUid: "bob",
    status: CALL_STATUS.RINGING,
  };
  const accepted = { ...ringing, status: CALL_STATUS.ACCEPTED };

  assert.equal(getCallEndStatus(ringing, "bob", "declined"), "declined");
  assert.equal(getCallEndStatus(ringing, "alice", "cancelled"), "cancelled");
  assert.equal(getCallEndStatus(ringing, "bob", "missed"), "missed");
  assert.equal(getCallEndStatus(accepted, "alice", "ended"), "ended");
  assert.equal(getCallEndStatus(accepted, "bob", "declined"), null);
  assert.equal(
    getCallEndStatus(
      { ...ringing, status: CALL_STATUS.ENDED },
      "alice",
      "ended",
    ),
    null,
  );
});
