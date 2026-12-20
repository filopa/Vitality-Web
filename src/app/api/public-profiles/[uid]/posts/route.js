import { authenticate, fail, ok } from "@/lib/server/api";
import { getPublicProfilePosts } from "@/lib/server/public-posts";

const VALID_USER_ID = /^[A-Za-z0-9_-]{1,128}$/;

export async function GET(request, { params }) {
  const { uid } = await params;
  const searchParams = new URL(request.url).searchParams;
  const beforePostId = searchParams.get("before");
  const includeViewerEngagement = searchParams.get("viewer") === "1";

  if (typeof uid !== "string" || !VALID_USER_ID.test(uid)) {
    return fail(400, "INVALID_USER", "A valid user is required.");
  }
  if (beforePostId !== null && !VALID_USER_ID.test(beforePostId)) {
    return fail(400, "INVALID_CURSOR", "The post cursor is invalid.");
  }

  let viewerUid;
  if (includeViewerEngagement || request.headers.has("authorization")) {
    const authenticated = await authenticate(request);
    if (authenticated.error) return authenticated.error;
    viewerUid = authenticated.decoded.uid;
  }

  try {
    const result = await getPublicProfilePosts(uid, {
      beforePostId,
      viewerUid,
    });
    return ok(result);
  } catch (error) {
    console.error("GET /api/public-profiles/[uid]/posts failed:", error);
    return fail(500, "POSTS_UNAVAILABLE", "Could not load public posts.");
  }
}
