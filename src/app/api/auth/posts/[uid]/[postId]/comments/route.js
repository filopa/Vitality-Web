import { ServerValue } from "firebase-admin/database";
import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  getCommentEngagement,
  getCommentEngagements,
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
  publicPostAuthor,
  resolvePostMentions,
} from "@/lib/server/post-interactions";

const EMPTY_COMMENT_ENGAGEMENT = { likeCount: 0, likedByMe: false };

function isValidText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function addMentionNotifications(
  updates,
  mentions,
  actor,
  uid,
  postId,
  commentId,
  parentCommentId,
) {
  for (const mention of mentions) {
    addPostNotificationUpdate(updates, mention.uid, {
      actorUid: actor.uid,
      actorName: actor.name,
      type: "post-mention",
      title: "You were mentioned",
      message: `${actor.name} mentioned you in a comment.`,
      postUid: uid,
      postId,
      commentId,
      ...(parentCommentId ? { parentCommentId } : {}),
    });
  }
}

export async function GET(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { uid, postId } = await params;
  if (!isValidPostId(uid) || !isValidPostId(postId)) {
    return fail(400, "INVALID_POST", "A valid post is required.");
  }

  const searchParams = new URL(request.url).searchParams;
  const parentId = searchParams.get("parentId");
  const sort = searchParams.get("sort") || "relevant";
  if (parentId && !isValidCommentId(parentId)) {
    return fail(400, "INVALID_COMMENT", "A valid parent comment is required.");
  }
  if (sort !== "relevant" && sort !== "newest") {
    return fail(400, "INVALID_SORT", "Choose a valid comment sort order.");
  }

  try {
    const postSnapshot = await adminRTDB.ref(`posts/${uid}/${postId}`).get();
    if (!postSnapshot.exists()) {
      return fail(404, "POST_NOT_FOUND", "This post no longer exists.");
    }

    if (parentId) {
      const parentSnapshot = await adminRTDB
        .ref(`postComments/${uid}/${postId}/${parentId}`)
        .get();
      if (!parentSnapshot.exists()) {
        return fail(404, "COMMENT_NOT_FOUND", "This comment no longer exists.");
      }
    }

    const commentsRef = parentId
      ? adminRTDB.ref(`postCommentReplies/${uid}/${postId}/${parentId}`)
      : adminRTDB.ref(`postComments/${uid}/${postId}`);
    const commentsSnapshot = await commentsRef
      .orderByChild("createdAt")
      .limitToLast(100)
      .get();
    const rows = [];
    commentsSnapshot.forEach((child) => {
      const value = child.val();
      if (value && typeof value.text === "string") {
        rows.push({ id: child.key, value });
      }
    });

    const engagementById = await getCommentEngagements(
      uid,
      postId,
      rows.map(({ id }) => ({ id })),
      decoded.uid,
      parentId,
    );
    const comments = rows.map(({ id, value }) => ({
      ...toPublicComment(id, value),
      engagement: engagementById[id] || EMPTY_COMMENT_ENGAGEMENT,
    }));

    if (parentId) {
      comments.sort((a, b) => a.createdAt - b.createdAt);
    } else if (sort === "newest") {
      comments.sort((a, b) => b.createdAt - a.createdAt);
    } else {
      comments.sort(
        (a, b) =>
          b.engagement.likeCount +
            b.replyCount * 2 -
            (a.engagement.likeCount + a.replyCount * 2) ||
          b.createdAt - a.createdAt,
      );
    }

    return ok({
      comments,
      engagement: await getPostEngagement(uid, postId, decoded.uid),
    });
  } catch (commentsError) {
    console.error("GET post comments failed:", commentsError);
    return fail(500, "COMMENTS_UNAVAILABLE", "Could not load post comments.");
  }
}

