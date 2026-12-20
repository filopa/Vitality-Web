import {
  adminAuth,
  adminRTDB,
  adminStorage,
  firebaseStorageBucket,
} from "@/lib/firebase-admin";
import { isBlockedBetween } from "@/lib/server/blocks";
import { deleteBunnyVideo } from "@/lib/server/bunny";
import { syncPublicProfile } from "@/lib/server/public-profiles";
import {
  deleteObject,
  deletePrivateObjectsByPrefix,
  keyFromPublicUrl,
} from "@/lib/server/storage";
import { buildSearchFields } from "@/lib/server/user-search";

const SAFE_UID = /^[A-Za-z0-9_-]{1,128}$/;
const userRef = (uid) => adminRTDB.ref(`users/${uid}`);

export async function getUser(uid) {
  if (typeof uid !== "string" || !SAFE_UID.test(uid)) return null;
  const snap = await userRef(uid).get();
  if (!snap.exists()) return null;
  const user = { uid, ...snap.val() };

  // If real createdAt is missing in RTDB, retrieve real creation time from Firebase Auth
  if (!user.createdAt && uid) {
    try {
      const authUser = await adminAuth.getUser(uid);
      if (authUser?.metadata?.creationTime) {
        user.createdAt = authUser.metadata.creationTime;
        userRef(uid)
          .update({ createdAt: user.createdAt })
          .catch((error) =>
            console.error(
              "Could not persist the account creation date:",
              error,
            ),
          );
      }
    } catch (error) {
      console.error("Could not retrieve account creation date:", error);
    }
  }

  // Load family node from family/${uid}
  try {
    const familySnap = await adminRTDB.ref(`family/${uid}`).get();
    if (familySnap.exists()) {
      user.family = familySnap.val();
    } else if (!user.family) {
      user.family = {};
    }
  } catch (err) {
    console.error("Failed to fetch user family:", err);
    if (!user.family) user.family = {};
  }

  // Load followers count from followers/${uid}
  try {
    const followersSnap = await adminRTDB.ref(`followers/${uid}`).get();
    if (followersSnap.exists()) {
      const val = followersSnap.val();
      user.followersCount = Object.keys(val).length;
      user.followers = val; // map of { [followerUid]: timestamp }
    } else {
      user.followersCount = 0;
      user.followers = {};
    }
  } catch (err) {
    console.error("Failed to fetch followers:", err);
    user.followersCount = 0;
    user.followers = {};
  }

  // Load following count from following/${uid}
  try {
    const followingSnap = await adminRTDB.ref(`following/${uid}`).get();
    if (followingSnap.exists()) {
      const val = followingSnap.val();
      user.followingCount = Object.keys(val).length;
      user.following = val; // map of { [followedUid]: timestamp }
    } else {
      user.followingCount = 0;
      user.following = {};
    }
  } catch (err) {
    console.error("Failed to fetch following:", err);
    user.followingCount = 0;
    user.following = {};
  }

  return user;
}

/**
 * Follow a user.
 * Writes timestamp to:
 *   following/{uidA}/{uidB}
 *   followers/{uidB}/{uidA}
 */
export async function followUser(uidA, uidB) {
  if (!SAFE_UID.test(String(uidA ?? "")) || !SAFE_UID.test(String(uidB ?? ""))) {
    throw new Error("Invalid UID.");
  }
  if (uidA === uidB) throw new Error("You cannot follow yourself.");

  const targetUser = await getUser(uidB);
  if (!targetUser) throw new Error("Target user not found.");

  const now = Date.now();
  await adminRTDB.ref().update({
    [`following/${uidA}/${uidB}`]: now,
    [`followers/${uidB}/${uidA}`]: now,
  });
  await Promise.all([syncPublicProfile(uidA), syncPublicProfile(uidB)]);
}

/**
 * Unfollow a user.
 * Removes from:
 *   following/{uidA}/{uidB}
 *   followers/{uidB}/{uidA}
 */
