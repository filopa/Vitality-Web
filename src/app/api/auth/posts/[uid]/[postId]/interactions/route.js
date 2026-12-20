import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  addPostNotificationUpdate,
  getRepostId,
  isValidPostId,
  publicPostAuthor,
  setPostMembership,
} from "@/lib/server/post-interactions";
import { syncPublicProfile } from "@/lib/server/public-profiles";

async function updateRepostPost({
  actorUid,
  actorUser,
  ownerUid,
  postId,
  sourcePost,
  active,
  notify,
}) {
  const repostId = getRepostId(actorUid, ownerUid, postId);
  const feedPostId = repostId;
  const repostRef = adminRTDB.ref(`posts/${actorUid}/${repostId}`);

  if (!active) {
    const snapshot = await repostRef.get();
    const existing = snapshot.val();
    const updates = {
      [`posts/${actorUid}/${repostId}`]: null,
      [`archivedPosts/${actorUid}/${repostId}`]: null,
      [`feedPosts/${feedPostId}`]: null,
    };
    if (typeof existing?.feedPostId === "string") {
      updates[`feedPosts/${existing.feedPostId}`] = null;
    }
    await adminRTDB.ref().update(updates);
  } else {
    const [existingSnapshot, sourceUserSnapshot] = await Promise.all([
      repostRef.get(),
      adminRTDB.ref(`users/${ownerUid}`).get(),
    ]);
    const existing = existingSnapshot.val();
    const sourceUser = sourceUserSnapshot.val();
    const createdAt =
      typeof existing?.createdAt === "string"
        ? existing.createdAt
        : new Date().toISOString();
    const author = publicPostAuthor(actorUid, actorUser);
    const sharedPost = {
      uid: ownerUid,
      id: postId,
      author: sourcePost.author || publicPostAuthor(ownerUid, sourceUser),
      text: typeof sourcePost.text === "string" ? sourcePost.text : "",
      media: sourcePost.media || null,
      mentions: Array.isArray(sourcePost.mentions) ? sourcePost.mentions : [],
    };
    const repost = {
      text: "",
      media: null,
      mentions: [],
      author,
      repostOf: { uid: ownerUid, postId },
      sharedPost,
      createdAt,
      feedPostId,
    };
    const updates = {
      [`posts/${actorUid}/${repostId}`]: repost,
      [`feedPosts/${feedPostId}`]: {
        uid: actorUid,
        postId: repostId,
        ...repost,
        createdAt: Date.parse(createdAt),
      },
    };
    if (notify) {
      addPostNotificationUpdate(updates, ownerUid, {
        actorUid,
        actorName: author.name,
        type: "post-repost",
        title: "Your post was reposted",
        message: `${author.name} reposted your post.`,
        postUid: ownerUid,
        postId,
      });
    }
    await adminRTDB.ref().update(updates);
  }

  const postsSnapshot = await adminRTDB.ref(`posts/${actorUid}`).get();
  await adminRTDB.ref(`users/${actorUid}`).update({
    postsCount: postsSnapshot.numChildren(),
  });
  await syncPublicProfile(actorUid);
}

export async function POST(request, { params }) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const { uid, postId } = await params;
  if (!isValidPostId(uid) || !isValidPostId(postId)) {
    return fail(400, "INVALID_POST", "A valid post is required.");
  }

  let body;
  let notificationWarning = "";
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const configuration = {
    like: { collection: "likes", countField: "likeCount" },
    repost: { collection: "reposts", countField: "repostCount" },
  }[body?.action];
  if (!configuration || typeof body?.value !== "boolean") {
    return fail(400, "INVALID_ACTION", "Choose a like or repost state.");
  }

  try {
    const postSnapshot = await adminRTDB.ref(`posts/${uid}/${postId}`).get();
    if (!postSnapshot.exists()) {
      return fail(404, "POST_NOT_FOUND", "This post no longer exists.");
    }

    const result = await setPostMembership({
      uid,
      postId,
      viewerUid: decoded.uid,
      collection: configuration.collection,
      countField: configuration.countField,
      active: body.value,
    });

    if (body.action === "repost") {
      await updateRepostPost({
        actorUid: decoded.uid,
        actorUser: user,
        ownerUid: uid,
        postId,
        sourcePost: postSnapshot.val(),
        active: result.active,
        notify: result.changed && result.active,
      });
    } else if (result.changed && result.active && uid !== decoded.uid) {
      const updates = {};
      addPostNotificationUpdate(updates, uid, {
        actorUid: decoded.uid,
        actorName: user.name || user.username || "Vitality Member",
        type: "post-like",
        title: "Your post was liked",
        message: `${user.name || user.username || "Someone"} liked your post.`,
        postUid: uid,
        postId,
      });
      try {
        await adminRTDB.ref().update(updates);
      } catch (notificationError) {
        console.error(
          "Post like was saved, but its notification could not be created:",
          notificationError,
        );
        notificationWarning =
          "Like saved, but the notification could not be sent.";
      }
    }

    return ok({
      action: body.action,
      value: result.active,
      engagement: result.engagement,
      notificationWarning,
    });
  } catch (interactionError) {
    console.error(
      "POST /api/auth/posts/[uid]/[postId]/interactions error:",
      interactionError,
    );
    return fail(
      500,
      "INTERACTION_FAILED",
      "Could not update this post interaction.",
    );
  }
}
