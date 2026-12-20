import { ServerValue } from "firebase-admin/database";
import { adminRTDB } from "@/lib/firebase-admin";
import { isBlockedBetween } from "@/lib/server/blocks";
import { deleteBunnyVideo, getBunnyEmbedUrl } from "@/lib/server/bunny";
import {
  createPrivatePresignedGet,
  deleteObject,
  deletePrivateObject,
  isPrivateB2Configured,
} from "@/lib/server/storage";
import {
  getOwnedKey,
  isOwnedPrivateKey,
  UPLOAD_KINDS,
} from "@/lib/server/upload-policy";
import { getUser } from "@/lib/server/users";

const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const LAST_SEEN_REFRESH_MS = 60 * 1000;
const CHAT_MEDIA_URL_TTL_SECONDS = 30 * 60;
export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export function isUserOnline(user, now = Date.now()) {
  const lastSeen = Number(user?.lastSeen);
  return Number.isFinite(lastSeen) && now - lastSeen < ONLINE_WINDOW_MS;
}

export async function touchLastSeen(uid) {
  if (!uid) return;
  try {
    const snap = await adminRTDB.ref(`users/${uid}/lastSeen`).get();
    const prev = Number(snap.val() || 0);
    const now = Date.now();
    if (!Number.isFinite(prev) || now - prev >= LAST_SEEN_REFRESH_MS) {
      await adminRTDB.ref(`users/${uid}/lastSeen`).set(now);
    }
  } catch {
    // Presence updates are best-effort.
  }
}

function isValidPostReference(value) {
  return (
    value &&
    typeof value === "object" &&
    typeof value.uid === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value.uid) &&
    typeof value.postId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value.postId)
  );
}

function sanitizeAudioMetadata(media) {
  const extras = {};
  const durationSec = Number(media?.durationSec);
  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec <= 3600) {
    extras.durationSec = Math.round(durationSec * 10) / 10;
  }
  if (Array.isArray(media?.waveform) && media.waveform.length > 0) {
    const clean = media.waveform
      .slice(0, 48)
      .map((n) => {
        const v = Number(n);
        if (!Number.isFinite(v)) return 0.15;
        return Math.round(Math.min(1, Math.max(0.05, v)) * 100) / 100;
      });
    if (clean.length) extras.waveform = clean;
  }
  return extras;
}

async function resolveChatMedia(media, senderUid) {
  if (!media || typeof media !== "object") return null;

  const name =
    typeof media.name === "string"
      ? media.name.replace(/[\\/]/g, "").trim().slice(0, 120)
      : "";
  const size = Number(media.size);

  if (media.provider === "b2-private") {
    const rule = UPLOAD_KINDS["chat-media"];
    if (
      !isOwnedPrivateKey(media.key, "chat-media", senderUid) ||
      !Object.hasOwn(rule.types, media.mimeType) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > rule.maxSize
    ) {
      return null;
    }

    let signedUrl = "";
    if (isPrivateB2Configured()) {
      try {
        const signed = await createPrivatePresignedGet({
          key: media.key,
          expiresIn: CHAT_MEDIA_URL_TTL_SECONDS,
          contentType: media.mimeType,
        });
        signedUrl = signed.downloadUrl;
      } catch (err) {
        console.error("Failed to sign private chat media:", err);
      }
    }

    const kind = media.mimeType.startsWith("image/")
      ? "image"
      : media.mimeType === "application/pdf"
        ? "pdf"
        : "audio";

    return {
      provider: "b2-private",
      kind,
      key: media.key,
      publicUrl: signedUrl,
      mimeType: media.mimeType,
      name: name || "Attachment",
      size,
      ...(kind === "audio" ? sanitizeAudioMetadata(media) : {}),
    };
  }

  // Backward compatibility for legacy chat messages uploaded to public B2
  if (media.provider === "b2") {
    const rule = UPLOAD_KINDS["chat-media"];
    const key = getOwnedKey(media.publicUrl, "chat-media", senderUid);
    if (
      !key ||
      key !== media.key ||
      !Object.hasOwn(rule.types, media.mimeType) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > rule.maxSize
    ) {
      return null;
    }

    const kind = media.mimeType.startsWith("image/")
      ? "image"
      : media.mimeType === "application/pdf"
        ? "pdf"
        : "audio";

    return {
      provider: "b2",
      kind,
      key,
      publicUrl: media.publicUrl,
      mimeType: media.mimeType,
      name: name || "Attachment",
      size,
      ...(kind === "audio" ? sanitizeAudioMetadata(media) : {}),
    };
  }

  const videoRule = UPLOAD_KINDS["chat-video"];
  if (
    media.provider !== "bunny" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      media.videoId,
    ) ||
    !Object.hasOwn(videoRule.types, media.mimeType) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > videoRule.maxSize
  ) {
    return null;
  }

  const embedUrl = getBunnyEmbedUrl(media.videoId, { requireSigned: true });
  if (!embedUrl) return null;

  return {
    provider: "bunny",
    kind: "video",
    videoId: media.videoId,
    embedUrl,
    mimeType: media.mimeType,
    name: name || "Video",
    size,
  };
}

