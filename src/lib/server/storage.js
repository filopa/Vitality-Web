import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/*
 Env vars (server only):
   B2_S3_ENDPOINT      e.g. https://s3.us-west-004.backblazeb2.com
   B2_REGION           e.g. us-west-004
   B2_KEY_ID / B2_APP_KEY
   B2_BUCKET           e.g. Video-Dolphin
   B2_PUBLIC_BASE_URL  e.g. https://f003.backblazeb2.com/file/Video-Dolphin   (no trailing slash)
   B2_PRIVATE_BUCKET
   B2_PRIVATE_KEY_ID / B2_PRIVATE_APP_KEY
*/

export const UPLOAD_URL_TTL_SECONDS = 300;
export const PRIVATE_UPLOAD_URL_TTL_SECONDS = 300;
export const PRIVATE_DOWNLOAD_URL_TTL_SECONDS = 60;

let client;
let privateClient;

const VALID_REGION = /^[a-z0-9-]+$/;

function resolveB2Region() {
  const configured = (process.env.B2_REGION ?? "").trim();
  if (configured && VALID_REGION.test(configured)) {
    return configured;
  }
  const endpoint = (process.env.B2_S3_ENDPOINT ?? "").trim();
  const match = /s3\.([a-z0-9-]+)\.backblazeb2\.com/i.exec(endpoint);
  if (match?.[1]) {
    return match[1].toLowerCase();
  }
  return configured;
}

