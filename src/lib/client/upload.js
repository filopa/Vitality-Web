import { authedFetch } from "@/lib/client/api";

export function putToB2({ uploadUrl, headers, file, onProgress, signal }) {
  // XMLHttpRequest (not fetch) because it reports upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    Object.entries(headers).forEach(([name, value]) => {
      xhr.setRequestHeader(name, value);
    });

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error("Upload failed. Please try again."));
    xhr.onerror = () =>
      reject(new Error("Network error during upload. Please try again."));
    xhr.onabort = () =>
      reject(new DOMException("Upload cancelled", "AbortError"));
    if (signal?.aborted) {
      reject(new DOMException("Upload cancelled", "AbortError"));
      return;
    }
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });

    xhr.send(file);
  });
}

async function tusToBunny({ kind, tus, videoId, file, onProgress, signal }) {
  const { Upload } = await import("tus-js-client"); // loaded only when a video is uploaded

  return new Promise((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: tus.endpoint,
      headers: tus.headers,
      metadata: { filetype: file.type },
      fingerprint: async (uploadFile) =>
        JSON.stringify([
          kind === "post-video" ? "vitality-post-video" : `vitality-${kind}`,
          videoId,
          uploadFile.name,
          uploadFile.type,
          uploadFile.size,
          uploadFile.lastModified,
        ]),
      retryDelays: [0, 3000, 5000, 10000, 20000],
      onProgress: (sent, total) =>
        onProgress?.(Math.round((sent / total) * 100)),
      onError: () =>
        reject(new Error("Video upload failed. Please try again.")),
      onSuccess: () => resolve(),
    });

    upload
      .findPreviousUploads()
      .then((previousUploads) => {
        if (signal?.aborted) {
          reject(new DOMException("Upload cancelled", "AbortError"));
          return;
        }
        if (previousUploads.length > 0) {
          upload.resumeFromPreviousUpload(previousUploads[0]);
        }
        upload.start();
      })
      .catch(reject);

    if (signal?.aborted) {
      reject(new DOMException("Upload cancelled", "AbortError"));
      return;
    }
    signal?.addEventListener(
      "abort",
      () => {
        upload.abort(true);
        reject(new DOMException("Upload cancelled", "AbortError"));
      },
      { once: true },
    );
  });
}

/**
 * Uploads straight from the browser. Files never pass through the app server.
 *   images → { provider: "b2",    key, publicUrl }
 *   videos → { provider: "bunny", videoId }
 * Send the upload result to the backend that saves its reference; that route must verify ownership
 * with getOwnedKey for B2 or getOwnedVideoId for Bunny uploads.
 */
export async function uploadToStorage({
  kind,
  file,
  onProgress,
  onUploadPrepared,
  resumeVideoId,
  signal,
}) {
  if (signal?.aborted) {
    throw new DOMException("Upload cancelled", "AbortError");
  }

  const res = await authedFetch("/api/upload/presign", {
    method: "POST",
    signal,
    body: JSON.stringify({
      kind,
      contentType: file.type,
      size: file.size,
      ...(resumeVideoId ? { videoId: resumeVideoId } : {}),
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success)
    throw new Error(json.message ?? "Couldn't start the upload.");

  if (signal?.aborted) {
    throw new DOMException("Upload cancelled", "AbortError");
  }

  const data = json.data;

  if (data.provider === "bunny") {
    onUploadPrepared?.({ provider: "bunny", videoId: data.videoId });
    await tusToBunny({
      kind,
      tus: data.tus,
      videoId: data.videoId,
      file,
      onProgress,
      signal,
    });
    onProgress?.(100);
    return { provider: "bunny", videoId: data.videoId };
  }

  await putToB2({
    uploadUrl: data.uploadUrl,
    headers: data.headers,
    file,
    onProgress,
    signal,
  });
  onProgress?.(100);
  if (data.provider === "b2-private") {
    return { provider: "b2-private", key: data.key };
  }
  return { provider: "b2", key: data.key, publicUrl: data.publicUrl };
}
