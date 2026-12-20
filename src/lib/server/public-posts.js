import "server-only";

import { adminRTDB } from "@/lib/firebase-admin";
import { getBunnyEmbedUrl } from "@/lib/server/bunny";
import { getPostEngagement } from "@/lib/server/post-interactions";
import { keyFromPublicUrl } from "@/lib/server/storage";

const PROFILE_POST_PAGE_SIZE = 20;
const VALID_POST_ID = /^[A-Za-z0-9_-]{1,128}$/;
const VALID_BUNNY_VIDEO_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getBunnyVideoId(media) {
  if (typeof media === "string") {
    return getBunnyVideoIdFromUrl(media);
  }
  if (!media || typeof media !== "object") return null;

  const videoUrl = [
    media.embedUrl,
    media.url,
    media.src,
    media.videoUrl,
    media.playbackUrl,
  ].find((value) => typeof value === "string" && value);
  const videoIdFromUrl = getBunnyVideoIdFromUrl(videoUrl);
  if (videoIdFromUrl) return videoIdFromUrl;

  const provider =
    typeof media.provider === "string" ? media.provider.toLowerCase() : "";
  if (
    provider &&
    provider !== "bunny" &&
    provider !== "bunny-stream" &&
    provider !== "bunnystream"
  ) {
    return null;
  }

  const videoId = [media.videoId, media.guid, media.id].find(
    (value) => typeof value === "string" && VALID_BUNNY_VIDEO_ID.test(value),
  );
  if (videoId) return videoId;
  return null;
}

function getBunnyVideoIdFromUrl(value) {
  if (typeof value !== "string" || !value) return null;

  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      ![
        "player.mediadelivery.net",
        "iframe.mediadelivery.net",
        "video.bunnycdn.com",
      ].includes(url.hostname)
    ) {
      return null;
    }

    const videoId = url.pathname.split("/").filter(Boolean).at(-1);
    return videoId && VALID_BUNNY_VIDEO_ID.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