function getMediaPreview(media) {
  if (media?.kind === "image") return "Photo";
  if (media?.kind === "pdf") return "PDF document";
  if (media?.kind === "audio") return "Voice message";
  if (media?.kind === "video") return "Video";
  return "";
}

/**
 * Returns canonical chatId for two UIDs so both users
 * read and write to the same messages node.
 */
export function getChatId(uidA, uidB) {
  if (!uidA || !uidB) return null;
  return [String(uidA).trim(), String(uidB).trim()].sort().join("_");
}

/**
 * Fetches all chats for a given user from chats/{uid}.
 * Enriched with verification, specialty, and online presence.
 */
export async function getUserChats(uid) {
  if (!uid) return [];

  const [chatsSnap] = await Promise.all([
    adminRTDB.ref(`chats/${uid}`).get(),
    touchLastSeen(uid),
  ]);
  if (!chatsSnap.exists()) return [];

  const chatsVal = chatsSnap.val();
  const peerUids = Object.keys(chatsVal).filter((peerUid) => {
    if (peerUid === uid) return false;
    const chat = chatsVal[peerUid];
    return Boolean(chat && (chat.chatId || chat.lastMessageTime));
  });
  const now = Date.now();
  const chatList = await Promise.all(
    peerUids.map(async (peerUid) => {
      const chat = chatsVal[peerUid];
      let peerType = chat.peerType || "user";
      let specialty = null;
      let peerVerified = false;
      let peerName = chat.peerName || "Vitality Member";
      let peerAvatar = chat.peerAvatar || "";
      let online = false;

      try {
        const peerSnap = await adminRTDB.ref(`users/${peerUid}`).get();
        const peerUser = peerSnap.val();
        if (peerUser) {
          peerType = peerUser.type || peerType;
          specialty = peerUser.specialty || null;
          peerVerified =
            peerUser.type === "doctor" && peerUser.verified === true;
          peerName = peerUser.name || peerUser.username || peerName;
          peerAvatar =
            peerUser.urlProfile ||
            peerUser.photoURL ||
            peerUser.avatarURL ||
            peerUser.urlAvatar ||
            peerAvatar;
          online = isUserOnline(peerUser, now);
        }
      } catch (error) {
        console.error(`Failed to refresh chat peer ${peerUid}:`, error);
      }

      return {
        id: peerUid,
        chatId: chat.chatId || getChatId(uid, peerUid),
        pearId: chat.pearId || peerUid,
        peerId: peerUid,
        peerName,
        peerAvatar,
        peerType,
        peerVerified,
        specialty,
        online,
        lastMessage: chat.lastMessage || "",
        lastMessageTime: chat.lastMessageTime || 0,
        unreadCount: Number(chat.unreadCount) || 0,
      };
    }),
  );

  return chatList.sort(
    (a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0),
  );
}

