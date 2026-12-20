import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  getPostEngagement,
  isValidPostId,
  publicPostAuthor,
} from "@/lib/server/post-interactions";
import {
  getPublicPostAuthor,
  getPublicPostMediaFromPost,
  getPublicPostMentions,
  toPostTimestamp,
} from "@/lib/server/public-posts";

export async function GET(request, { params }) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { uid, postId } = await params;
  if (!isValidPostId(uid) || !isValidPostId(postId)) {
    return fail(400, "INVALID_POST", "A valid post is required.");
  }

  try {
    const [postSnapshot, authorSnapshot, followingSnapshot] = await Promise.all(
      [
        adminRTDB.ref(`posts/${uid}/${postId}`).get(),
        adminRTDB.ref(`users/${uid}`).get(),
        adminRTDB.ref(`following/${decoded.uid}/${uid}`).get(),
      ],
    );
    if (!postSnapshot.exists()) {
      return fail(404, "POST_NOT_FOUND", "This post no longer exists.");
    }

    const post = postSnapshot.val();
    const repostOf =
      post.repostOf &&
      typeof post.repostOf.uid === "string" &&
      isValidPostId(post.repostOf.postId)
        ? { uid: post.repostOf.uid, postId: post.repostOf.postId }
        : null;
    const sharedPost =
      repostOf && post.sharedPost && typeof post.sharedPost === "object"
        ? {
            uid: repostOf.uid,
            id: repostOf.postId,
            author: getPublicPostAuthor(post.sharedPost.author, repostOf.uid),
            text:
              typeof post.sharedPost.text === "string"
                ? post.sharedPost.text
                : "",
            mentions: getPublicPostMentions(post.sharedPost.mentions),
            media: getPublicPostMediaFromPost(post.sharedPost, repostOf.uid),
          }
        : null;
    const interactionUid = sharedPost ? sharedPost.uid : uid;
    const interactionPostId = sharedPost ? sharedPost.id : postId;

    return ok({
      post: {
        id: postId,
        uid,
        author: {
          ...getPublicPostAuthor(post.author, uid),
          ...publicPostAuthor(uid, authorSnapshot.val()),
          isFollowing: followingSnapshot.exists(),
        },
        text: typeof post.text === "string" ? post.text : "",
        media: getPublicPostMediaFromPost(post, uid),
        mentions: getPublicPostMentions(post.mentions),
        repostOf: sharedPost ? repostOf : null,
        sharedPost,
        interactionUid,
        interactionPostId,
        createdAt: toPostTimestamp(post.createdAt),
        engagement: await getPostEngagement(
          interactionUid,
          interactionPostId,
          decoded.uid,
        ),
      },
    });
  } catch (postError) {
    console.error("GET /api/auth/posts/[uid]/[postId] failed:", postError);
    return fail(500, "POST_UNAVAILABLE", "Could not load this post.");
  }
}