export async function unfollowUser(uidA, uidB) {
  if (!SAFE_UID.test(String(uidA ?? "")) || !SAFE_UID.test(String(uidB ?? ""))) {
    throw new Error("Invalid UID.");
  }

  await adminRTDB.ref().update({
    [`following/${uidA}/${uidB}`]: null,
    [`followers/${uidB}/${uidA}`]: null,
  });
  await Promise.all([syncPublicProfile(uidA), syncPublicProfile(uidB)]);
}

/**
 * Returns the list of users that uidA is following,
 * enriched with their name, username, type, and photo.
 */
export async function getFollowing(uid) {
  const snap = await adminRTDB.ref(`following/${uid}`).get();
  if (!snap.exists()) return [];

  const followingMap = snap.val(); // { [targetUid]: timestamp }
  const uids = Object.keys(followingMap);

  const users = await Promise.all(
    uids.map(async (targetUid) => {
      try {
        const userSnap = await adminRTDB.ref(`users/${targetUid}`).get();
        if (!userSnap.exists()) return null;
        const u = userSnap.val();
        return {
          uid: targetUid,
          name: u.name || u.username || "Vitality User",
          username: u.username || "",
          type: u.type || "user",
          verified: u.type === "doctor" && u.verified === true,
          specialty: u.specialty || null,
          photo:
            u.urlProfile || u.photoURL || u.avatarURL || u.urlAvatar || "",
          followedAt: followingMap[targetUid],
        };
      } catch {
        return null;
      }
    }),
  );

  return users.filter(Boolean);
}

/** Looks up user by either their Firebase UID or their unique username. */
export async function getUserByIdOrUsername(identifier) {
  if (!identifier || typeof identifier !== "string") return null;
  const cleanId = identifier.trim();

  // 1) Check direct lookup by UID (only when valid RTDB key)
  if (SAFE_UID.test(cleanId)) {
    const directUser = await getUser(cleanId);
    if (directUser) return directUser;
  }

  // 2) Query by lowercase username
  try {
    const usernameSnap = await adminRTDB
      .ref("users")
      .orderByChild("username")
      .equalTo(cleanId.toLowerCase())
      .limitToFirst(1)
      .get();

    if (usernameSnap.exists()) {
      const val = usernameSnap.val();
      const uid = Object.keys(val)[0];
      return await getUser(uid);
    }
  } catch (err) {
    console.error("Lookup by username failed:", err);
  }

  return null;
}

// Add ".indexOn": ["username"] under "users" in your database rules for fast queries.
export async function isUsernameTaken(username, uid) {
  const snap = await adminRTDB
    .ref("users")
    .orderByChild("username")
    .equalTo(username)
    .limitToFirst(2)
    .get();

  if (!snap.exists()) return false;
  return Object.keys(snap.val()).some((key) => key !== uid);
}

/** Creates the profile if it doesn't exist yet (e.g. Google sign-in that never finished signup). */
export async function saveProfile(decoded, profile) {
  const userReference = userRef(decoded.uid);
  const existingSnap = await userReference.get();
  const existing = existingSnap.exists() ? existingSnap.val() : null;
  const now = new Date().toISOString();

  await userReference.update({
    ...profile,
    email: existing?.email ?? decoded.email ?? "",
    photoURL: existing?.photoURL ?? decoded.picture ?? "",
    avatarURL: existing?.photoURL ?? decoded.picture ?? "",
    showFollowers: existing?.showFollowers === true,
    requestedType:
      profile.requestedType ??
      existing?.requestedType ??
      decoded.requestedType ??
      "user",
    type: existing?.type ?? "user",
    termsAcceptedAt: now,
    updatedAt: now,
    ...(existing ? {} : { createdAt: now }),
    ...buildSearchFields({
      ...existing,
      ...profile,
      email: existing?.email ?? decoded.email ?? "",
    }),
  });

  const updatedSnap = await userReference.get();
  const updatedUser = updatedSnap.val();
  await syncPublicProfile(decoded.uid);
  return updatedUser;
}

