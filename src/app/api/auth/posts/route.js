import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { deleteBunnyVideo } from "@/lib/server/bunny";
import {
  addPostNotificationUpdate,
  getPostEngagement,
  isValidPostId,
  postEngagementKey,
  publicPostAuthor,
  removeRepostsOfPost,
  resolvePostMentions,
  setPostMembership,
} from "@/lib/server/post-interactions";
import {
  getPublicPostMedia,
  getPublicPostMediaFromPost,
} from "@/lib/server/public-posts";
import { syncPublicProfile } from "@/lib/server/public-profiles";
import { deleteObject } from "@/lib/server/storage";
import { getOwnedKey } from "@/lib/server/upload-policy";
import { getOwnedVideoId } from "@/lib/server/upload-registry";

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

export async function GET(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  const archived = new URL(request.url).searchParams.get("archived") === "true";
  const collection = archived ? "archivedPosts" : "posts";
  const snap = await adminRTDB.ref(`${collection}/${decoded.uid}`).get();
  const posts = snap.exists()
    ? Object.entries(snap.val())
        .map(([id, post]) => ({ id, ...post }))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    : [];

  return ok({
    posts: await Promise.all(
      posts.map(async (post) => {
        const fallbackAuthor = publicPostAuthor(decoded.uid, {
          ...user,
          name: user?.name || decoded.name,
          username: user?.username || decoded.username,
          photoURL: user?.photoURL || decoded.picture,
        });
        const savedAuthor =
          post.author && typeof post.author === "object" ? post.author : {};
        const author = {
          ...fallbackAuthor,
          ...savedAuthor,
          uid: decoded.uid,
          name:
            typeof savedAuthor.name === "string" &&
            savedAuthor.name !== "Vitality Member"
              ? savedAuthor.name
              : fallbackAuthor.name,
          username: savedAuthor.username || fallbackAuthor.username,
          photo: fallbackAuthor.photo,
          verified:
            typeof savedAuthor.verified === "boolean"
              ? savedAuthor.verified
              : fallbackAuthor.verified,
        };
        const sharedPostReference =
          isValidPostId(post.repostOf?.uid) &&
          isValidPostId(post.repostOf?.postId) &&
          post.sharedPost &&
          typeof post.sharedPost === "object"
            ? post.repostOf
            : null;
        const interactionUid = sharedPostReference?.uid || decoded.uid;
        const interactionPostId = sharedPostReference?.postId || post.id;

        return {
          ...post,
          uid: decoded.uid,
          author,
          media: getPublicPostMediaFromPost(post, decoded.uid),
          repostOf: sharedPostReference,
          sharedPost: sharedPostReference
            ? {
                ...post.sharedPost,
                uid: sharedPostReference.uid,
                id: sharedPostReference.postId,
                media: getPublicPostMediaFromPost(
                  post.sharedPost,
                  sharedPostReference.uid,
                ),
              }
            : null,
          interactionUid,
          interactionPostId,
          engagement: await getPostEngagement(
            interactionUid,
            interactionPostId,
            decoded.uid,
          ),
        };
      }),
    ),
  });
}

export async function POST(request) {
  const { decoded, user, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "BAD_REQUEST", "The request body must be an object.");
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text && !body.media)
    return fail(400, "EMPTY_POST", "Write a post or attach an image.");
  if (text.length > 500)
    return fail(
      400,
      "POST_TOO_LONG",
      "Posts can contain at most 500 characters.",
    );

  let media = null;
  if (body.media?.provider === "b2") {
    const key = typeof body.media.key === "string" ? body.media.key : "";
    const ownedKey = getOwnedKey(
      body.media.publicUrl,
      "post-image",
      decoded.uid,
    );
    if (!ownedKey || key !== ownedKey) {
      return fail(
        403,
        "UPLOAD_NOT_OWNED",
        "That upload does not belong to this account.",
      );
    }
    media = {
      provider: "b2",
      key,
      publicUrl:
        typeof body.media.publicUrl === "string" ? body.media.publicUrl : "",
    };
  } else if (body.media?.provider === "bunny") {
    const videoId = await getOwnedVideoId(body.media.videoId, decoded.uid);
    if (!videoId) {
      return fail(
        403,
        "UPLOAD_NOT_OWNED",
        "That video upload does not belong to this account.",
      );
    }
    media = { provider: "bunny", videoId };
  } else if (body.media) {
    return fail(400, "INVALID_MEDIA", "That media type is not supported.");
  }

  const postRef = adminRTDB.ref(`posts/${decoded.uid}`).push();
  const feedPostRef = adminRTDB.ref("feedPosts").push();
  if (!postRef.key || !feedPostRef.key) {
    throw new Error("Could not allocate post identifiers.");
  }
  const author = publicPostAuthor(decoded.uid, user);
  let mentions;
  try {
    mentions = await resolvePostMentions(text);
  } catch (mentionError) {
    console.error("Could not resolve post mentions:", mentionError);
    return fail(
      503,
      "MENTIONS_UNAVAILABLE",
      "Could not validate post mentions.",
    );
  }

  const post = {
    text,
    media,
    mentions,
    author,
    createdAt: new Date().toISOString(),
    feedPostId: feedPostRef.key,
  };
  const updates = {
    [`posts/${decoded.uid}/${postRef.key}`]: post,
    [`feedPosts/${feedPostRef.key}`]: {
      uid: decoded.uid,
      postId: postRef.key,
      text,
      media,
      mentions,
      createdAt: Date.parse(post.createdAt),
      author,
    },
  };
  for (const mention of mentions) {
    addPostNotificationUpdate(updates, mention.uid, {
      actorUid: decoded.uid,
      actorName: author.name,
      type: "post-mention",
      title: "You were mentioned",
      message: `${author.name} mentioned you in a post.`,
      postUid: decoded.uid,
      postId: postRef.key,
    });
  }
  await adminRTDB.ref().update(updates);

  const postsSnap = await adminRTDB.ref(`posts/${decoded.uid}`).get();
  await adminRTDB.ref(`users/${decoded.uid}`).update({
    postsCount: postsSnap.numChildren(),
  });
  await syncPublicProfile(decoded.uid);

  return ok(
    {
      post: {
        id: postRef.key,
        uid: decoded.uid,
        ...post,
        media: getPublicPostMedia(media, decoded.uid),
        interactionUid: decoded.uid,
        interactionPostId: postRef.key,
        engagement: await getPostEngagement(
          decoded.uid,
          postRef.key,
          decoded.uid,
        ),
      },
    },
    201,
  );
}

