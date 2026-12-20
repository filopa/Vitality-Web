import "server-only";

import { createHash } from "node:crypto";
import { adminRTDB } from "@/lib/firebase-admin";
import { runRtdbTransaction } from "@/lib/server/rtdb-transaction";

export function getClientIp(request) {
  const vercelIp = request.headers.get("x-vercel-forwarded-for");
  if (vercelIp) {
    const first = vercelIp.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

/**
 * Simple fixed-window RTDB rate limiter.
 * Returns { allowed: boolean, retryAfterSeconds: number }.
 */
export async function checkRateLimit({
  bucket,
  identifier,
  limit,
  windowMs,
  failClosed = false,
}) {
  const key = createHash("sha256")
    .update(`${bucket}:${identifier}`)
    .digest("hex")
    .slice(0, 32);
  const ref = adminRTDB.ref(`rateLimits/${bucket}/${key}`);
  const now = Date.now();
  let retryAfterSeconds = 0;

  try {
    const result = await runRtdbTransaction(ref, (current) => {
      retryAfterSeconds = 0;
      if (!current || typeof current.resetAt !== "number" || current.resetAt <= now) {
        return { count: 1, resetAt: now + windowMs };
      }
      if (Number(current.count) >= limit) {
        retryAfterSeconds = Math.max(
          1,
          Math.ceil((current.resetAt - now) / 1000),
        );
        return;
      }
      return { ...current, count: Number(current.count) + 1 };
    });

    return {
      allowed: result.committed,
      retryAfterSeconds,
    };
  } catch (error) {
    console.error(`Rate limit check failed for ${bucket}:`, error);
    return {
      allowed: !failClosed,
      retryAfterSeconds: failClosed ? Math.ceil(windowMs / 1000) : 0,
    };
  }
}