/** Updates allowed user profile fields while preserving protected account data. */
export async function updateUserProfile(uid, updates) {
  const userReference = userRef(uid);
  const existingSnap = await userReference.get();
  if (!existingSnap.exists()) {
    throw new Error("User not found");
  }

  const existingUser = existingSnap.val();
  const allowedFields = new Set([
    "username",
    "name",
    "phone",
    "country",
    "gender",
    "birthday",
    "bio",
    "showFollowers",
    "vitals",
    "emergencyContact",
  ]);
  const cleanUpdates = Object.fromEntries(
    Object.entries(updates).filter(([field]) => allowedFields.has(field)),
  );
  if (cleanUpdates.vitals) {
    cleanUpdates.vitals = {
      ...cleanUpdates.vitals,
      lastSynced: new Date().toISOString(),
    };
  }

  const now = Date.now();
  const payload = {
    ...cleanUpdates,
    ...buildSearchFields({ ...existingUser, ...cleanUpdates }),
    lastSeen: now,
    updatedAt: new Date().toISOString(),
  };

  await userReference.update(payload);

  const updatedUser = await getUser(uid);
  await syncPublicProfile(uid);
  return updatedUser;
}

export async function deleteUserData(uid) {
  if (!SAFE_UID.test(String(uid ?? ""))) {
    throw new Error("Invalid user ID.");
  }

  const [
    userSnapshot,
    followersSnapshot,
    followingSnapshot,
    familySnapshot,
    pushSubscriptionsSnapshot,
    postsSnapshot,
    archivedPostsSnapshot,
    recordsSnapshot,
  ] = await Promise.all([
    adminRTDB.ref(`users/${uid}`).get(),
    adminRTDB.ref(`followers/${uid}`).get(),
    adminRTDB.ref(`following/${uid}`).get(),
    adminRTDB.ref(`family/${uid}`).get(),
    adminRTDB
      .ref("callPushSubscriptions")
      .orderByChild("uid")
      .equalTo(uid)
      .get(),
    adminRTDB.ref(`posts/${uid}`).get(),
    adminRTDB.ref(`archivedPosts/${uid}`).get(),
    adminRTDB.ref(`medicalRecords/${uid}`).get(),
  ]);

  const userVal = userSnapshot.val() ?? {};
  const pushSubscriptionIds = Object.keys(
    pushSubscriptionsSnapshot.val() ?? {},
  );
  const followerUids = Object.keys(followersSnapshot.val() ?? {});
  const followingUids = Object.keys(followingSnapshot.val() ?? {});
  const familyUids = Object.keys(familySnapshot.val() ?? {});

  // 1) Clean up legacy Firebase Storage files if configured
  if (firebaseStorageBucket) {
    try {
      const bucket = adminStorage.bucket(firebaseStorageBucket);
      const verificationPrefixes = [
        `doctor-verification/${uid}/`,
        `doctor-verification-staging/${uid}/`,
      ];
      const verificationFiles = await Promise.all(
        verificationPrefixes.map(async (prefix) => {
          const [files] = await bucket.getFiles({ prefix });
          return files;
        }),
      );
      await Promise.all(
        verificationFiles
          .flat()
          .map((file) => file.delete({ ignoreNotFound: true })),
      );
    } catch (storageError) {
      console.error("Legacy Firebase Storage cleanup warning:", storageError);
    }
  }

  // 2) Clean up private Backblaze B2 objects (doctor docs, achievements, medical records)
  await Promise.all(
    [
      `doctor-verification/${uid}/`,
      `doctor-verification-staging/${uid}/`,
      `doctor-achievements/${uid}/`,
      `doctor-achievements-staging/${uid}/`,
      `medical-records/${uid}/`,
    ].map((prefix) =>
      deletePrivateObjectsByPrefix(prefix).catch((err) =>
        console.error(`Private B2 cleanup failed for ${prefix}:`, err),
      ),
    ),
  );

  // 3) Clean up public B2 objects (avatars, post images, legacy public medical records) and Bunny videos
  const publicKeysToDelete = new Set();
  const bunnyVideosToDelete = new Set();
  for (const avatarField of [
    userVal.avatarURL,
    userVal.photoURL,
    userVal.urlProfile,
    userVal.urlAvatar,
  ]) {
    const key = keyFromPublicUrl(avatarField);
    if (key?.startsWith(`avatars/${uid}/`)) publicKeysToDelete.add(key);
  }

  const allPosts = [
    ...Object.entries(postsSnapshot.val() ?? {}),
    ...Object.entries(archivedPostsSnapshot.val() ?? {}),
  ];
  const feedPostIds = [];
  for (const [, post] of allPosts) {
    if (post?.feedPostId && SAFE_UID.test(post.feedPostId)) {
      feedPostIds.push(post.feedPostId);
    }
    if (post?.media?.provider === "bunny" && post.media.videoId) {
      bunnyVideosToDelete.add(post.media.videoId);
    } else if (post?.media?.provider === "b2") {
      const key = keyFromPublicUrl(post.media.publicUrl);
      if (key?.startsWith(`posts/images/${uid}/`)) publicKeysToDelete.add(key);
    }
  }

  for (const record of Object.values(recordsSnapshot.val() ?? {})) {
    if (record?.media?.provider === "b2" && record.media.publicUrl) {
      const key = keyFromPublicUrl(record.media.publicUrl);
      if (key?.startsWith(`medical-records/${uid}/`)) {
        publicKeysToDelete.add(key);
      }
    }
  }

  await Promise.all([
    deletePrivateObjectsByPrefix(`chat-media/${uid}/`).catch((err) =>
      console.error(`Private chat-media cleanup failed for ${uid}:`, err),
    ),
    ...[...publicKeysToDelete].map((key) =>
      deleteObject(key).catch((err) =>
        console.error(`Public B2 cleanup failed for ${key}:`, err),
      ),
    ),
    ...[...bunnyVideosToDelete].map((videoId) =>
      deleteBunnyVideo(videoId).catch((err) =>
        console.error(`Bunny video cleanup failed for ${videoId}:`, err),
      ),
    ),
  ]);

  // 4) Clean up RTDB records
  const chatsSnap = await adminRTDB.ref(`chats/${uid}`).get();
  const chatPeerUids = chatsSnap.exists()
    ? Object.keys(chatsSnap.val() || {}).filter((peerUid) =>
        SAFE_UID.test(peerUid),
      )
    : [];
  const doctorGrantsSnap = await adminRTDB
    .ref(`doctorRecordGrants/${uid}`)
    .get();
  const grantedPatientUids = doctorGrantsSnap.exists()
    ? Object.keys(doctorGrantsSnap.val() || {}).filter((patientUid) =>
        SAFE_UID.test(patientUid),
      )
    : [];

  const updates = {
    [`users/${uid}`]: null,
    [`publicProfiles/${uid}`]: null,
    [`publicFollowers/${uid}`]: null,
    [`followers/${uid}`]: null,
    [`following/${uid}`]: null,
    [`family/${uid}`]: null,
    [`blocks/${uid}`]: null,
    [`chats/${uid}`]: null,
    [`userCalls/${uid}`]: null,
    [`callStartLimits/${uid}`]: null,
    [`callStartLocks/${uid}`]: null,
    [`doctorCertificates/${uid}`]: null,
    [`doctorAchievements/${uid}`]: null,
    [`doctorApplications/${uid}`]: null,
    [`doctorRecordGrants/${uid}`]: null,
    [`medicalRecords/${uid}`]: null,
    [`recordAccess/${uid}`]: null,
    [`recordAccessLogs/${uid}`]: null,
    [`posts/${uid}`]: null,
    [`archivedPosts/${uid}`]: null,
    [`moderatedPosts/${uid}`]: null,
    [`postComments/${uid}`]: null,
    [`postCommentReplies/${uid}`]: null,
    [`postCommentEngagement/${uid}`]: null,
    [`notifications/${uid}`]: null,
  };

  for (const peerUid of chatPeerUids) {
    updates[`chats/${peerUid}/${uid}`] = null;
  }
  for (const patientUid of grantedPatientUids) {
    updates[`recordAccess/${patientUid}/${uid}`] = null;
  }

  for (const feedPostId of feedPostIds) {
    updates[`feedPosts/${feedPostId}`] = null;
  }
  for (const videoId of bunnyVideosToDelete) {
    if (SAFE_UID.test(videoId)) updates[`uploads/bunny/${videoId}`] = null;
  }
  for (const subscriptionId of pushSubscriptionIds) {
    updates[`callPushSubscriptions/${subscriptionId}`] = null;
  }
  for (const followerUid of followerUids) {
    updates[`following/${followerUid}/${uid}`] = null;
  }
  for (const followingUid of followingUids) {
    updates[`followers/${followingUid}/${uid}`] = null;
    updates[`publicFollowers/${followingUid}/${uid}`] = null;
  }
  for (const familyUid of familyUids) {
    updates[`family/${familyUid}/${uid}`] = null;
    updates[`users/${familyUid}/family/${uid}`] = null;
  }

  await adminRTDB.ref().update(updates);
  await Promise.all(
    [...new Set([...followerUids, ...followingUids])].map((relatedUid) =>
      syncPublicProfile(relatedUid),
    ),
  );
}

