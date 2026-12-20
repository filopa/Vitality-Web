import "server-only";

import { adminRTDB } from "@/lib/firebase-admin";

export function toPublicProfileRecord(
  uid,
  user,
  followersCount,
  followingCount,
) {
  const isVerifiedDoctor = user.type === "doctor" && user.verified === true;

  return {
    uid,
    name: String(user.name ?? ""),
    username: String(user.username ?? ""),
    avatarURL: String(
      user.urlProfile ||
        user.photoURL ||
        user.avatarURL ||
        user.urlAvatar ||
        "",
    ),
    avatarThumbURL: String(
      user.urlAvatar ||
        user.photoURL ||
        user.avatarURL ||
        user.urlProfile ||
        "",
    ),
    bio: String(user.bio ?? ""),
    country: String(user.country ?? ""),
    specialty: isVerifiedDoctor ? String(user.specialty ?? "") : "",
    type: user.type === "doctor" ? "doctor" : "user",
    verified: isVerifiedDoctor,
    followersCount,
    followingCount,
    showFollowers: user.showFollowers === true,
    createdAt: user.createdAt ?? null,
  };
}

export async function syncPublicProfile(uid) {
  if (!uid) throw new Error("A user ID is required to sync a public profile.");

  const [userSnapshot, followersSnapshot, followingSnapshot] =
    await Promise.all([
      adminRTDB.ref(`users/${uid}`).get(),
      adminRTDB.ref(`followers/${uid}`).get(),
      adminRTDB.ref(`following/${uid}`).get(),
    ]);

  if (!userSnapshot.exists()) {
    await adminRTDB.ref().update({
      [`publicProfiles/${uid}`]: null,
      [`publicFollowers/${uid}`]: null,
    });
    return null;
  }

  const user = userSnapshot.val();
  const followersCount = followersSnapshot.numChildren();
  const followingCount = followingSnapshot.numChildren();
  const publicProfile = toPublicProfileRecord(
    uid,
    user,
    followersCount,
    followingCount,
  );
  const publicFollowers =
    user.showFollowers === true && followersSnapshot.exists()
      ? Object.fromEntries(
          Object.keys(followersSnapshot.val()).map((followerUid) => [
            followerUid,
            true,
          ]),
        )
      : null;

  await adminRTDB.ref().update({
    [`users/${uid}/followersCount`]: followersCount,
    [`users/${uid}/followingCount`]: followingCount,
    [`publicProfiles/${uid}`]: publicProfile,
    [`publicFollowers/${uid}`]: publicFollowers,
  });

  return publicProfile;
}

const SAFE_KEY = /^[A-Za-z0-9_-]{1,128}$/;

export async function getPublicProfileByIdOrUsername(identifier) {
  if (typeof identifier !== "string" || !identifier.trim()) return null;
  const cleanIdentifier = identifier.trim();

  let profileSnapshot = null;
  if (SAFE_KEY.test(cleanIdentifier)) {
    const snap = await adminRTDB
      .ref(`publicProfiles/${cleanIdentifier}`)
      .get();
    if (snap.exists()) profileSnapshot = snap;
  }

  if (!profileSnapshot) {
    const usernameSnapshot = await adminRTDB
      .ref("publicProfiles")
      .orderByChild("username")
      .equalTo(cleanIdentifier.toLowerCase())
      .limitToFirst(1)
      .get();

    if (!usernameSnapshot.exists()) return null;
    const profileUid = Object.keys(usernameSnapshot.val())[0];
    profileSnapshot = await adminRTDB.ref(`publicProfiles/${profileUid}`).get();
  }

  if (!profileSnapshot.exists()) return null;
  const profile = profileSnapshot.val();

  if (profile.showFollowers) {
    const followersSnapshot = await adminRTDB
      .ref(`publicFollowers/${profile.uid}`)
      .get();
    profile.followers = followersSnapshot.val() ?? {};
  }

  return profile;
}

export async function getVerifiedDoctors() {
  const snapshot = await adminRTDB
    .ref("publicProfiles")
    .orderByChild("verified")
    .equalTo(true)
    .get();
  if (!snapshot.exists()) return [];

  return Object.values(snapshot.val())
    .filter(
      (profile) =>
        profile && profile.type === "doctor" && profile.verified === true,
    )
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
}
