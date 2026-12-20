import { hidePost, restorePost } from "@/lib/server/admin-post-moderation";
import { authenticate, fail, ok, requireAdmin } from "@/lib/server/api";
import { isValidPostId } from "@/lib/server/post-interactions";
import {
  getPublicPostAuthor,
  getPublicPostMediaFromPost,
} from "@/lib/server/public-posts";

export async function PATCH(request, { params }) {
  const authenticated = await authenticate(request);
  const denied = requireAdmin(authenticated);
  if (denied) return denied;

  const { uid, postId } = await params;
  if (
    !uid ||
    uid.length > 128 ||
    [".", "#", "$", "/", "[", "]"].some((character) =>
      uid.includes(character),
    ) ||
    !isValidPostId(postId)
  ) {
    return fail(400, "INVALID_POST", "The post identifier is invalid.");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "A valid JSON request body is required.");
  }
  if (body?.action !== "hide" && body?.action !== "restore") {
    return fail(400, "INVALID_ACTION", "Choose hide or restore.");
  }
  const reason =
    typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";

  try {
    const result =
      body.action === "hide"
        ? await hidePost(uid, postId, authenticated.decoded.uid, reason)
        : await restorePost(uid, postId);
    if (!result) {
      return fail(404, "POST_NOT_FOUND", "This post could not be found.");
    }
    return ok({
      uid,
      id: postId,
      status: body.action === "hide" ? "hidden" : "active",
      author: getPublicPostAuthor(result.post?.author, uid),
      media: getPublicPostMediaFromPost(result.post, uid),
    });
  } catch (error) {
    console.error("PATCH /api/admin/posts/[uid]/[postId] failed:", error);
    return fail(500, "SERVER_ERROR", "Could not update this post.");
  }
}