export async function PATCH(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "BAD_REQUEST", "The request body must be an object.");
  }

  const id = typeof body.id === "string" ? body.id : "";
  const action = body.action;
  if (!isValidPostId(id) || !["edit", "archive", "restore"].includes(action)) {
    return fail(400, "BAD_REQUEST", "A valid post action is required.");
  }

  if (action === "edit") {
    const [activeSnapshot, archivedSnapshot] = await Promise.all([
      adminRTDB.ref(`posts/${decoded.uid}/${id}`).get(),
      adminRTDB.ref(`archivedPosts/${decoded.uid}/${id}`).get(),
    ]);
    const archived = !activeSnapshot.exists() && archivedSnapshot.exists();
    const snapshot = archived ? archivedSnapshot : activeSnapshot;
    if (!snapshot.exists())
      return fail(404, "POST_NOT_FOUND", "Post not found.");

    const post = snapshot.val();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text && !post.media)
      return fail(400, "EMPTY_POST", "Write text or keep media attached.");
    if (text.length > 500) {
      return fail(
        400,
        "POST_TOO_LONG",
        "Posts can contain at most 500 characters.",
      );
    }

    let mentions;
    try {
      mentions = await resolvePostMentions(text);
    } catch (mentionError) {
      console.error("Could not resolve edited post mentions:", mentionError);
      return fail(
        503,
        "MENTIONS_UNAVAILABLE",
        "Could not validate post mentions.",
      );
    }

    const updatedPost = { ...post, text, mentions };
    const updates = {
      [`${archived ? "archivedPosts" : "posts"}/${decoded.uid}/${id}`]:
        updatedPost,
    };
    if (!archived && isValidPostId(post.feedPostId)) {
      updates[`feedPosts/${post.feedPostId}/text`] = text;
      updates[`feedPosts/${post.feedPostId}/mentions`] = mentions;
    }
    await adminRTDB.ref().update(updates);

    return ok({
      post: {
        id,
        uid: decoded.uid,
        ...updatedPost,
        media: getPublicPostMediaFromPost(updatedPost, decoded.uid),
      },
    });
  }

  if (action === "archive") {
    const postRef = adminRTDB.ref(`posts/${decoded.uid}/${id}`);
    const snapshot = await postRef.get();
    if (!snapshot.exists())
      return fail(404, "POST_NOT_FOUND", "Post not found.");

    const post = snapshot.val();
    const archivedPost = {
      ...post,
      archivedAt: new Date().toISOString(),
    };
    const updates = {
      [`archivedPosts/${decoded.uid}/${id}`]: archivedPost,
      [`posts/${decoded.uid}/${id}`]: null,
    };
    if (isValidPostId(post.feedPostId)) {
      updates[`feedPosts/${post.feedPostId}`] = null;
    }
    await adminRTDB.ref().update(updates);
    const archivedReposterUids = await removeRepostsOfPost(decoded.uid, id);
    const postsSnapshot = await adminRTDB.ref(`posts/${decoded.uid}`).get();
    await adminRTDB.ref(`users/${decoded.uid}`).update({
      postsCount: postsSnapshot.numChildren(),
    });
    await Promise.all([
      syncPublicProfile(decoded.uid),
      ...archivedReposterUids.map((reposterUid) =>
        syncPublicProfile(reposterUid),
      ),
    ]);

    return ok({
      post: {
        id,
        uid: decoded.uid,
        ...archivedPost,
        media: getPublicPostMediaFromPost(archivedPost, decoded.uid),
      },
    });
  }

  const [archivedSnapshot, activeSnapshot] = await Promise.all([
    adminRTDB.ref(`archivedPosts/${decoded.uid}/${id}`).get(),
    adminRTDB.ref(`posts/${decoded.uid}/${id}`).get(),
  ]);
  if (!archivedSnapshot.exists())
    return fail(404, "POST_NOT_FOUND", "Archived post not found.");
  if (activeSnapshot.exists())
    return fail(409, "POST_ALREADY_ACTIVE", "This post is already active.");

  const archivedPost = archivedSnapshot.val();
  const restoredPost = { ...archivedPost };
  delete restoredPost.archivedAt;
  if (!isValidPostId(restoredPost.feedPostId)) {
    restoredPost.feedPostId = adminRTDB.ref("feedPosts").push().key;
  }
  if (!restoredPost.feedPostId) {
    throw new Error("Could not allocate a feed post identifier.");
  }
  const updates = {
    [`posts/${decoded.uid}/${id}`]: restoredPost,
    [`archivedPosts/${decoded.uid}/${id}`]: null,
    [`feedPosts/${restoredPost.feedPostId}`]: makeFeedPost(
      restoredPost,
      decoded.uid,
      id,
    ),
  };
  await adminRTDB.ref().update(updates);
  const postsSnapshot = await adminRTDB.ref(`posts/${decoded.uid}`).get();
  await adminRTDB.ref(`users/${decoded.uid}`).update({
    postsCount: postsSnapshot.numChildren(),
  });
  await syncPublicProfile(decoded.uid);

  return ok({
    post: {
      id,
      uid: decoded.uid,
      ...restoredPost,
      media: getPublicPostMediaFromPost(restoredPost, decoded.uid),
    },
  });
}