function createClient(accessKeyId, secretAccessKey) {
  return new S3Client({
    endpoint: process.env.B2_S3_ENDPOINT,
    region: resolveB2Region(),
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    // Newer AWS SDK versions add checksum parameters that Backblaze B2 rejects.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

function getClient() {
  client ??= createClient(process.env.B2_KEY_ID, process.env.B2_APP_KEY);
  return client;
}

function getPrivateClient() {
  const bucket = process.env.B2_PRIVATE_BUCKET;
  const keyId = process.env.B2_PRIVATE_KEY_ID;
  const appKey = process.env.B2_PRIVATE_APP_KEY;
  if (!bucket || !keyId || !appKey) {
    throw new Error(
      "Private B2 storage requires B2_PRIVATE_BUCKET, B2_PRIVATE_KEY_ID, and B2_PRIVATE_APP_KEY.",
    );
  }
  if (bucket === process.env.B2_BUCKET) {
    throw new Error(
      "Private B2 documents must use a bucket separate from the public media bucket.",
    );
  }
  privateClient ??= createClient(keyId, appKey);
  return privateClient;
}

export function isPrivateB2Configured() {
  return Boolean(
    process.env.B2_S3_ENDPOINT &&
      resolveB2Region() &&
      process.env.B2_PRIVATE_BUCKET &&
      process.env.B2_PRIVATE_BUCKET !== process.env.B2_BUCKET &&
      process.env.B2_PRIVATE_KEY_ID &&
      process.env.B2_PRIVATE_APP_KEY,
  );
}

const publicBase = () =>
  (process.env.B2_PUBLIC_BASE_URL ?? "").replace(/\/$/, "");

/**
 * Presigned PUT URL: the browser uploads straight to B2.
 * Content-Type and Content-Length are part of the signature, so the browser can only
 * upload a file of exactly the declared type and size.
 */
export async function createPresignedPut({
  key,
  contentType,
  size,
  expiresIn = UPLOAD_URL_TTL_SECONDS,
}) {
  const command = new PutObjectCommand({
    Bucket: process.env.B2_BUCKET,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
  });

  const uploadUrl = await getSignedUrl(getClient(), command, {
    expiresIn,
    signableHeaders: new Set(["content-type", "content-length"]),
  });

  return {
    uploadUrl,
    headers: { "Content-Type": contentType },
    publicUrl: `${publicBase()}/${key}`,
    expiresIn,
  };
}

export async function createPrivatePresignedPut({
  key,
  contentType,
  size,
  expiresIn = PRIVATE_UPLOAD_URL_TTL_SECONDS,
}) {
  const command = new PutObjectCommand({
    Bucket: process.env.B2_PRIVATE_BUCKET,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
  });
  const uploadUrl = await getSignedUrl(getPrivateClient(), command, {
    expiresIn,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
  return {
    uploadUrl,
    headers: { "Content-Type": contentType },
    expiresIn,
  };
}

export async function createPrivatePresignedGet({
  key,
  expiresIn = PRIVATE_DOWNLOAD_URL_TTL_SECONDS,
  contentType,
}) {
  const command = new GetObjectCommand({
    Bucket: process.env.B2_PRIVATE_BUCKET,
    Key: key,
    ResponseCacheControl: "private, no-store",
    ...(contentType ? { ResponseContentType: contentType } : {}),
  });
  const downloadUrl = await getSignedUrl(getPrivateClient(), command, {
    expiresIn,
  });
  return { downloadUrl, expiresIn };
}

export async function getPrivateObjectMetadata(key) {
  return getPrivateClient().send(
    new HeadObjectCommand({
      Bucket: process.env.B2_PRIVATE_BUCKET,
      Key: key,
    }),
  );
}

export async function getPrivateObjectPrefix(key, length = 16) {
  const result = await getPrivateClient().send(
    new GetObjectCommand({
      Bucket: process.env.B2_PRIVATE_BUCKET,
      Key: key,
      Range: `bytes=0-${length - 1}`,
    }),
  );
  if (!result.Body) throw new Error("Private B2 object returned no content.");
  return Buffer.from(await result.Body.transformToByteArray());
}

export async function copyPrivateObject(
  sourceKey,
  targetKey,
  metadata = {},
  contentType,
) {
  const bucket = process.env.B2_PRIVATE_BUCKET;
  let resolvedContentType = contentType;
  if (!resolvedContentType) {
    try {
      const head = await getPrivateObjectMetadata(sourceKey);
      resolvedContentType = head.ContentType;
    } catch {
      resolvedContentType = undefined;
    }
  }
  return getPrivateClient().send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: targetKey,
      CopySource: `${bucket}/${sourceKey}`,
      MetadataDirective: "REPLACE",
      CacheControl: "private, no-store",
      ...(resolvedContentType ? { ContentType: resolvedContentType } : {}),
      Metadata: metadata,
    }),
  );
}

/** Server-side upload (kept for routes that upload through the backend). Browser uploads should use createPresignedPut. */
export async function putPublicObject(key, body, contentType) {
  await getClient().send(
    new PutObjectCommand({
      Bucket: process.env.B2_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
  return `${publicBase()}/${key}`;
}

/** Returns the storage key for URLs that live in OUR bucket, otherwise null (e.g. Google photos). */
export function keyFromPublicUrl(url) {
  const base = `${publicBase()}/`;
  return typeof url === "string" && base.length > 1 && url.startsWith(base)
    ? url.slice(base.length)
    : null;
}

export async function deleteObject(key) {
  await getClient().send(
    new DeleteObjectCommand({ Bucket: process.env.B2_BUCKET, Key: key }),
  );
}

export async function deletePrivateObject(key) {
  await getPrivateClient().send(
    new DeleteObjectCommand({
      Bucket: process.env.B2_PRIVATE_BUCKET,
      Key: key,
    }),
  );
}

export async function deletePrivateObjectsByPrefix(prefix) {
  if (!isPrivateB2Configured() || !prefix) return;
  const bucket = process.env.B2_PRIVATE_BUCKET;
  const s3 = getPrivateClient();
  let continuationToken;
  do {
    const listed = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
      }),
    );
    const keys = (listed.Contents ?? [])
      .map((item) => item.Key)
      .filter(Boolean);
    await Promise.all(
      keys.map((key) =>
        s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
      ),
    );
    continuationToken = listed.IsTruncated
      ? listed.NextContinuationToken
      : undefined;
  } while (continuationToken);
}