export const RECIPROCAL_RELATIONSHIPS = {
  parent: "child",
  child: "parent",
  sibling: "sibling",
  spouse: "spouse",
  grandparent: "grandchild",
  grandchild: "grandparent",
};

export async function addFamilyMember(uidA, targetUsername, relationshipType) {
  if (!uidA || !targetUsername || !relationshipType) {
    throw new Error("Missing required fields (username, type).");
  }

  const cleanType = String(relationshipType).trim().toLowerCase();
  if (!RECIPROCAL_RELATIONSHIPS[cleanType]) {
    throw new Error(
      `Invalid relationship type. Allowed: ${Object.keys(
        RECIPROCAL_RELATIONSHIPS,
      ).join(", ")}`,
    );
  }

  const cleanUsername = String(targetUsername)
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
  const userB = await getUserByIdOrUsername(cleanUsername);
  if (!userB || !userB.uid) {
    throw new Error(`User with username "@${cleanUsername}" was not found.`);
  }

  if (userB.uid === uidA) {
    throw new Error("You cannot add yourself as a family member.");
  }

  if (await isBlockedBetween(uidA, userB.uid)) {
    throw new Error("You cannot link this user as a family member.");
  }

  const userA = await getUser(uidA);
  if (!userA) {
    throw new Error("Current user not found.");
  }

  const existingSnap = await adminRTDB
    .ref(`family/${uidA}/${userB.uid}`)
    .get();
  if (existingSnap.exists() && existingSnap.val()?.accepted === true) {
    throw new Error("This user is already linked in your family.");
  }

  const now = Date.now();
  const reciprocalType = RECIPROCAL_RELATIONSHIPS[cleanType];

  const recordForA = {
    id: userB.uid,
    username: userB.username || cleanUsername,
    name: userB.name || userB.username || "Family Member",
    type: cleanType,
    status: "pending",
    accepted: false,
    initiatedBy: uidA,
    createdAt: now,
  };

  const recordForB = {
    id: userA.uid,
    username: userA.username || "",
    name: userA.name || userA.username || "Family Member",
    type: reciprocalType,
    status: "pending",
    accepted: false,
    initiatedBy: uidA,
    createdAt: now,
  };

  const notifRef = adminRTDB.ref(`notifications/${userB.uid}`).push();
  const senderName = userA.name || userA.username || "A Vitality member";
  const updates = {
    [`family/${uidA}/${userB.uid}`]: recordForA,
    [`family/${userB.uid}/${uidA}`]: recordForB,
    [`users/${uidA}/family/${userB.uid}`]: recordForA,
    [`users/${userB.uid}/family/${uidA}`]: recordForB,
  };
  if (notifRef.key) {
    updates[`notifications/${userB.uid}/${notifRef.key}`] = {
      id: notifRef.key,
      type: "familyLink",
      from: uidA,
      requesterUid: uidA,
      relationship: reciprocalType,
      title: "Family link request",
      message: `${senderName} wants to link with you as family (${reciprocalType}).`,
      createdAt: now,
      read: false,
    };
  }

  await adminRTDB.ref().update(updates);

  const updatedSnap = await adminRTDB.ref(`family/${uidA}`).get();
  return updatedSnap.exists() ? updatedSnap.val() : {};
}

