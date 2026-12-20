import { NextResponse } from "next/server";
import { authenticate } from "@/lib/server/api";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { isSearchIndexError, searchUsers } from "@/lib/server/user-search";

const respond = (body, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

const fail = (status, code, message) =>
  respond({ success: false, code, message }, status);

/**
 * GET /api/users/search?q=ahmed&limit=10
 */
export async function GET(request) {
  const { decoded, error: authError } = await authenticate(request);
  if (authError) return authError;
  const session = { uid: decoded.uid };

  const rateLimit = await checkRateLimit({
    bucket: "user-search",
    identifier: session.uid,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (!rateLimit.allowed) {
    return fail(
      429,
      "RATE_LIMITED",
      "Too many search requests. Please wait a moment and try again.",
    );
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim().slice(0, 64);

  const rawLimit = Number(searchParams.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 20)
      : 10;
  const includeSelf = searchParams.get("includeSelf") === "true";
  const rawType = (searchParams.get("type") ?? "").trim().toLowerCase();
  const roleFilter =
    rawType === "doctor" || rawType === "doctors"
      ? "doctor"
      : rawType === "member" || rawType === "members" || rawType === "user"
        ? "user"
        : null;

  if (q.length < 2) {
    return respond({
      success: true,
      data: { users: [] },
    });
  }

  try {
    const users = await searchUsers(q, {
      limit,
      excludeUid: includeSelf ? undefined : session.uid,
      roleFilter,
    });

    return respond({
      success: true,
      data: { users },
    });
  } catch (error) {
    console.error("User search failed:", error);
    if (isSearchIndexError(error)) {
      return fail(
        503,
        "SEARCH_INDEX_NOT_READY",
        "Search indexes are not deployed to Firebase yet. Deploy the current database rules and retry.",
      );
    }
    return fail(500, "SEARCH_FAILED", "Search failed. Please try again.");
  }
}
