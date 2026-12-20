import { adminRTDB } from "@/lib/firebase-admin";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isValidCommentId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function getCommentPath(uid, postId, commentId, parentId) {
  return parentId
    ? `postCommentReplies/${uid}/${postId}/${parentId}/${commentId}`
    : `postComments/${uid}/${postId}/${commentId}`;
}

export function getCommentRef(uid, postId, commentId, parentId) {
  return adminRTDB.ref(getCommentPath(uid, postId, commentId, parentId));
}

export function getCommentEngagementPath(uid, postId, commentId, parentId) {
  const collection = parentId ? `replies/${parentId}` : "comments";
  return `postCommentEngagement/${uid}/${postId}/${collection}/${commentId}`;
}

export function toPublicComment(id, comment) {
  const createdAt =
    typeof comment.createdAt === "number"
      ? comment.createdAt
      : Date.parse(comment.createdAt || "");
  const editedAt =
    typeof comment.editedAt === "number"
      ? comment.editedAt
      : Date.parse(comment.editedAt || "");

  return {
    id,
    uid: comment.uid,
    text: comment.text,
    author: comment.author,
    mentions: Array.isArray(comment.mentions) ? comment.mentions : [],
    createdAt: Number.isFinite(createdAt) ? createdAt : 0,
    editedAt: Number.isFinite(editedAt) ? editedAt : null,
    replyCount:
      Number.isSafeInteger(comment.replyCount) && comment.replyCount >= 0
        ? comment.replyCount
        : 0,
  };
}

function summarizeCommentEngagement(value, viewerUid) {
  const likes = isRecord(value?.likes) ? value.likes : {};
  return {
    likeCount:
      Number.isSafeInteger(value?.likeCount) && value.likeCount >= 0
        ? value.likeCount
        : Object.keys(likes).length,
    likedByMe: likes[viewerUid] === true,
  };
}

export async function getCommentEngagement(
  uid,
  postId,
  commentId,
  viewerUid,
  parentId = null,
) {
  const snapshot = await adminRTDB
    .ref(getCommentEngagementPath(uid, postId, commentId, parentId))
    .get();
  return summarizeCommentEngagement(snapshot.val(), viewerUid);
}

export async function getCommentEngagements(
  uid,
  postId,
  comments,
  viewerUid,
  parentId = null,
) {
  if (!comments.length) return {};
  const collection = parentId ? `replies/${parentId}` : "comments";
  const snapshot = await adminRTDB
    .ref(`postCommentEngagement/${uid}/${postId}/${collection}`)
    .get();
  const allEngagements = isRecord(snapshot.val()) ? snapshot.val() : {};

  return Object.fromEntries(
    comments.map((comment) => [
      comment.id,
      summarizeCommentEngagement(allEngagements[comment.id], viewerUid),
    ]),
  );
}

export async function setCommentLike({
  uid,
  postId,
  commentId,
  parentId = null,
  viewerUid,
  active,
}) {
  const engagementRef = adminRTDB.ref(
    getCommentEngagementPath(uid, postId, commentId, parentId),
  );
  const result = await runRtdbTransaction(engagementRef, (current) => {
    const state = isRecord(current) ? current : {};
    const likes = isRecord(state.likes) ? { ...state.likes } : {};

    if ((likes[viewerUid] === true) === active) return;
    if (active) likes[viewerUid] = true;
    else delete likes[viewerUid];

    return {
      ...state,
      likes,
      likeCount: Object.keys(likes).length,
    };
  });

  return {
    changed: result.committed,
    engagement: summarizeCommentEngagement(result.snapshot?.val?.(), viewerUid),
  };
}
