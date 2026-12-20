import { createHash } from "node:crypto";
import { adminRTDB } from "@/lib/firebase-admin";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

const EMPTY_ENGAGEMENT = {
  likeCount: 0,
  commentCount: 0,
  repostCount: 0,
  likedByMe: false,
  repostedByMe: false,
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function summarizeEngagement(value, viewerUid) {
  if (!isRecord(value)) return EMPTY_ENGAGEMENT;

  const likes = isRecord(value.likes) ? value.likes : {};
  const reposts = isRecord(value.reposts) ? value.reposts : {};
  return {
    likeCount:
      Number.isSafeInteger(value.likeCount) && value.likeCount >= 0
        ? value.likeCount
        : Object.keys(likes).length,
    commentCount:
      Number.isSafeInteger(value.commentCount) && value.commentCount >= 0
        ? value.commentCount
        : 0,
    repostCount:
      Number.isSafeInteger(value.repostCount) && value.repostCount >= 0
        ? value.repostCount
        : Object.keys(reposts).length,
    likedByMe: likes[viewerUid] === true,
    repostedByMe: reposts[viewerUid] === true,
  };
}

export function isValidPostId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function postEngagementKey(uid, postId) {
  return createHash("sha256")
    .update(JSON.stringify([uid, postId]))
    .digest("hex");
}

export function getRepostId(actorUid, ownerUid, postId) {
  return `repost_${createHash("sha256")
    .update(JSON.stringify([actorUid, ownerUid, postId]))
    .digest("hex")}`;
}

export async function removeRepostsOfPost(ownerUid, postId) {
  const repostsSnap = await adminRTDB
    .ref(`postEngagement/${postEngagementKey(ownerUid, postId)}/reposts`)
    .get();
  if (!repostsSnap.exists()) return [];

  const reposterUids = Object.keys(repostsSnap.val() || {}).filter(
    isValidPostId,
  );
  if (!reposterUids.length) return [];

  const updates = {};
  for (const reposterUid of reposterUids) {
    const repostId = getRepostId(reposterUid, ownerUid, postId);
    updates[`posts/${reposterUid}/${repostId}`] = null;
    updates[`archivedPosts/${reposterUid}/${repostId}`] = null;
    updates[`feedPosts/${repostId}`] = null;
  }

  await adminRTDB.ref().update(updates);
  await Promise.all(
    reposterUids.map(async (reposterUid) => {
      try {
        const snap = await adminRTDB.ref(`posts/${reposterUid}`).get();
        await adminRTDB.ref(`users/${reposterUid}`).update({
          postsCount: snap.numChildren(),
        });
      } catch (err) {
        console.error(
          `Could not refresh post count for reposter ${reposterUid}:`,
          err,
        );
      }
    }),
  );
  return reposterUids;
}

export async function getPostEngagement(uid, postId, viewerUid) {
  const snapshot = await adminRTDB
    .ref(`postEngagement/${postEngagementKey(uid, postId)}`)
    .get();
  return summarizeEngagement(snapshot.val(), viewerUid);
}

export async function setPostMembership({
  uid,
  postId,
  viewerUid,
  collection,
  countField,
  active,
}) {
  const engagementRef = adminRTDB.ref(
    `postEngagement/${postEngagementKey(uid, postId)}`,
  );
  const result = await runRtdbTransaction(engagementRef, (current) => {
    const state = isRecord(current) ? current : {};
    const members = isRecord(state[collection]) ? { ...state[collection] } : {};

    if ((members[viewerUid] === true) === active) return;
    if (active) members[viewerUid] = true;
    else delete members[viewerUid];

    return {
      ...state,
      [collection]: members,
      [countField]: Object.keys(members).length,
    };
  });
  const state = result.snapshot?.val?.();
  const members = isRecord(state?.[collection]) ? state[collection] : {};
  return {
    changed: result.committed,
    active: members[viewerUid] === true,
    engagement: summarizeEngagement(state, viewerUid),
  };
}

export async function resolvePostMentions(text) {
  const handles = new Set();
  const mentionPattern =
    /(^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{2,30})(?![A-Za-z0-9_])/g;
  for (const match of text.matchAll(mentionPattern)) {
    handles.add(match[2].toLowerCase());
    if (handles.size === 20) break;
  }

  return (
    await Promise.all(
      [...handles].map(async (handle) => {
        for (const field of ["searchUsername", "username"]) {
          const snapshot = await adminRTDB
            .ref("users")
            .orderByChild(field)
            .equalTo(handle)
            .limitToFirst(10)
            .get();
          let mention = null;
          snapshot.forEach((child) => {
            const user = child.val();
            if (
              !mention &&
              isRecord(user) &&
              String(user.username || "").toLowerCase() === handle
            ) {
              mention = {
                uid: child.key,
                username: user.username,
                name: user.name || user.username,
              };
            }
          });
          if (mention) return mention;
        }
        return null;
      }),
    )
  ).filter(Boolean);
}

export function addPostNotificationUpdate(
  updates,
  recipientUid,
  {
    actorUid,
    actorName,
    type,
    title,
    message,
    postUid,
    postId,
    commentId,
    parentCommentId,
  },
) {
  if (!recipientUid || recipientUid === actorUid) return;
  const notificationKey = adminRTDB
    .ref(`notifications/${recipientUid}`)
    .push().key;
  if (!notificationKey) {
    throw new Error("Could not allocate a notification identifier.");
  }

  updates[`notifications/${recipientUid}/${notificationKey}`] = {
    type,
    title,
    message,
    from: actorUid,
    fromName: actorName,
    postUid,
    postId,
    ...(typeof commentId === "string" ? { commentId } : {}),
    ...(typeof parentCommentId === "string" ? { parentCommentId } : {}),
    createdAt: Date.now(),
    read: false,
  };
}

export function publicPostAuthor(uid, user) {
  return {
    uid,
    name: user?.name || user?.username || "Vitality Member",
    username: user?.username || "",
    photo:
      user?.urlAvatar ||
      user?.photoURL ||
      user?.avatarURL ||
      user?.urlProfile ||
      "",
    verified: user?.type === "doctor" && user?.verified === true,
  };
}

export async function syncPostAuthorSnapshots(uid, user) {
  const [postsSnapshot, archivedSnapshot] = await Promise.all([
    adminRTDB.ref(`posts/${uid}`).get(),
    adminRTDB.ref(`archivedPosts/${uid}`).get(),
  ]);
  const author = publicPostAuthor(uid, user);
  const updates = {};

  for (const [collection, snapshot] of [
    ["posts", postsSnapshot],
    ["archivedPosts", archivedSnapshot],
  ]) {
    if (!snapshot.exists()) continue;

    snapshot.forEach((postSnapshot) => {
      const postId = postSnapshot.key;
      const post = postSnapshot.val();
      if (!isValidPostId(postId) || !isRecord(post)) return;

      const previousAuthor = isRecord(post.author) ? post.author : {};
      const updatedAuthor = { ...previousAuthor, ...author };
      updates[`${collection}/${uid}/${postId}/author`] = updatedAuthor;

      if (collection === "posts" && isValidPostId(post.feedPostId)) {
        updates[`feedPosts/${post.feedPostId}/author`] = updatedAuthor;
      }
    });
  }

  if (Object.keys(updates).length) {
    await adminRTDB.ref().update(updates);
  }
}