export async function DELETE(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(400, "BAD_REQUEST", "The request body must be an object.");
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!isValidPostId(id)) {
    return fail(400, "BAD_REQUEST", "A valid post id is required.");
  }

  const [activeSnapshot, archivedSnapshot] = await Promise.all([
    adminRTDB.ref(`posts/${decoded.uid}/${id}`).get(),
    adminRTDB.ref(`archivedPosts/${decoded.uid}/${id}`).get(),
  ]);
  const post = activeSnapshot.exists()
    ? activeSnapshot.val()
    : archivedSnapshot.val();
  if (!post) return fail(404, "POST_NOT_FOUND", "Post not found.");
  const updates = {
    [`posts/${decoded.uid}/${id}`]: null,
    [`archivedPosts/${decoded.uid}/${id}`]: null,
    [`postComments/${decoded.uid}/${id}`]: null,
    [`postCommentReplies/${decoded.uid}/${id}`]: null,
    [`postCommentEngagement/${decoded.uid}/${id}`]: null,
    [`postEngagement/${postEngagementKey(decoded.uid, id)}`]: null,
  };
  if (isValidPostId(post.feedPostId)) {
    updates[`feedPosts/${post.feedPostId}`] = null;
  }
  if (
    post.media?.provider === "bunny" &&
    typeof post.media.videoId === "string" &&
    isValidPostId(post.media.videoId)
  ) {
    updates[`uploads/bunny/${post.media.videoId}`] = null;
  }
  const deletedReposterUids = await removeRepostsOfPost(decoded.uid, id);
  await adminRTDB.ref().update(updates);

  if (
    post.repostOf &&
    isValidPostId(post.repostOf.uid) &&
    isValidPostId(post.repostOf.postId)
  ) {
    try {
      await setPostMembership({
        uid: post.repostOf.uid,
        postId: post.repostOf.postId,
        viewerUid: decoded.uid,
        collection: "reposts",
        countField: "repostCount",
        active: false,
      });
    } catch (repostCleanupError) {
      console.error(
        "Failed to decrement repost count on repost delete:",
        repostCleanupError,
      );
    }
  }

  if (post.media?.provider === "bunny" && post.media.videoId) {
    try {
      await deleteBunnyVideo(post.media.videoId);
    } catch (mediaError) {
      console.error("Failed to delete Bunny video for post:", mediaError);
    }
  } else if (post.media?.provider === "b2") {
    const ownedKey = getOwnedKey(
      post.media.publicUrl,
      "post-image",
      decoded.uid,
    );
    if (ownedKey) {
      try {
        await deleteObject(ownedKey);
      } catch (mediaError) {
        console.error("Failed to delete B2 image for post:", mediaError);
      }
    }
  }

  const postsSnap = await adminRTDB.ref(`posts/${decoded.uid}`).get();
  await adminRTDB.ref(`users/${decoded.uid}`).update({
    postsCount: postsSnap.numChildren(),
  });
  await Promise.all([
    syncPublicProfile(decoded.uid),
    ...deletedReposterUids.map((reposterUid) => syncPublicProfile(reposterUid)),
  ]);
  return ok({ id });
}