export function toPostTimestamp(value) {
  const timestamp =
    typeof value === "number" ? value : Date.parse(String(value ?? ""));
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function getPublicPostMedia(media, uid) {
  const videoId = getBunnyVideoId(media);
  if (videoId) {
    return {
      provider: "bunny",
      videoId,
      embedUrl: getBunnyEmbedUrl(videoId),
    };
  }

  if (
    !media ||
    typeof media !== "object" ||
    media.provider !== "b2" ||
    typeof media.publicUrl !== "string"
  ) {
    return null;
  }
  const key = keyFromPublicUrl(media.publicUrl);
  if (!key?.startsWith(`posts/images/${uid}/`)) return null;
  return { provider: "b2", publicUrl: media.publicUrl };
}

export function getPublicPostMediaFromPost(post, uid) {
  if (!post || typeof post !== "object") return null;
  const candidates = [
    post.media,
    post.video,
    post.videoUrl ? { url: post.videoUrl } : null,
    typeof post.videoId === "string"
      ? { provider: "bunny", videoId: post.videoId }
      : null,
  ];
  for (const media of candidates) {
    const publicMedia = getPublicPostMedia(media, uid);
    if (publicMedia) return publicMedia;
  }
  return null;
}

export function getPublicPostAuthor(author, uid) {
  if (!author || typeof author !== "object") return null;
  const username = typeof author.username === "string" ? author.username : "";
  const name =
    typeof author.name === "string" && author.name
      ? author.name
      : username || "Vitality Member";
  const photo = [author.photo, author.urlProfile, author.photoURL].find(
    (value) => typeof value === "string" && value,
  );
  return {
    uid,
    name,
    username,
    photo: photo || "",
    verified: author.verified === true,
  };
}

export function getPublicPostMentions(mentions) {
  if (!Array.isArray(mentions)) return [];
  return mentions
    .filter(
      (mention) =>
        mention &&
        typeof mention.uid === "string" &&
        typeof mention.username === "string",
    )
    .map(({ uid, username, name }) => ({
      uid,
      username,
      name: typeof name === "string" ? name : username,
    }));
}

function isValidPostReference(value) {
  return (
    value &&
    typeof value === "object" &&
    typeof value.uid === "string" &&
    VALID_POST_ID.test(value.uid) &&
    typeof value.postId === "string" &&
    VALID_POST_ID.test(value.postId)
  );
}

function hasPublicFeedEntry(post) {
  return (
    typeof post.feedPostId === "string" && VALID_POST_ID.test(post.feedPostId)
  );
}

function getProfilePost(post, postId, uid, profile) {
  const savedAuthor = getPublicPostAuthor(post.author, uid);
  const author = {
    ...(savedAuthor || {
      uid,
      name: profile.name || profile.username || "Vitality Member",
      username: profile.username || "",
      verified: profile.verified === true,
    }),
    photo: profile.avatarThumbURL || profile.avatarURL || "",
  };
  const repostOf = isValidPostReference(post.repostOf)
    ? { uid: post.repostOf.uid, postId: post.repostOf.postId }
    : null;
  const sharedPost =
    repostOf && post.sharedPost && typeof post.sharedPost === "object"
      ? {
          uid: repostOf.uid,
          id: repostOf.postId,
          author: getPublicPostAuthor(post.sharedPost.author, repostOf.uid) || {
            uid: repostOf.uid,
            name: "Vitality Member",
            username: "",
            photo: "",
            verified: false,
          },
          text:
            typeof post.sharedPost.text === "string"
              ? post.sharedPost.text
              : "",
          mentions: getPublicPostMentions(post.sharedPost.mentions),
          media: getPublicPostMediaFromPost(post.sharedPost, repostOf.uid),
        }
      : null;

  return {
    id: postId,
    uid,
    author,
    text: typeof post.text === "string" ? post.text : "",
    media: getPublicPostMediaFromPost(post, uid),
    mentions: getPublicPostMentions(post.mentions),
    repostOf: sharedPost ? repostOf : null,
    sharedPost,
    interactionUid: sharedPost?.uid || uid,
    interactionPostId: sharedPost?.id || postId,
    createdAt: toPostTimestamp(post.createdAt),
  };
}

export async function getPublicProfilePosts(
  uid,
  { beforePostId = null, profile = {}, viewerUid } = {},
) {
  if (typeof uid !== "string" || !VALID_POST_ID.test(uid)) {
    throw new Error("A valid user ID is required to load public posts.");
  }
  if (
    beforePostId !== null &&
    (typeof beforePostId !== "string" || !VALID_POST_ID.test(beforePostId))
  ) {
    throw new Error("A valid post cursor is required.");
  }

  let currentProfile = profile;
  if (!Object.keys(currentProfile).length) {
    const profileSnapshot = await adminRTDB.ref(`publicProfiles/${uid}`).get();
    currentProfile = profileSnapshot.val() || {};
  }

  let query = adminRTDB.ref(`posts/${uid}`).orderByChild("createdAt");
  let queryLimit = PROFILE_POST_PAGE_SIZE + 1;
  if (beforePostId) {
    const cursorSnapshot = await adminRTDB
      .ref(`posts/${uid}/${beforePostId}`)
      .get();
    const cursorPost = cursorSnapshot.val();
    if (
      !cursorSnapshot.exists() ||
      (typeof cursorPost?.createdAt !== "string" &&
        typeof cursorPost?.createdAt !== "number") ||
      !hasPublicFeedEntry(cursorPost)
    ) {
      return { posts: [], nextCursor: null };
    }

    query = query.endAt(cursorPost.createdAt, beforePostId);
    queryLimit = PROFILE_POST_PAGE_SIZE + 2;
  }

  const snapshot = await query.limitToLast(queryLimit).get();
  const entries = [];
  snapshot.forEach((child) => {
    if (child.key && child.val() && typeof child.val() === "object") {
      entries.push({ id: child.key, post: child.val() });
    }
  });

  const publicEntries = entries.filter(({ post }) => hasPublicFeedEntry(post));
  const pageEntries = publicEntries
    .filter(({ id }) => id !== beforePostId)
    .slice(-PROFILE_POST_PAGE_SIZE);
  const hasMore =
    entries.length > PROFILE_POST_PAGE_SIZE + (beforePostId ? 1 : 0);

  const posts = pageEntries
    .map(({ id, post }) => getProfilePost(post, id, uid, currentProfile))
    .reverse();

  return {
    posts: await Promise.all(
      posts.map(async (post) => ({
        ...post,
        engagement: await getPostEngagement(
          post.interactionUid,
          post.interactionPostId,
          viewerUid,
        ),
      })),
    ),
    nextCursor: hasMore ? pageEntries[0]?.id || null : null,
  };
}