export async function respondToFamilyRequest(uid, requesterUid, action) {
  if (
    !SAFE_UID.test(String(uid ?? "")) ||
    !SAFE_UID.test(String(requesterUid ?? ""))
  ) {
    throw new Error("Invalid IDs for family request.");
  }
  if (!["accept", "decline"].includes(action)) {
    throw new Error("Action must be accept or decline.");
  }

  const [mySnap, theirSnap] = await Promise.all([
    adminRTDB.ref(`family/${uid}/${requesterUid}`).get(),
    adminRTDB.ref(`family/${requesterUid}/${uid}`).get(),
  ]);

  if (!mySnap.exists() || !theirSnap.exists()) {
    throw new Error("Family request was not found.");
  }
  const myEntry = mySnap.val();
  const theirEntry = theirSnap.val();
  if (myEntry.initiatedBy === uid) {
    throw new Error("Only the invited member can respond to this request.");
  }

  if (action === "decline") {
    return removeFamilyMember(uid, requesterUid);
  }

  const now = Date.now();
  const nextMy = {
    ...myEntry,
    status: "accepted",
    accepted: true,
    acceptedAt: now,
  };
  const nextTheir = {
    ...theirEntry,
    status: "accepted",
    accepted: true,
    acceptedAt: now,
  };

  const actor = await getUser(uid);
  const actorName = actor?.name || actor?.username || "A Vitality member";
  const notifRef = adminRTDB.ref(`notifications/${requesterUid}`).push();
  const updates = {
    [`family/${uid}/${requesterUid}`]: nextMy,
    [`family/${requesterUid}/${uid}`]: nextTheir,
    [`users/${uid}/family/${requesterUid}`]: nextMy,
    [`users/${requesterUid}/family/${uid}`]: nextTheir,
  };
  if (notifRef.key) {
    updates[`notifications/${requesterUid}/${notifRef.key}`] = {
      id: notifRef.key,
      type: "familyLink",
      from: uid,
      title: "Family request accepted",
      message: `${actorName} accepted your family link request.`,
      createdAt: now,
      read: false,
    };
  }

  await adminRTDB.ref().update(updates);
  const updatedSnap = await adminRTDB.ref(`family/${uid}`).get();
  return updatedSnap.exists() ? updatedSnap.val() : {};
}

export async function removeFamilyMember(uidA, uidB) {
  if (!SAFE_UID.test(String(uidA ?? "")) || !SAFE_UID.test(String(uidB ?? ""))) {
    throw new Error("Invalid IDs for family member removal.");
  }

  await adminRTDB.ref().update({
    [`family/${uidA}/${uidB}`]: null,
    [`family/${uidB}/${uidA}`]: null,
    [`users/${uidA}/family/${uidB}`]: null,
    [`users/${uidB}/family/${uidA}`]: null,
  });

  const updatedSnap = await adminRTDB.ref(`family/${uidA}`).get();
  return updatedSnap.exists() ? updatedSnap.val() : {};
}
