import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";

function isValidNotificationId(id) {
  const invalidCharacters = [".", "#", "$", "/", "[", "]"];
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 128 &&
    !invalidCharacters.some((character) => id.includes(character))
  );
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  try {
    const snapshot = await adminRTDB.ref(`notifications/${decoded.uid}`).get();
    if (new URL(request.url).searchParams.get("countOnly") === "true") {
      const unreadCount = snapshot.exists()
        ? Object.values(snapshot.val()).filter(
            (notification) =>
              notification &&
              typeof notification === "object" &&
              !Array.isArray(notification) &&
              notification.type !== "message" &&
              notification.read !== true,
          ).length
        : 0;
      return ok({ unreadCount });
    }

    const notifications = snapshot.exists()
      ? Object.entries(snapshot.val())
          .filter(
            ([, notification]) =>
              notification &&
              typeof notification === "object" &&
              !Array.isArray(notification) &&
              notification.type !== "message",
          )
          .map(([id, notification]) => {
            const parsedDate =
              typeof notification.createdAt === "number"
                ? notification.createdAt
                : Date.parse(notification.createdAt || "");

            return {
              id,
              type:
                typeof notification.type === "string" ? notification.type : "",
              from:
                typeof notification.from === "string" ? notification.from : "",
              fromName:
                typeof notification.fromName === "string"
                  ? notification.fromName
                  : "",
              chatId:
                typeof notification.chatId === "string"
                  ? notification.chatId
                  : "",
              title:
                typeof notification.title === "string"
                  ? notification.title
                  : "",
              postUid:
                typeof notification.postUid === "string"
                  ? notification.postUid
                  : "",
              postId:
                typeof notification.postId === "string"
                  ? notification.postId
                  : "",
              commentId:
                typeof notification.commentId === "string"
                  ? notification.commentId
                  : "",
              parentCommentId:
                typeof notification.parentCommentId === "string"
                  ? notification.parentCommentId
                  : "",
              patientUid:
                typeof notification.patientUid === "string"
                  ? notification.patientUid
                  : "",
              doctorUid:
                typeof notification.doctorUid === "string"
                  ? notification.doctorUid
                  : "",
              action:
                typeof notification.action === "string"
                  ? notification.action
                  : "",
              requesterUid:
                typeof notification.requesterUid === "string"
                  ? notification.requesterUid
                  : "",
              relationship:
                typeof notification.relationship === "string"
                  ? notification.relationship
                  : "",
              message:
                typeof notification.message === "string"
                  ? notification.message
                  : "",
              createdAt: Number.isFinite(parsedDate) ? parsedDate : 0,
              read: notification.read === true,
            };
          })
          .sort((a, b) => b.createdAt - a.createdAt)
      : [];

    return ok({ notifications });
  } catch (err) {
    console.error("GET /api/auth/notifications error:", err);
    return fail(500, "SERVER_ERROR", "Could not load notifications.");
  }
}

export async function PATCH(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON body.");
  }

  const notificationsRef = adminRTDB.ref(`notifications/${decoded.uid}`);

  try {
    if (body?.markAllRead === true) {
      const snapshot = await notificationsRef.get();
      const updates = {};

      if (snapshot.exists()) {
        for (const [id, notification] of Object.entries(snapshot.val())) {
          if (notification && notification.read !== true) {
            updates[`${id}/read`] = true;
          }
        }
      }

      if (Object.keys(updates).length > 0) {
        await notificationsRef.update(updates);
      }

      return ok({ markedRead: Object.keys(updates).length });
    }

    if (!isValidNotificationId(body?.id)) {
      return fail(400, "INVALID_ID", "A valid notification id is required.");
    }

    const notificationRef = notificationsRef.child(body.id);
    const snapshot = await notificationRef.get();
    if (!snapshot.exists()) {
      return fail(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
    }

    await notificationRef.update({ read: true });
    return ok({ id: body.id, read: true });
  } catch (err) {
    console.error("PATCH /api/auth/notifications error:", err);
    return fail(500, "SERVER_ERROR", "Could not update notifications.");
  }
}
