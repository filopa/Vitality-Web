import { createBunnyUpload, deleteBunnyVideo } from "./bunny";
import { createPresignedPut, createPrivatePresignedPut } from "./storage";
import { buildObjectKey } from "./upload-policy";
import { registerVideoUpload } from "./upload-registry";

/**
 * Returns what the browser needs to upload:
 *   B2:         { provider: "b2", method: "PUT", uploadUrl, headers, key, publicUrl, expiresIn }
 *   B2 Private: { provider: "b2-private", method: "PUT", uploadUrl, headers, key, expiresIn }
 *   Bunny:      { provider: "bunny", videoId, tus: { endpoint, headers }, expiresIn }
 */
export async function createUpload({ kind, rule, uid, contentType, size }) {
  if (rule.provider === "bunny") {
    const upload = await createBunnyUpload({ title: `${uid}-${Date.now()}` });
    try {
      await registerVideoUpload(upload.videoId, uid);
    } catch (error) {
      try {
        await deleteBunnyVideo(upload.videoId);
      } catch (cleanupError) {
        console.error(
          "Could not clean up an unregistered Bunny upload:",
          cleanupError,
        );
      }
      throw error;
    }
    return upload;
  }

  const key = buildObjectKey(kind, uid, contentType);
  if (rule.provider === "b2-private") {
    const upload = await createPrivatePresignedPut({ key, contentType, size });
    return { provider: "b2-private", method: "PUT", key, ...upload };
  }

  const upload = await createPresignedPut({ key, contentType, size });
  return { provider: "b2", method: "PUT", key, ...upload };
}
