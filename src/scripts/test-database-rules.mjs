import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

const projectId = "demo-vitality";
const databaseUrl =
  process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
  `https://${projectId}-default-rtdb.firebaseio.com`;

if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  throw new Error(
    "Run this test through Firebase Emulator Suite so FIREBASE_DATABASE_EMULATOR_HOST is set.",
  );
}

const app =
  getApps()[0] ??
  initializeApp({
    projectId,
    databaseURL: databaseUrl,
  });
const adminDatabase = getDatabase(app);
const emulatorHost = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const emulatorUrl = `http://${emulatorHost}`;

function databaseUrlFor(path, uid) {
  const url = new URL(`${emulatorUrl}/${path}.json`);
  url.searchParams.set("ns", projectId);
  if (uid) {
    url.searchParams.set("auth_variable_override", JSON.stringify({ uid }));
  }
  return url;
}

async function get(path, uid) {
  return fetch(databaseUrlFor(path, uid));
}

async function write(path, uid, value) {
  return fetch(databaseUrlFor(path, uid), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
}

await adminDatabase.ref().set({
  users: {
    alice: { uid: "alice", email: "alice@example.test", showFollowers: true },
    bob: { uid: "bob", email: "bob@example.test", showFollowers: false },
  },
  publicProfiles: {
    alice: { uid: "alice", username: "alice", followersCount: 1 },
    bob: { uid: "bob", username: "bob", followersCount: 0 },
  },
  followers: { alice: { bob: 1 }, bob: {} },
  following: { alice: {}, bob: { alice: 1 } },
  family: {
    alice: { bob: { id: "bob", type: "sibling" } },
    bob: { alice: { id: "alice", type: "sibling" } },
  },
  calls: {
    call1: {
      callerUid: "alice",
      calleeUid: "bob",
      participants: { alice: true, bob: true },
      status: "ringing",
    },
  },
  userCalls: {
    alice: { call1: { callId: "call1", direction: "outgoing" } },
    bob: { call1: { callId: "call1", direction: "incoming" } },
  },
  publicFollowers: { alice: { bob: true }, bob: {} },
  feedPosts: { post1: { uid: "alice", postId: "post1", createdAt: 1 } },
});

const checks = [
  [
    "anonymous users read is denied",
    async () => assert.notEqual((await get("users/alice")).status, 200),
  ],
  [
    "owner can read own private user node",
    async () => assert.equal((await get("users/alice", "alice")).status, 200),
  ],
  [
    "other user cannot read private user node",
    async () => assert.notEqual((await get("users/alice", "bob")).status, 200),
  ],
  [
    "owner cannot write private user node",
    async () =>
      assert.notEqual(
        (await write("users/alice", "alice", { uid: "alice" })).status,
        200,
      ),
  ],
  [
    "public profile can be read anonymously",
    async () => assert.equal((await get("publicProfiles/alice")).status, 200),
  ],
  [
    "public profile cannot be modified by a user",
    async () =>
      assert.notEqual(
        (await write("publicProfiles/alice", "alice", { uid: "alice" })).status,
        200,
      ),
  ],
  [
    "doctor applications cannot be read by a user",
    async () =>
      assert.notEqual(
        (await get("doctorApplications/alice", "alice")).status,
        200,
      ),
  ],
  [
    "doctor applications cannot be written by a user",
    async () =>
      assert.notEqual(
        (
          await write("doctorApplications/alice", "alice", {
            status: "approved",
          })
        ).status,
        200,
      ),
  ],
  [
    "doctor application locks cannot be read by a user",
    async () =>
      assert.notEqual(
        (await get("doctorApplicationLocks/alice", "alice")).status,
        200,
      ),
  ],
  [
    "doctor application locks cannot be written by a user",
    async () =>
      assert.notEqual(
        (
          await write("doctorApplicationLocks/alice", "alice", {
            applicationId: "fake",
          })
        ).status,
        200,
      ),
  ],
  [
    "owner can read own followers",
    async () =>
      assert.equal((await get("followers/alice", "alice")).status, 200),
  ],
  [
    "other user cannot read followers",
    async () =>
      assert.notEqual((await get("followers/alice", "bob")).status, 200),
  ],
  [
    "owner can read own following",
    async () =>
      assert.equal((await get("following/alice", "alice")).status, 200),
  ],
  [
    "other user cannot read following",
    async () =>
      assert.notEqual((await get("following/alice", "bob")).status, 200),
  ],
  [
    "owner can read own family",
    async () => assert.equal((await get("family/alice", "alice")).status, 200),
  ],
  [
    "other user cannot read family",
    async () => assert.notEqual((await get("family/alice", "bob")).status, 200),
  ],
  [
    "anonymous users cannot read family",
    async () => assert.notEqual((await get("family/alice")).status, 200),
  ],
  [
    "owner cannot write family directly",
    async () =>
      assert.notEqual(
        (await write("family/alice", "alice", { bob: true })).status,
        200,
      ),
  ],
  [
    "call participant can read call signaling",
    async () => assert.equal((await get("calls/call1", "alice")).status, 200),
  ],
  [
    "nonparticipant cannot read call signaling",
    async () =>
      assert.notEqual((await get("calls/call1", "charlie")).status, 200),
  ],
  [
    "call participant cannot write signaling directly",
    async () =>
      assert.notEqual(
        (await write("calls/call1", "alice", { status: "ended" })).status,
        200,
      ),
  ],
  [
    "user can read own call index",
    async () =>
      assert.equal((await get("userCalls/alice", "alice")).status, 200),
  ],
  [
    "other user cannot read call index",
    async () =>
      assert.notEqual((await get("userCalls/alice", "bob")).status, 200),
  ],
  [
    "user cannot write call index directly",
    async () =>
      assert.notEqual(
        (await write("userCalls/alice/call1", "alice", { status: "ended" }))
          .status,
        200,
      ),
  ],
  [
    "public followers are readable with opt-in",
    async () => assert.equal((await get("publicFollowers/alice")).status, 200),
  ],
  [
    "public followers are hidden without opt-in",
    async () => assert.notEqual((await get("publicFollowers/bob")).status, 200),
  ],
  [
    "feed index cannot be read directly by a user",
    async () => assert.notEqual((await get("feedPosts", "alice")).status, 200),
  ],
  [
    "feed index cannot be written directly by a user",
    async () =>
      assert.notEqual(
        (await write("feedPosts/post2", "alice", { uid: "alice" })).status,
        200,
      ),
  ],
];

try {
  for (const [name, run] of checks) {
    await run();
    console.log(`PASS ${name}`);
  }
} finally {
  await adminDatabase.ref().remove();
  await app.delete();
}
