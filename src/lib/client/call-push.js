import { authedFetch } from "@/lib/client/api";

const NOTIFICATIONS_URL = "/api/chat/calls/notifications";

function decodeApplicationServerKey(value) {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(window.atob(base64), (character) =>
    character.charCodeAt(0),
  );
}

export async function getCallPushStatus() {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager?.getSubscription();
  return subscription ? "enabled" : "prompt";
}

export async function enableCallPushSubscription() {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    throw new Error("Push notifications are not supported in this browser.");
  }

  const configRes = await authedFetch(NOTIFICATIONS_URL);
  const configJson = await configRes.json().catch(() => null);
  if (!configRes.ok || !configJson?.success) {
    throw new Error(
      configJson?.message || "Call notifications are not configured.",
    );
  }
  if (!configJson.data?.enabled || !configJson.data?.publicKey) {
    throw new Error("Push notifications are not enabled on the server.");
  }

  const permission =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was denied in your browser.");
  }

  const registration = await navigator.serviceWorker.register("/sw.js", {
    scope: "/",
  });
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(
        configJson.data.publicKey,
      ),
    });
  }

  const saveRes = await authedFetch(NOTIFICATIONS_URL, {
    method: "POST",
    body: JSON.stringify({ subscription: subscription.toJSON() }),
  });
  const saveJson = await saveRes.json().catch(() => null);
  if (!saveRes.ok || !saveJson?.success) {
    throw new Error(
      saveJson?.message || "Could not save notification subscription.",
    );
  }

  return { status: "enabled" };
}

export async function disableCallPushSubscription() {
  return removeCurrentCallPushSubscription();
}

export async function removeCurrentCallPushSubscription() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.pushManager) return;
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  const response = await authedFetch(NOTIFICATIONS_URL, {
    method: "DELETE",
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new Error(
      result?.message ||
        "Could not disable call notifications before sign-out.",
    );
  }
  await subscription.unsubscribe();
}
