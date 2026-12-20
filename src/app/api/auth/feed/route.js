import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import {
  getPostEngagement,
  isValidPostId,
} from "@/lib/server/post-interactions";
import {
  getPublicPostAuthor,
  getPublicPostMediaFromPost,
  getPublicPostMentions,
  toPostTimestamp,
} from "@/lib/server/public-posts";

const FEED_CANDIDATE_LIMIT = 500;
const MAX_FEED_POSTS = 100;
const MAX_POSTS_PER_AUTHOR = 3;

function getPostScore(post, followedUids, now) {
  const ageInDays = Math.max(0, now - post.createdAt) / 86_400_000;
  const freshnessScore = 1 / (1 + ageInDays);
  const followScore = followedUids.has(post.uid) ? 0.08 : 0;
  return freshnessScore + followScore;
}

function rankPosts(posts, followedUids) {
  const now = Date.now();
  const rankedPosts = posts.sort(
    (a, b) =>
      getPostScore(b, followedUids, now) - getPostScore(a, followedUids, now) ||
      b.createdAt - a.createdAt ||
      b.id.localeCompare(a.id),
  );
  const selected = [];
  const selectedIds = new Set();
  const authorCounts = new Map();

  for (const post of rankedPosts) {
    if ((authorCounts.get(post.uid) || 0) >= MAX_POSTS_PER_AUTHOR) continue;

    selected.push(post);
    selectedIds.add(`${post.uid}:${post.id}`);
    authorCounts.set(post.uid, (authorCounts.get(post.uid) || 0) + 1);
    if (selected.length === MAX_FEED_POSTS) return selected;
  }

  for (const post of rankedPosts) {
    if (selectedIds.has(`${post.uid}:${post.id}`)) continue;
    selected.push(post);
    if (selected.length === MAX_FEED_POSTS) break;
  }

  return selected;
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  try {
    const [feedSnapshot, followingSnapshot] = await Promise.all([
      adminRTDB
        .ref("feedPosts")
        .orderByChild("createdAt")
        .limitToLast(FEED_CANDIDATE_LIMIT)
        .get(),
      adminRTDB.ref(`following/${decoded.uid}`).get(),
    ]);

    const following = followingSnapshot.val() || {};
    const followedUids = new Set(Object.keys(following));
    const candidates = feedSnapshot.exists()
      ? Object.entries(feedSnapshot.val())
          .filter(([, post]) => post && typeof post === "object")
          .map(([id, post]) => {
            const uid = typeof post.uid === "string" ? post.uid : "";
            const author =
              post.author && typeof post.author === "object" ? post.author : {};
            const postId = typeof post.postId === "string" ? post.postId : id;
            const sharedPost =
              post.repostOf &&
              typeof post.repostOf.uid === "string" &&
              isValidPostId(post.repostOf.postId) &&
              post.sharedPost &&
              typeof post.sharedPost === "object"
                ? {
                    uid: post.repostOf.uid,
                    id: post.repostOf.postId,
                    author: getPublicPostAuthor(
                      post.sharedPost.author,
                      post.repostOf.uid,
                    ),
                    text:
                      typeof post.sharedPost.text === "string"
                        ? post.sharedPost.text
                        : "",
                    mentions: getPublicPostMentions(post.sharedPost.mentions),
                    media: getPublicPostMediaFromPost(
                      post.sharedPost,
                      post.repostOf.uid,
                    ),
                  }
                : null;
            return {
              id: typeof post.postId === "string" ? post.postId : id,
              uid,
              author: {
                ...getPublicPostAuthor(author, uid),
                isFollowing: followedUids.has(uid),
              },
              text: typeof post.text === "string" ? post.text : "",
              media: getPublicPostMediaFromPost(post, uid),
              mentions: getPublicPostMentions(post.mentions),
              repostOf: sharedPost ? post.repostOf : null,
              sharedPost,
              interactionUid: sharedPost ? sharedPost.uid : uid,
              interactionPostId: sharedPost ? sharedPost.id : postId,
              createdAt: toPostTimestamp(post.createdAt),
            };
          })
      : [];
    const rankedPosts = rankPosts(
      candidates.filter((post) => post.uid),
      followedUids,
    );
    const profileUids = new Set();
    for (const post of rankedPosts) {
      profileUids.add(post.uid);
      if (post.sharedPost?.uid) profileUids.add(post.sharedPost.uid);
    }
    const engagementTargets = new Map();
    for (const post of rankedPosts) {
      const key = JSON.stringify([post.interactionUid, post.interactionPostId]);
      if (!engagementTargets.has(key)) {
        engagementTargets.set(key, {
          uid: post.interactionUid,
          postId: post.interactionPostId,
        });
      }
    }
    const [profileEntries, engagementEntries] = await Promise.all([
      Promise.all(
        [...profileUids].map(async (uid) => {
          const snapshot = await adminRTDB.ref(`publicProfiles/${uid}`).get();
          return [uid, snapshot.val()];
        }),
      ),
      Promise.all(
        [...engagementTargets].map(async ([key, target]) => [
          key,
          await getPostEngagement(target.uid, target.postId, decoded.uid),
        ]),
      ),
    ]);
    const profileByUid = new Map(profileEntries);
    const engagementByKey = new Map(engagementEntries);
    const posts = rankedPosts.map((post) => {
      const authorProfile = profileByUid.get(post.uid);
      const sharedAuthorProfile = profileByUid.get(post.sharedPost?.uid);
      const sharedAuthor = post.sharedPost?.author || {};
      return {
        ...post,
        author: {
          ...post.author,
          photo: authorProfile
            ? authorProfile.avatarThumbURL || authorProfile.avatarURL || ""
            : post.author?.photo || "",
        },
        sharedPost: post.sharedPost
          ? {
              ...post.sharedPost,
              author: {
                ...sharedAuthor,
                photo: sharedAuthorProfile
                  ? sharedAuthorProfile.avatarThumbURL ||
                    sharedAuthorProfile.avatarURL ||
                    ""
                  : sharedAuthor.photo || "",
              },
            }
          : null,
        engagement: engagementByKey.get(
          JSON.stringify([post.interactionUid, post.interactionPostId]),
        ),
      };
    });

    return ok({ posts });
  } catch (err) {
    console.error("GET /api/auth/feed error:", err);
    return fail(500, "SERVER_ERROR", "Could not load the posts feed.");
  }
}
