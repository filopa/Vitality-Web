import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { sendMessage } from "@/lib/server/chats";
import { isValidPostId } from "@/lib/server/post-interactions";

export async function POST(request, { params }) {
  const { decoded, error } = await authenticate(request);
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

  const recipientUid =
    typeof body?.recipientUid === "string" ? body.recipientUid.trim() : "";
  if (!isValidPostId(recipientUid) || recipientUid === decoded.uid) {
    return fail(
      400,
      "INVALID_RECIPIENT",
      "Choose a valid person to share with.",
    );
  }

  try {
    const [postSnapshot, recipientSnapshot] = await Promise.all([
      adminRTDB.ref(`posts/${uid}/${postId}`).get(),
      adminRTDB.ref(`users/${recipientUid}`).get(),
    ]);
    if (!postSnapshot.exists()) {
      return fail(404, "POST_NOT_FOUND", "This post no longer exists.");
    }
    if (!recipientSnapshot.exists()) {
      return fail(404, "RECIPIENT_NOT_FOUND", "This person no longer exists.");
    }

    const result = await sendMessage({
      senderUid: decoded.uid,
      recipientUid,
      text: "Shared a post",
      sharedPost: { uid, postId },
    });
    return ok(result);
  } catch (shareError) {
    console.error(
      "POST /api/auth/posts/[uid]/[postId]/share failed:",
      shareError,
    );
    return fail(500, "POST_SHARE_FAILED", "Could not share this post.");
  }
}
