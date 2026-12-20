import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

function normalizePrivateKey(value) {
  return String(value ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n");
}

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.NEXT_PRIVATE_FIREBASE_CLIENT_EMAIL;
const privateKey = normalizePrivateKey(
  process.env.NEXT_PRIVATE_FIREBASE_PRIVATE_KEY,
);
const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL;

if (!projectId || !clientEmail || !privateKey || !databaseURL) {
  throw new Error(
    "Set NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PRIVATE_FIREBASE_CLIENT_EMAIL, NEXT_PRIVATE_FIREBASE_PRIVATE_KEY, and NEXT_PUBLIC_FIREBASE_DATABASE_URL before running the backfill.",
  );
}

const app =
  getApps()[0] ??
  initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    databaseURL,
  });
const database = getDatabase(app);
const applyChanges = process.argv.includes("--apply");
const BATCH_SIZE = 200;

function toTimestamp(value) {
  const timestamp =
    typeof value === "number" ? value : Date.parse(String(value ?? ""));
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function authorSummary(uid, user = {}) {
  return {
    uid,
    name: user.name || user.username || "Vitality Member",
    username: user.username || "",
    photo:
      user.urlProfile ||
      user.photoURL ||
      user.avatarURL ||
      user.urlAvatar ||
      "",
    verified: user.type === "doctor" && user.verified === true,
  };
}

const [usersSnapshot, postsSnapshot] = await Promise.all([
  database.ref("users").get(),
  database.ref("posts").get(),
]);
const users = usersSnapshot.val() ?? {};
const postsByUser = postsSnapshot.val() ?? {};
let postCount = 0;
let pendingWrites = 0;
let completedWrites = 0;
const updates = {};

async function flushUpdates() {
  if (!pendingWrites || !applyChanges) return;
  await database.ref().update(updates);
  completedWrites += pendingWrites;
  for (const path of Object.keys(updates)) delete updates[path];
  pendingWrites = 0;
}

for (const [uid, userPosts] of Object.entries(postsByUser)) {
  for (const [postId, post] of Object.entries(userPosts ?? {})) {
    if (!post || typeof post !== "object") continue;
    const feedPostId =
      typeof post.feedPostId === "string" && post.feedPostId
        ? post.feedPostId
        : database.ref("feedPosts").push().key;
    if (!feedPostId)
      throw new Error(`Could not allocate an index for ${uid}/${postId}.`);

    updates[`posts/${uid}/${postId}/feedPostId`] = feedPostId;
    updates[`feedPosts/${feedPostId}`] = {
      uid,
      postId,
      text: typeof post.text === "string" ? post.text : "",
      media: post.media ?? null,
      createdAt: toTimestamp(post.createdAt),
      author: authorSummary(uid, users[uid]),
    };
    postCount += 1;
    pendingWrites += 2;

    if (pendingWrites >= BATCH_SIZE) await flushUpdates();
  }
}

if (applyChanges) await flushUpdates();
await app.delete();

console.log(
  `${applyChanges ? "APPLIED" : "DRY RUN"}: ${postCount} post(s) ${applyChanges ? `indexed in ${completedWrites} database writes` : "will be indexed"}.`,
);
if (!applyChanges) {
  console.log("No data written. Re-run with --apply to commit the backfill.");
}