async function fetchPagedMessages(chatId, pageLimit, beforeTs, beforeId) {
  const ref = adminRTDB.ref(`messages/${chatId}`);
  const fetchCount = pageLimit + (beforeId ? 5 : 1);
  let snap;

  try {
    let query = ref.orderByChild("time");
    if (beforeTs !== null) {
      query = query.endAt(beforeTs);
    }
    snap = await query.limitToLast(fetchCount).get();
  } catch (error) {
    // Fallback if RTDB messages/$chatId .indexOn: ["time"] has not been deployed yet
    if (
      typeof error?.message === "string" &&
      error.message.includes('Index not defined, add ".indexOn":')
    ) {
      snap = await ref.get();
    } else {
      throw error;
    }
  }

  const rawMessages = snap.exists() ? snap.val() : {};
  const list = Object.keys(rawMessages)
    .map((msgId) => ({ id: msgId, raw: rawMessages[msgId] || {} }))
    .sort((a, b) => {
      const diff = (a.raw.time || 0) - (b.raw.time || 0);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  let filtered = list;
  if (beforeTs !== null) {
    filtered = list.filter((item) => {
      const t = item.raw.time || 0;
      if (t < beforeTs) return true;
      if (t === beforeTs && beforeId) return item.id.localeCompare(beforeId) < 0;
      return false;
    });
  }

  const hasMore = filtered.length > pageLimit;
  const page = hasMore ? filtered.slice(filtered.length - pageLimit) : filtered;
  return { page, hasMore };
}

/**
 * Loads messages for a conversation and optionally marks messages as seen
 * when the tab is actively visible.
 */
export async function getConversation(
  currentUid,
  peerUid,
  { limit = 50, before = null, beforeId = null, markSeen = true } = {},
) {
  if (!currentUid || !peerUid) throw new Error("Missing user UIDs");
  if (currentUid === peerUid) {
    throw new Error("You cannot open a conversation with yourself.");
  }

  const pageLimit = Math.min(Math.max(Number(limit) || 50, 10), 100);
  const beforeTs =
    before !== null && before !== undefined && Number.isFinite(Number(before))
      ? Number(before)
      : null;

  const chatId = getChatId(currentUid, peerUid);

  const [
    { page, hasMore },
    chatMetaSnap,
    peerSnap,
    myBlockSnap,
    peerBlockSnap,
    peerDoctorAccessSnap,
  ] = await Promise.all([
    fetchPagedMessages(chatId, pageLimit, beforeTs, beforeId),
    adminRTDB.ref(`chats/${currentUid}/${peerUid}`).get(),
    adminRTDB.ref(`users/${peerUid}`).get(),
    adminRTDB.ref(`blocks/${currentUid}/${peerUid}`).get(),
    adminRTDB.ref(`blocks/${peerUid}/${currentUid}`).get(),
    adminRTDB.ref(`recordAccess/${currentUid}/${peerUid}`).get(),
    touchLastSeen(currentUid),
  ]);

  const messages = await Promise.all(
    page.map(async ({ id: msgId, raw: rawMessage }) => {
      const {
        sharedPost: rawSharedPost,
        media: rawMedia,
        ...message
      } = rawMessage;
      const media = await resolveChatMedia(rawMedia, message.senderId);
      return {
        id: msgId,
        messageId: msgId,
        ...message,
        ...(media ? { media } : {}),
        ...(isValidPostReference(rawSharedPost)
          ? {
              sharedPost: {
                uid: rawSharedPost.uid,
                postId: rawSharedPost.postId,
              },
            }
          : {}),
      };
    }),
  );

  // Only mark messages as seen & clear unread when viewing live latest page
  const updates = {};
  if (markSeen && beforeTs === null) {
    for (const msg of messages) {
      if (msg.senderId !== currentUid && !msg.seen) {
        updates[`messages/${chatId}/${msg.id}/seen`] = true;
        msg.seen = true;
      }
    }

    const chatMeta = chatMetaSnap.val();
    if (chatMetaSnap.exists() && Number(chatMeta?.unreadCount) > 0) {
      updates[`chats/${currentUid}/${peerUid}/unreadCount`] = 0;

      // Also mark unread message notifications from this peer as read
      try {
        const notifSnap = await adminRTDB
          .ref(`notifications/${currentUid}`)
          .limitToLast(50)
          .get();
        if (notifSnap.exists()) {
          for (const [nId, nVal] of Object.entries(notifSnap.val() || {})) {
            if (
              nVal &&
              nVal.type === "message" &&
              nVal.from === peerUid &&
              nVal.read !== true
            ) {
              updates[`notifications/${currentUid}/${nId}/read`] = true;
            }
          }
        }
      } catch {
        // Best-effort notification sync.
      }
    }

    if (Object.keys(updates).length > 0) {
      await adminRTDB.ref().update(updates);
    }
  }

  const peerUser = peerSnap.val();
  const peerInfo = {
    uid: peerUid,
    name: peerUser?.name || peerUser?.username || "Vitality Member",
    username: peerUser?.username || "",
    avatar:
      peerUser?.urlProfile ||
      peerUser?.photoURL ||
      peerUser?.avatarURL ||
      peerUser?.urlAvatar ||
      "",
    type: peerUser?.type || "user",
    verified: peerUser?.type === "doctor" && peerUser?.verified === true,
    specialty: peerUser?.specialty || null,
    online: isUserOnline(peerUser),
  };

  const peerDoctorAccess = peerDoctorAccessSnap.exists()
    ? {
        status: peerDoctorAccessSnap.val()?.status || "none",
        requestedAt: peerDoctorAccessSnap.val()?.requestedAt ?? null,
      }
    : null;

  return {
    chatId,
    peer: peerInfo,
    messages,
    hasMore,
    blockedByMe: myBlockSnap.exists(),
    blockedByPeer: peerBlockSnap.exists(),
    peerDoctorAccess,
  };
}

/**
 * Sends a message from senderUid to recipientUid.
 */
export async function sendMessage({
  senderUid,
  recipientUid,
  text,
  reply = null,
  sharedPost = null,
  media = null,
}) {
  if (!senderUid || !recipientUid) {
    throw new Error("Missing sender or recipient UID.");
  }
  if (senderUid === recipientUid) {
    throw new Error("You cannot send messages to yourself.");
  }
  if (sharedPost !== null && !isValidPostReference(sharedPost)) {
    throw new Error("Invalid shared post.");
  }

  const cleanText =
    typeof text === "string"
      ? text.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH)
      : "";
  if (!cleanText && !media) {
    throw new Error("Message text cannot be empty.");
  }

  if (await isBlockedBetween(senderUid, recipientUid)) {
    const err = new Error("You cannot message this user.");
    err.code = "BLOCKED";
    err.status = 403;
    throw err;
  }

  const chatId = getChatId(senderUid, recipientUid);
  const now = Date.now();

  const [senderUser, recipientUser] = await Promise.all([
    getUser(senderUid),
    getUser(recipientUid),
  ]);

  if (!recipientUser) {
    throw new Error("Recipient user does not exist.");
  }

  // Enforce recipient DM privacy setting
  const dmPref = recipientUser?.privacy?.dmPermission || "everyone";
  if (dmPref === "doctors") {
    const isVerifiedDoc =
      senderUser?.type === "doctor" && senderUser?.verified === true;
    if (!isVerifiedDoc) {
      const err = new Error(
        "This member only accepts messages from verified doctors.",
      );
      err.code = "DM_RESTRICTED";
      err.status = 403;
      throw err;
    }
  } else if (dmPref === "following") {
    const recipientFollowsSender = await adminRTDB
      .ref(`following/${recipientUid}/${senderUid}`)
      .get();
    if (!recipientFollowsSender.exists()) {
      const err = new Error(
        "This member only accepts messages from people they follow.",
      );
      err.code = "DM_RESTRICTED";
      err.status = 403;
      throw err;
    }
  }

  let verifiedReply = null;
  if (
    reply?.messageId &&
    typeof reply.messageId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(reply.messageId)
  ) {
    const repliedSnap = await adminRTDB
      .ref(`messages/${chatId}/${reply.messageId}`)
      .get();
    if (repliedSnap.exists()) {
      const original = repliedSnap.val();
      verifiedReply = {
        messageId: reply.messageId,
        text: String(
          original?.text || getMediaPreview(original?.media) || "",
        ).slice(0, 200),
        senderId: String(original?.senderId || ""),
      };
    }
  }

  const newMsgRef = adminRTDB.ref(`messages/${chatId}`).push();
  const messageId = newMsgRef.key;
  if (!messageId) throw new Error("Could not allocate a message identifier.");

  const messagePayload = {
    senderId: senderUid,
    time: now,
    text: cleanText,
    seen: false,
    reply: verifiedReply,
    ...(media ? { media } : {}),
    ...(sharedPost
      ? {
          sharedPost: {
            uid: sharedPost.uid,
            postId: sharedPost.postId,
          },
        }
      : {}),
  };

  const senderName =
    senderUser?.name || senderUser?.username || "Vitality Member";
  const senderAvatar =
    senderUser?.urlProfile ||
    senderUser?.photoURL ||
    senderUser?.avatarURL ||
    "";
  const recipientName =
    recipientUser?.name || recipientUser?.username || "Vitality Member";
  const recipientAvatar =
    recipientUser?.urlProfile ||
    recipientUser?.photoURL ||
    recipientUser?.avatarURL ||
    "";
  const lastMessage = cleanText.slice(0, 120) || getMediaPreview(media);
  const notificationRef = adminRTDB.ref(`notifications/${recipientUid}`).push();
  const notificationId = notificationRef.key;
  if (!notificationId) {
    throw new Error("Could not allocate a notification identifier.");
  }

  const atomicUpdates = {
    [`messages/${chatId}/${messageId}`]: messagePayload,
    [`chats/${senderUid}/${recipientUid}`]: {
      chatId,
      pearId: recipientUid,
      peerId: recipientUid,
      peerName: recipientName,
      peerAvatar: recipientAvatar,
      peerType: recipientUser.type || "user",
      lastMessage,
      lastMessageTime: now,
      unreadCount: 0,
    },
    [`chats/${recipientUid}/${senderUid}/chatId`]: chatId,
    [`chats/${recipientUid}/${senderUid}/pearId`]: senderUid,
    [`chats/${recipientUid}/${senderUid}/peerId`]: senderUid,
    [`chats/${recipientUid}/${senderUid}/peerName`]: senderName,
    [`chats/${recipientUid}/${senderUid}/peerAvatar`]: senderAvatar,
    [`chats/${recipientUid}/${senderUid}/peerType`]: senderUser?.type || "user",
    [`chats/${recipientUid}/${senderUid}/lastMessage`]: lastMessage,
    [`chats/${recipientUid}/${senderUid}/lastMessageTime`]: now,
    [`chats/${recipientUid}/${senderUid}/unreadCount`]:
      ServerValue.increment(1),
    [`notifications/${recipientUid}/${notificationId}`]: {
      id: notificationId,
      type: "message",
      from: senderUid,
      fromName: senderName,
      chatId,
      title: "New message",
      message: `${senderName} sent you a message.`,
      createdAt: now,
      read: false,
    },
  };

  await adminRTDB.ref().update(atomicUpdates);
  const resolvedMedia = media ? await resolveChatMedia(media, senderUid) : null;

  return {
    success: true,
    chatId,
    messageId,
    message: {
      id: messageId,
      messageId,
      ...messagePayload,
      ...(resolvedMedia ? { media: resolvedMedia } : {}),
    },
  };
}

export async function deleteMessage({ currentUid, peerUid, messageId }) {
  if (!currentUid || !peerUid || !messageId) {
    throw new Error("Missing message identifier.");
  }
  const chatId = getChatId(currentUid, peerUid);
  const msgRef = adminRTDB.ref(`messages/${chatId}/${messageId}`);
  const snap = await msgRef.get();
  if (!snap.exists()) {
    const err = new Error("Message not found.");
    err.status = 404;
    err.code = "MESSAGE_NOT_FOUND";
    throw err;
  }
  const msg = snap.val();
  if (msg.senderId !== currentUid) {
    const err = new Error("You can only delete your own messages.");
    err.status = 403;
    err.code = "FORBIDDEN";
    throw err;
  }

  await msgRef.remove();

  // Best-effort cleanup of uploaded attachment
  const media = msg.media;
  if (media?.provider === "b2-private" && media.key) {
    await deletePrivateObject(media.key).catch(() => {});
  } else if (media?.provider === "b2" && media.key) {
    await deleteObject(media.key).catch(() => {});
  } else if (media?.provider === "bunny" && media.videoId) {
    await deleteBunnyVideo(media.videoId).catch(() => {});
  }

  return { deleted: true, messageId };
}
