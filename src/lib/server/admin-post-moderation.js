import { adminRTDB } from "@/lib/firebase-admin";
import {
  isValidPostId,
  removeRepostsOfPost,
} from "@/lib/server/post-interactions";
import { syncPublicProfile } from "@/lib/server/public-profiles";

function makeFeedPost(post, uid, postId) {
  const parsedCreatedAt =
    typeof post.createdAt === "number"
      ? post.createdAt
      : Date.parse(String(post.createdAt ?? ""));
  return {
    uid,
    postId,
    text: typeof post.text === "string" ? post.text : "",
    media: post.media || null,
    mentions: Array.isArray(post.mentions) ? post.mentions : [],
    createdAt: Number.isFinite(parsedCreatedAt) ? parsedCreatedAt : Date.now(),
    author: post.author || null,
    ...(post.repostOf ? { repostOf: post.repostOf } : {}),
    ...(post.sharedPost ? { sharedPost: post.sharedPost } : {}),
  };
}

async function updatePostCount(uid) {
  const snapshot = await adminRTDB.ref(`posts/${uid}`).get();
  await adminRTDB.ref(`users/${uid}`).update({
    postsCount: snapshot.numChildren(),
  });
}

export async function hidePost(uid, postId, adminUid, reason = "") {
  const hiddenRef = adminRTDB.ref(`moderatedPosts/${uid}/${postId}`);
  const [hiddenSnapshot, postSnapshot] = await Promise.all([
    hiddenRef.get(),
    adminRTDB.ref(`posts/${uid}/${postId}`).get(),
  ]);
  if (hiddenSnapshot.exists()) {
    return { post: hiddenSnapshot.val().post, alreadyHidden: true };
  }
  if (!postSnapshot.exists()) return null;

  const post = postSnapshot.val();
  const record = {
    post,
    status: "hidden",
    hiddenAt: Date.now(),
    hiddenBy: adminUid,
    reason: reason.slice(0, 500),
  };
  const updates = {
    [`moderatedPosts/${uid}/${postId}`]: record,
    [`posts/${uid}/${postId}`]: null,
  };
  if (isValidPostId(post.feedPostId)) {
    updates[`feedPosts/${post.feedPostId}`] = null;
  }
  await adminRTDB.ref().update(updates);
  const reposterUids = await removeRepostsOfPost(uid, postId);
  await updatePostCount(uid);
  await Promise.all([
    syncPublicProfile(uid),
    ...reposterUids.map((reposterUid) => syncPublicProfile(reposterUid)),
  ]);
  return { post, alreadyHidden: false };
}

export async function restorePost(uid, postId) {
  const [hiddenSnapshot, activeSnapshot] = await Promise.all([
    adminRTDB.ref(`moderatedPosts/${uid}/${postId}`).get(),
    adminRTDB.ref(`posts/${uid}/${postId}`).get(),
  ]);
  if (activeSnapshot.exists()) {
    return { post: activeSnapshot.val(), alreadyActive: true };
  }
  if (!hiddenSnapshot.exists()) return null;

  const record = hiddenSnapshot.val();
  const post = { ...record.post };
  if (!isValidPostId(post.feedPostId)) {
    post.feedPostId = adminRTDB.ref("feedPosts").push().key;
  }
  if (!post.feedPostId) {
    throw new Error("Could not allocate a feed post identifier.");
  }

  await adminRTDB.ref().update({
    [`posts/${uid}/${postId}`]: post,
    [`moderatedPosts/${uid}/${postId}`]: null,
    [`feedPosts/${post.feedPostId}`]: makeFeedPost(post, uid, postId),
  });
  await updatePostCount(uid);
  await syncPublicProfile(uid);
  return { post, alreadyActive: false };
}
