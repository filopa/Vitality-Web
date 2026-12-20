import { adminRTDB } from "@/lib/firebase-admin";
import { authenticate, fail, ok } from "@/lib/server/api";
import { syncPostAuthorSnapshots } from "@/lib/server/post-interactions";
import { syncPublicProfile } from "@/lib/server/public-profiles";
import { deleteObject, putPublicObject } from "@/lib/server/storage";
import { getOwnedKey } from "@/lib/server/upload-policy";

const MAX_BYTES = 2 * 1024 * 1024; // the client already shrinks images to ~100 KB

// Don't trust the browser's Content-Type: check the file's real signature.
function detectImageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { type: "image/jpeg", ext: "jpg" };
  }
  if (
    buf.length > 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { type: "image/png", ext: "png" };
  }
  if (
    buf.length > 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { type: "image/webp", ext: "webp" };
  }
  return null;
}

function getAvatarKeys(user, uid) {
  return new Set(
    [user.avatarURL, user.photoURL, user.urlProfile, user.urlAvatar]
      .map((url) => getOwnedKey(url, "profile-photo", uid))
      .filter(Boolean),
  );
}

async function removeOldPhotos(user, uid, retainedUrls = []) {
  const retainedKeys = new Set(
    retainedUrls
      .map((url) => getOwnedKey(url, "profile-photo", uid))
      .filter(Boolean),
  );
  const oldKeys = getAvatarKeys(user, uid);
  for (const key of oldKeys) {
    if (retainedKeys.has(key)) continue;
    try {
      await deleteObject(key);
    } catch (err) {
      console.error("Old avatar cleanup failed:", err);
    }
  }
}

async function loadUser(uid) {
  const ref = adminRTDB.ref(`users/${uid}`);
  const snap = await ref.get();
  return { ref, user: snap.exists() ? snap.val() : null };
}

export async function POST(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let file;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid upload.");
  }
  if (
    !file ||
    typeof file === "string" ||
    typeof file.arrayBuffer !== "function"
  ) {
    return fail(400, "NO_FILE", "Choose an image to upload.");
  }
  if (file.size > MAX_BYTES)
    return fail(413, "FILE_TOO_LARGE", "Image must be 2 MB or smaller.");

  const buffer = Buffer.from(await file.arrayBuffer());
  const image = detectImageType(buffer);
  if (!image)
    return fail(415, "UNSUPPORTED_TYPE", "Use a JPG, PNG, or WebP image.");

  const { ref, user } = await loadUser(decoded.uid);
  if (!user) return fail(404, "PROFILE_NOT_FOUND", "Profile not found.");

  try {
    const photoURL = await putPublicObject(
      `avatars/${decoded.uid}/${Date.now()}.${image.ext}`,
      buffer,
      image.type,
    );
    await ref.update({
      avatarURL: photoURL,
      photoURL,
      urlProfile: photoURL,
      urlAvatar: photoURL,
      updatedAt: new Date().toISOString(),
    });
    await syncPublicProfile(decoded.uid);
    await syncPostAuthorSnapshots(decoded.uid, {
      ...user,
      avatarURL: photoURL,
      photoURL,
      urlProfile: photoURL,
      urlAvatar: photoURL,
    });
    await removeOldPhotos(user, decoded.uid, [photoURL]);
    return ok({ avatarURL: photoURL, photoURL });
  } catch (err) {
    console.error("Avatar upload failed:", err);
    return fail(
      500,
      "UPLOAD_FAILED",
      "Couldn't upload your photo. Please try again.",
    );
  }
}

export async function PATCH(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "BAD_REQUEST", "Invalid request body.");
  }
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(
      (field) => !["avatarURL", "photoURL"].includes(field),
    )
  ) {
    return fail(400, "BAD_REQUEST", "Provide the uploaded profile photo URLs.");
  }

  const avatarURL = typeof body.avatarURL === "string" ? body.avatarURL : "";
  const photoURL = typeof body.photoURL === "string" ? body.photoURL : "";
  if (
    !getOwnedKey(avatarURL, "profile-photo", decoded.uid) ||
    !getOwnedKey(photoURL, "profile-photo", decoded.uid)
  ) {
    return fail(
      403,
      "UPLOAD_NOT_OWNED",
      "Those profile photo uploads do not belong to this account.",
    );
  }

  const { ref, user } = await loadUser(decoded.uid);
  if (!user) return fail(404, "PROFILE_NOT_FOUND", "Profile not found.");

  try {
    await ref.update({
      avatarURL,
      photoURL,
      urlProfile: avatarURL,
      urlAvatar: photoURL,
      updatedAt: new Date().toISOString(),
    });
    await syncPublicProfile(decoded.uid);
    await syncPostAuthorSnapshots(decoded.uid, {
      ...user,
      avatarURL,
      photoURL,
      urlProfile: avatarURL,
      urlAvatar: photoURL,
    });
    await removeOldPhotos(user, decoded.uid, [avatarURL, photoURL]);
    return ok({ avatarURL, photoURL });
  } catch (err) {
    console.error("Avatar update failed:", err);
    return fail(
      500,
      "SAVE_FAILED",
      "Couldn't save your profile photo. Please try again.",
    );
  }
}

export async function DELETE(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const { ref, user } = await loadUser(decoded.uid);
  if (!user) return fail(404, "PROFILE_NOT_FOUND", "Profile not found.");

  try {
    await ref.update({
      avatarURL: "",
      photoURL: "",
      urlProfile: "",
      urlAvatar: "",
      updatedAt: new Date().toISOString(),
    });
    await syncPublicProfile(decoded.uid);
    await syncPostAuthorSnapshots(decoded.uid, {
      ...user,
      avatarURL: "",
      photoURL: "",
      urlProfile: "",
      urlAvatar: "",
    });
    await removeOldPhotos(user, decoded.uid);
    return ok({ photoURL: "" });
  } catch (err) {
    console.error("Avatar removal failed:", err);
    return fail(
      500,
      "REMOVE_FAILED",
      "Couldn't remove your photo. Please try again.",
    );
  }
}
