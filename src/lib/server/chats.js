import { ServerValue } from "firebase-admin/database";
import { adminRTDB } from "@/lib/firebase-admin";
import { getBunnyEmbedUrl } from "@/lib/server/bunny";
import { getOwnedKey, UPLOAD_KINDS } from "@/lib/server/upload-policy";
import { getUser } from "@/lib/server/users";

const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const LAST_SEEN_REFRESH_MS = 60 * 1000;

export function isUserOnline(user, now = Date.now()) {
  const lastSeen = Number(user?.lastSeen);
  return Number.isFinite(lastSeen) && now - lastSeen < ONLINE_WINDOW_MS;
}

async function touchLastSeen(uid) {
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

function getPublicChatMedia(media, senderUid) {
  if (!media || typeof media !== "object") return null;

  const name =
    typeof media.name === "string"
      ? media.name.replace(/[\\/]/g, "").trim().slice(0, 120)
      : "";
  const size = Number(media.size);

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

    return {
      provider: "b2",
      kind: media.mimeType.startsWith("image/")
        ? "image"
        : media.mimeType === "application/pdf"
          ? "pdf"
          : "audio",
      key,
      publicUrl: media.publicUrl,
      mimeType: media.mimeType,
      name: name || "Attachment",
      size,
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

  return {
    provider: "bunny",
    kind: "video",
    videoId: media.videoId,
    embedUrl: getBunnyEmbedUrl(media.videoId),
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
 * Enriched with verification and specialty for display in the chat list.
 */
export async function getUserChats(uid) {
  if (!uid) return [];

  void touchLastSeen(uid);
  const chatsSnap = await adminRTDB.ref(`chats/${uid}`).get();
  if (!chatsSnap.exists()) return [];

  const chatsVal = chatsSnap.val(); // { [peerUid]: { chatId, pearId, peerName, peerAvatar, lastMessage, lastMessageTime, unreadCount } }

  const peerUids = Object.keys(chatsVal).filter((peerUid) => {
    if (peerUid === uid) return false;
    const chat = chatsVal[peerUid];
    // Ignore stale ghost entries that only have unreadCount with no real conversation
    return Boolean(chat && (chat.chatId || chat.lastMessageTime));
  });
  const now = Date.now();
  const chatList = await Promise.all(
    peerUids.map(async (peerUid) => {
      const chat = chatsVal[peerUid];
      // Lightweight single-node profile read (instead of 4-read getUser)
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

  // Sort by lastMessageTime descending
  return chatList.sort(
    (a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0),
  );
}

/**
 * Loads messages for a conversation and marks messages as seen
 * if they were sent by the other user.
 */
export async function getConversation(
  currentUid,
  peerUid,
  { limit = 50, before = null } = {},
) {
  if (!currentUid || !peerUid) throw new Error("Missing user UIDs");
  if (currentUid === peerUid) {
    throw new Error("You cannot open a conversation with yourself.");
  }

  void touchLastSeen(currentUid);
  const pageLimit = Math.min(Math.max(Number(limit) || 50, 10), 100);
  const beforeTs =
    before !== null && before !== undefined && Number.isFinite(Number(before))
      ? Number(before)
      : null;

  const chatId = getChatId(currentUid, peerUid);

  // 1) Fetch messages, existing chat metadata, and peer profile in parallel
  const [messagesSnap, chatMetaSnap, peerSnap] = await Promise.all([
    adminRTDB.ref(`messages/${chatId}`).get(),
    adminRTDB.ref(`chats/${currentUid}/${peerUid}`).get(),
    adminRTDB.ref(`users/${peerUid}`).get(),
  ]);
  const rawMessages = messagesSnap.exists() ? messagesSnap.val() : {};

  const allMessages = Object.keys(rawMessages).map((msgId) => {
    const rawMessage = rawMessages[msgId] || {};
    const {
      sharedPost: rawSharedPost,
      media: rawMedia,
      ...message
    } = rawMessage;
    const media = getPublicChatMedia(rawMedia, message.senderId);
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
  });

  // Sort messages chronologically
  allMessages.sort((a, b) => (a.time || 0) - (b.time || 0));

  const filteredMessages =
    beforeTs !== null
      ? allMessages.filter((msg) => (msg.time || 0) < beforeTs)
      : allMessages;
  const hasMore = filteredMessages.length > pageLimit;
  const messages = hasMore
    ? filteredMessages.slice(filteredMessages.length - pageLimit)
    : filteredMessages;

  // 2) Mark unseen messages from peer as seen (only write when needed — never create ghost chats)
  const updates = {};

  for (const msg of messages) {
    if (msg.senderId !== currentUid && !msg.seen) {
      updates[`messages/${chatId}/${msg.id}/seen`] = true;
      msg.seen = true;
    }
  }

  const chatMeta = chatMetaSnap.val();
  if (chatMetaSnap.exists() && Number(chatMeta?.unreadCount) > 0) {
    updates[`chats/${currentUid}/${peerUid}/unreadCount`] = 0;
  }

  if (Object.keys(updates).length > 0) {
    await adminRTDB.ref().update(updates);
  }

  // 3) Peer user details for the header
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

  return {
    chatId,
    peer: peerInfo,
    messages,
    hasMore,
  };
}

/**
 * Sends a message from senderUid to recipientUid.
 * Updates:
 * - messages/{chatId}/{messageId}
 * - chats/{senderUid}/{recipientUid}
 * - chats/{recipientUid}/{senderUid}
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

  const cleanText = typeof text === "string" ? text.trim().slice(0, 200) : "";
  if (!cleanText && !media) {
    throw new Error("Message text cannot be empty.");
  }

  const chatId = getChatId(senderUid, recipientUid);
  const now = Date.now();

  // Load sender & recipient profiles
  const [senderUser, recipientUser] = await Promise.all([
    getUser(senderUid),
    getUser(recipientUid),
  ]);

  if (!recipientUser) {
    throw new Error("Recipient user does not exist.");
  }

  // Verify replied-to message against RTDB so reply quotes cannot be spoofed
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

  // Generate message ID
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
  const lastMessage = cleanText || getMediaPreview(media);
  const notificationRef = adminRTDB.ref(`notifications/${recipientUid}`).push();
  const notificationId = notificationRef.key;
  if (!notificationId) {
    throw new Error("Could not allocate a notification identifier.");
  }

  // Atomically update RTDB
  const atomicUpdates = {
    // 1) The message
    [`messages/${chatId}/${messageId}`]: messagePayload,

    // 2) Sender's chat node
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

    // 3) Recipient's chat node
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

    // 4) Recipient notification; message contents stay private in the chat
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

  return {
    success: true,
    chatId,
    messageId,
    message: {
      id: messageId,
      messageId,
      ...messagePayload,
      ...(media ? { media: getPublicChatMedia(media, senderUid) } : {}),
    },
  };
}
