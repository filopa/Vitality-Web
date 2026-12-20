import { authenticate, fail, ok } from "@/lib/server/api";
import {
  getCallPushConfig,
  removeCallPushSubscription,
  saveCallPushSubscription,
} from "@/lib/server/call-push";

function validateEndpoint(value) {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const endpoint = new URL(value);
    const supportedPushHost =
      endpoint.hostname === "fcm.googleapis.com" ||
      endpoint.hostname === "web.push.apple.com" ||
      endpoint.hostname === "updates.push.services.mozilla.com" ||
      endpoint.hostname.endsWith(".push.services.mozilla.com") ||
      endpoint.hostname.endsWith(".notify.windows.com");
    return endpoint.protocol === "https:" &&
      !endpoint.username &&
      !endpoint.password &&
      !endpoint.port &&
      supportedPushHost
      ? endpoint.href
      : null;
  } catch {
    return null;
  }
}

function validateSubscription(value) {
  const endpoint = validateEndpoint(value?.endpoint);
  const p256dh = value?.keys?.p256dh;
  const auth = value?.keys?.auth;
  if (
    !endpoint ||
    typeof p256dh !== "string" ||
    p256dh.length > 512 ||
    typeof auth !== "string" ||
    auth.length > 256
  ) {
    return null;
  }

  return {
    endpoint,
    expirationTime:
      typeof value.expirationTime === "number" ? value.expirationTime : null,
    keys: { p256dh, auth },
  };
}

export async function GET(request) {
  const { error } = await authenticate(request);
  if (error) return error;

  const config = getCallPushConfig();
  if (!config) {
    return fail(
      503,
      "PUSH_NOT_CONFIGURED",
      "Incoming call notifications are not configured on the server.",
    );
  }
  return ok({ vapidPublicKey: config.publicKey });
}

export async function POST(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON.");
  }

  const subscription = validateSubscription(body);
  if (!subscription) {
    return fail(
      400,
      "INVALID_SUBSCRIPTION",
      "The browser push subscription is invalid.",
    );
  }

  await saveCallPushSubscription(decoded.uid, subscription);
  return ok({ registered: true });
}

export async function DELETE(request) {
  const { decoded, error } = await authenticate(request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "INVALID_BODY", "Expected valid JSON.");
  }

  const endpoint = validateEndpoint(body?.endpoint);
  if (!endpoint) {
    return fail(400, "INVALID_SUBSCRIPTION", "The endpoint is invalid.");
  }

  const removed = await removeCallPushSubscription(decoded.uid, endpoint);
  return ok({ removed });
}
