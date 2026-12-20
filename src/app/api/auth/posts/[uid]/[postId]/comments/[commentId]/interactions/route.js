import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  getCommentRef,
  isValidCommentId,
  setCommentLike,
} from "@/lib/server/post-comments";
import {
  addPostNotificationUpdate,
  isValidPostId,
} from "@/lib/server/post-interactions";

export async function POST(request, { params }) {
  const { decoded, user, error } = await authenticate(request);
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
  if (body?.action !== "like" || typeof body.value !== "boolean") {
    return fail(400, "INVALID_ACTION", "Choose a like state.");
  }

  const parentId = body.parentId ?? null;
  if (parentId !== null && !isValidCommentId(parentId)) {
    return fail(400, "INVALID_COMMENT", "A valid parent comment is required.");
  }

  try {
    const commentSnapshot = await getCommentRef(
      uid,
      postId,
      commentId,
      parentId,
    ).get();
    if (!commentSnapshot.exists()) {
      return fail(404, "COMMENT_NOT_FOUND", "This comment no longer exists.");
    }

    const result = await setCommentLike({
      uid,
      postId,
      commentId,
      parentId,
      viewerUid: decoded.uid,
      active: body.value,
    });
    let notificationWarning = "";

    if (
      result.changed &&
      result.engagement.likedByMe &&
      commentSnapshot.val().uid !== decoded.uid
    ) {
      const comment = commentSnapshot.val();
      const updates = {};
      addPostNotificationUpdate(updates, comment.uid, {
        actorUid: decoded.uid,
        actorName: user.name || user.username || "Vitality Member",
        type: "post-comment-like",
        title: "Your comment was liked",
        message: `${user.name || user.username || "Someone"} liked your comment.`,
        postUid: uid,
        postId,
        commentId,
        ...(parentId ? { parentCommentId: parentId } : {}),
      });
      try {
        await adminRTDB.ref().update(updates);
      } catch (notificationError) {
        console.error(
          "Comment like was saved, but its notification could not be created:",
          notificationError,
        );
        notificationWarning =
          "Like saved, but the notification could not be sent.";
      }
    }

    return ok({
      action: "like",
      value: result.engagement.likedByMe,
      engagement: result.engagement,
      notificationWarning,
    });
  } catch (interactionError) {
    console.error("POST comment interaction failed:", interactionError);
    return fail(
      500,
      "COMMENT_INTERACTION_FAILED",
      "Could not update this comment interaction.",
    );
  }
}
