import "server-only";

import { adminRTDB } from "@/lib/firebase-admin";
import { syncPublicProfile } from "@/lib/server/public-profiles";

const SAFE_UID = /^[A-Za-z0-9_-]{1,128}$/;

export async function isBlockedBetween(uidA, uidB) {
  if (!SAFE_UID.test(String(uidA ?? "")) || !SAFE_UID.test(String(uidB ?? ""))) {
    return false;
  }
  const [aBlocksB, bBlocksA] = await Promise.all([
    adminRTDB.ref(`blocks/${uidA}/${uidB}`).get(),
    adminRTDB.ref(`blocks/${uidB}/${uidA}`).get(),
  ]);
  return aBlocksB.exists() || bBlocksA.exists();
}

export async function getBlockedUids(uid) {
  if (!SAFE_UID.test(String(uid ?? ""))) return [];
  const snap = await adminRTDB.ref(`blocks/${uid}`).get();
  if (!snap.exists()) return [];
  return Object.entries(snap.val() || {})
    .filter(([, val]) => Boolean(val))
    .map(([targetUid, val]) => ({
      uid: targetUid,
      blockedAt: typeof val === "object" ? val.blockedAt || 0 : 0,
    }))
    .sort((a, b) => (b.blockedAt || 0) - (a.blockedAt || 0));
}

export async function blockUser(uid, targetUid) {
  if (!SAFE_UID.test(uid) || !SAFE_UID.test(targetUid) || uid === targetUid) {
    throw new Error("Invalid user to block.");
  }

  const now = Date.now();
  const updates = {
    [`blocks/${uid}/${targetUid}`]: { blockedAt: now },
    [`following/${uid}/${targetUid}`]: null,
    [`followers/${targetUid}/${uid}`]: null,
    [`publicFollowers/${targetUid}/${uid}`]: null,
    [`following/${targetUid}/${uid}`]: null,
    [`followers/${uid}/${targetUid}`]: null,
    [`publicFollowers/${uid}/${targetUid}`]: null,
  };

  await adminRTDB.ref().update(updates);
  await Promise.all([
    syncPublicProfile(uid).catch(() => {}),
    syncPublicProfile(targetUid).catch(() => {}),
  ]);

  return { targetUid, blockedAt: now };
}

export async function unblockUser(uid, targetUid) {
  if (!SAFE_UID.test(uid) || !SAFE_UID.test(targetUid)) {
    throw new Error("Invalid user to unblock.");
  }
  await adminRTDB.ref(`blocks/${uid}/${targetUid}`).remove();
  return { targetUid };
}
