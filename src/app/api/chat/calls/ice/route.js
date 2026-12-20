import { createHmac } from "node:crypto";
import { authenticate, fail, ok } from "@/lib/server/api";

const DEFAULT_STUN_URLS = [
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302",
];

async function getCloudflareTurnServers() {
  const tokenId = process.env.CLOUDFLARE_TURN_TOKEN_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_TURN_API_TOKEN?.trim();
  if (!tokenId || !apiToken) return [];

  try {
    const response = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(tokenId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: 3600 }),
        cache: "no-store",
      },
    );
    if (!response.ok) {
      console.error(
        "Cloudflare TURN credential request failed:",
        response.status,
      );
      return [];
    }
    const data = await response.json();
    const servers = Array.isArray(data?.iceServers)
      ? data.iceServers
      : data?.iceServers
        ? [data.iceServers]
        : [];
    return servers.filter(
      (server) => server && (server.urls || server.url),
    );
  } catch (error) {
    console.error("Cloudflare TURN credential error:", error);
    return [];
  }
}

export async function GET(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  const turnUrls = String(process.env.TURN_URLS || "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  const turnSecret = process.env.TURN_SHARED_SECRET?.trim();
  if (
    turnUrls.some((url) => !/^turns?:/i.test(url)) ||
    (turnUrls.length > 0 && !turnSecret)
  ) {
    return fail(
      503,
      "TURN_CONFIG_INVALID",
      "The call service is not configured correctly.",
    );
  }

  const iceServers = [{ urls: DEFAULT_STUN_URLS }];

  if (turnUrls.length) {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiresAt}:${decoded.uid}`;
    const credential = createHmac("sha1", turnSecret)
      .update(username)
      .digest("base64");
    iceServers.push({ urls: turnUrls, username, credential });
  } else {
    const cfServers = await getCloudflareTurnServers();
    if (cfServers.length) {
      iceServers.push(...cfServers);
    }
  }

  return ok({ iceServers });
}
