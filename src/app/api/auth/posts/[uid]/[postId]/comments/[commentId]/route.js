import { ServerValue } from "firebase-admin/database";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  getCommentEngagementPath,
  getCommentPath,
  getCommentRef,
  isValidCommentId,
  toPublicComment,
} from "@/lib/server/post-comments";
import {
  addPostNotificationUpdate,
  getPostEngagement,
  isValidPostId,
  postEngagementKey,
  resolvePostMentions,
} from "@/lib/server/post-interactions";

export async function PATCH(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { uid, postId, commentId } = await params;
  if (
    !isValidPostId(uid) ||
    !isValidPostId(postId) ||
    !isValidCommentId(commentId)
  ) {
    return fail(400, "INVALID_COMMENT", "A valid comment is required.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const parentId = body?.parentId ?? null;
  if (!text) return fail(400, "EMPTY_COMMENT", "Write a comment first.");
  if (text.length > 500) {
    return fail(
      400,
      "COMMENT_TOO_LONG",
      "Comments can contain at most 500 characters.",
    );
  }
  if (parentId !== null && !isValidCommentId(parentId)) {
    return fail(400, "INVALID_COMMENT", "A valid parent comment is required.");
  }

  try {
    const commentRef = getCommentRef(uid, postId, commentId, parentId);
    const commentSnapshot = await commentRef.get();
    if (!commentSnapshot.exists()) {
      return fail(404, "COMMENT_NOT_FOUND", "This comment no longer exists.");
    }
    const comment = commentSnapshot.val();
    if (comment.uid !== decoded.uid) {
      return fail(
        403,
        "COMMENT_FORBIDDEN",
        "You can only edit your own comments.",
      );
    }

    const mentions = await resolvePostMentions(text);
    const oldMentionUids = new Set(
      Array.isArray(comment.mentions)
        ? comment.mentions.map((mention) => mention.uid)
        : [],
    );
    const commentPath = getCommentPath(uid, postId, commentId, parentId);
    const editedAt = Date.now();
    const updates = {
      [`${commentPath}/text`]: text,
      [`${commentPath}/mentions`]: mentions,
      [`${commentPath}/editedAt`]: editedAt,
    };

    for (const mention of mentions) {
      if (oldMentionUids.has(mention.uid)) continue;
      addPostNotificationUpdate(updates, mention.uid, {
        actorUid: decoded.uid,
        actorName: comment.author?.name || "Vitality Member",
        type: "post-mention",
        title: "You were mentioned",
        message: `${comment.author?.name || "Someone"} mentioned you in a comment.`,
        postUid: uid,
        postId,
        commentId,
        ...(parentId ? { parentCommentId: parentId } : {}),
      });
    }

    await adminRTDB.ref().update(updates);
    return ok({
      comment: toPublicComment(commentId, {
        ...comment,
        text,
        mentions,
        editedAt,
      }),
    });
  } catch (editError) {
    console.error("PATCH post comment failed:", editError);
    return fail(500, "COMMENT_EDIT_FAILED", "Could not edit this comment.");
  }
}

export async function DELETE(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { uid, postId, commentId } = await params;
  if (
    !isValidPostId(uid) ||
    !isValidPostId(postId) ||
    !isValidCommentId(commentId)
  ) {
    return fail(400, "INVALID_COMMENT", "A valid comment is required.");
  }

  let body = {};
  try {
    const text = await request.text();
    if (text) body = JSON.parse(text);
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }
  const parentId = body?.parentId ?? null;
  if (parentId !== null && !isValidCommentId(parentId)) {
    return fail(400, "INVALID_COMMENT", "A valid parent comment is required.");
  }

  try {
    const commentRef = getCommentRef(uid, postId, commentId, parentId);
    const commentSnapshot = await commentRef.get();
    if (!commentSnapshot.exists()) {
      return fail(404, "COMMENT_NOT_FOUND", "This comment no longer exists.");
    }
    if (commentSnapshot.val().uid !== decoded.uid) {
      return fail(
        403,
        "COMMENT_FORBIDDEN",
        "You can only delete your own comments.",
      );
    }

    const updates = {
      [getCommentPath(uid, postId, commentId, parentId)]: null,
      [getCommentEngagementPath(uid, postId, commentId, parentId)]: null,
    };
    let removedCommentCount = 1;
    let parentReplyCount = null;

    if (parentId) {
      updates[`postComments/${uid}/${postId}/${parentId}/replyCount`] =
        ServerValue.increment(-1);
      const parentSnapshot = await adminRTDB
        .ref(`postComments/${uid}/${postId}/${parentId}`)
        .get();
      parentReplyCount = Math.max(
        0,
        (Number(parentSnapshot.val()?.replyCount) || 0) - 1,
      );
    } else {
      const repliesRef = adminRTDB.ref(
        `postCommentReplies/${uid}/${postId}/${commentId}`,
      );
      const repliesSnapshot = await repliesRef.get();
      if (repliesSnapshot.exists()) {
        const replies = repliesSnapshot.val();
        removedCommentCount += repliesSnapshot.numChildren();
        updates[`postCommentReplies/${uid}/${postId}/${commentId}`] = null;
        for (const replyId of Object.keys(replies)) {
          updates[getCommentEngagementPath(uid, postId, replyId, commentId)] =
            null;
        }
      }
    }

    updates[`postEngagement/${postEngagementKey(uid, postId)}/commentCount`] =
      ServerValue.increment(-removedCommentCount);
    await adminRTDB.ref().update(updates);
    return ok({
      commentId,
      parentId,
      removedCommentCount,
      parentReplyCount,
      engagement: await getPostEngagement(uid, postId, decoded.uid),
    });
  } catch (deleteError) {
    console.error("DELETE post comment failed:", deleteError);
    return fail(500, "COMMENT_DELETE_FAILED", "Could not delete this comment.");
  }
}
