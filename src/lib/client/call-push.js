import { authedFetch } from "@/lib/client/api";

export async function removeCurrentCallPushSubscription() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.pushManager) return;
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  const response = await authedFetch("/api/chat/calls/notifications", {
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