export async function POST(request, { params }) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const { uid, postId } = await params;
  if (!isValidPostId(uid) || !isValidPostId(postId)) {
    return fail(400, "INVALID_POST", "A valid post is required.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const parentId = body?.parentId ?? null;
  if (!isValidText(text)) {
    return fail(400, "EMPTY_COMMENT", "Write a comment first.");
  }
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

  const commentId = isValidCommentId(body?.commentId)
    ? body.commentId
    : adminRTDB.ref().push().key;
  if (!commentId) {
    return fail(500, "COMMENT_ID_FAILED", "Could not create a comment.");
  }

  try {
    const postSnapshot = await adminRTDB.ref(`posts/${uid}/${postId}`).get();
    if (!postSnapshot.exists()) {
      return fail(404, "POST_NOT_FOUND", "This post no longer exists.");
    }

    let parentSnapshot = null;
    if (parentId) {
      parentSnapshot = await adminRTDB
        .ref(`postComments/${uid}/${postId}/${parentId}`)
        .get();
      if (!parentSnapshot.exists()) {
        return fail(404, "COMMENT_NOT_FOUND", "This comment no longer exists.");
      }
    }

    const commentRef = getCommentRef(uid, postId, commentId, parentId);
    const existingSnapshot = await commentRef.get();
    if (existingSnapshot.exists()) {
      const existing = existingSnapshot.val();
      if (existing.uid !== decoded.uid || existing.text !== text) {
        return fail(
          409,
          "COMMENT_ID_CONFLICT",
          "This comment could not be saved.",
        );
      }
      return ok({
        comment: toPublicComment(commentId, existing),
        parentReplyCount: parentSnapshot
          ? Number(parentSnapshot.val()?.replyCount) || 0
          : null,
        commentEngagement: await getCommentEngagement(
          uid,
          postId,
          commentId,
          decoded.uid,
          parentId,
        ),
        engagement: await getPostEngagement(uid, postId, decoded.uid),
      });
    }

    const mentions = await resolvePostMentions(text);
    const mentionedUids = new Set(mentions.map((mention) => mention.uid));
    const author = publicPostAuthor(decoded.uid, user);
    const comment = {
      uid: decoded.uid,
      text,
      author,
      mentions,
      createdAt: Date.now(),
      ...(!parentId ? { replyCount: 0 } : {}),
    };
    const updates = {
      [getCommentPath(uid, postId, commentId, parentId)]: comment,
      [`postEngagement/${postEngagementKey(uid, postId)}/commentCount`]:
        ServerValue.increment(1),
    };

    if (parentId) {
      updates[`postComments/${uid}/${postId}/${parentId}/replyCount`] =
        ServerValue.increment(1);
      const parent = parentSnapshot.val();
      if (parent.uid !== decoded.uid && !mentionedUids.has(parent.uid)) {
        addPostNotificationUpdate(updates, parent.uid, {
          actorUid: decoded.uid,
          actorName: author.name,
          type: "post-comment-reply",
          title: "New reply to your comment",
          message: `${author.name} replied to your comment.`,
          postUid: uid,
          postId,
          commentId,
          parentCommentId: parentId,
        });
      }
    } else if (uid !== decoded.uid && !mentionedUids.has(uid)) {
      addPostNotificationUpdate(updates, uid, {
        actorUid: decoded.uid,
        actorName: author.name,
        type: "post-comment",
        title: "New comment on your post",
        message: `${author.name} commented on your post.`,
        postUid: uid,
        postId,
        commentId,
      });
    }

    addMentionNotifications(
      updates,
      mentions,
      { uid: decoded.uid, name: author.name },
      uid,
      postId,
      commentId,
      parentId,
    );

    await adminRTDB.ref().update(updates);
    const updatedParentSnapshot = parentId
      ? await adminRTDB.ref(`postComments/${uid}/${postId}/${parentId}`).get()
      : null;
    return ok(
      {
        comment: toPublicComment(commentId, comment),
        parentReplyCount: updatedParentSnapshot
          ? Number(updatedParentSnapshot.val()?.replyCount) || 0
          : null,
        commentEngagement: EMPTY_COMMENT_ENGAGEMENT,
        engagement: await getPostEngagement(uid, postId, decoded.uid),
      },
      201,
    );
  } catch (commentError) {
    console.error("POST post comment failed:", commentError);
    return fail(500, "COMMENT_FAILED", "Could not add your comment.");
  }
}
