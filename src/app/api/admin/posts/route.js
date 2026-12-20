import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import {
  getPublicPostAuthor,
  getPublicPostMediaFromPost,
  toPostTimestamp,
} from "@/lib/server/public-posts";

function toPostItem(uid, id, post, status) {
  return {
    uid,
    id,
    status,
    text: typeof post?.text === "string" ? post.text : "",
    media: getPublicPostMediaFromPost(post, uid),
    createdAt: toPostTimestamp(post?.createdAt),
    author: getPublicPostAuthor(post?.author, uid) || {
      uid,
      name: "Vitality member",
      username: "",
      photo: "",
      verified: false,
    },
  };
}

function matchesSearch(post, query) {
  if (!query) return true;
  const content = [post.text, post.author.name, post.author.username, post.uid]
    .join(" ")
    .toLowerCase();
  return content.includes(query);
}

export async function GET(request) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const searchParams = new URL(request.url).searchParams;
  const status = searchParams.get("status") === "hidden" ? "hidden" : "active";
  const query = (searchParams.get("q") ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 100);

  try {
    let posts = [];
    if (status === "active") {
      const snapshot = await adminRTDB
        .ref("feedPosts")
        .orderByChild("createdAt")
        .limitToLast(100)
        .get();
      posts = Object.entries(snapshot.val() ?? {}).map(([id, post]) => {
        const uid = typeof post?.uid === "string" ? post.uid : "";
        const postId = typeof post?.postId === "string" ? post.postId : id;
        return toPostItem(uid, postId, post, "active");
      });
    } else {
      const snapshot = await adminRTDB.ref("moderatedPosts").get();
      posts = Object.entries(snapshot.val() ?? {}).flatMap(([uid, userPosts]) =>
        Object.entries(userPosts ?? {}).map(([id, record]) =>
          toPostItem(uid, id, record?.post, "hidden"),
        ),
      );
    }

    posts = posts
      .filter((post) => post.uid && matchesSearch(post, query))
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, 100);

    return ok({ posts });
  } catch (error) {
    console.error("GET /api/admin/posts failed:", error);
    return fail(500, "SERVER_ERROR", "Could not load posts for moderation.");
  }
}
