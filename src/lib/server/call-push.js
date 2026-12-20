import { createHash } from "node:crypto";
import { sendNotification, setVapidDetails } from "web-push";
import { adminRTDB } from "@/lib/firebase-admin";

const SUBSCRIPTIONS_PATH = "callPushSubscriptions";

export function getCallPushConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function getCallPushSubscriptionId(endpoint) {
  return createHash("sha256").update(endpoint).digest("hex");
}

export async function saveCallPushSubscription(uid, subscription) {
  const id = getCallPushSubscriptionId(subscription.endpoint);
  await adminRTDB.ref(`${SUBSCRIPTIONS_PATH}/${id}`).set({
    uid,
    subscription,
    updatedAt: Date.now(),
  });
}

export async function removeCallPushSubscription(uid, endpoint) {
  const id = getCallPushSubscriptionId(endpoint);
  const subscriptionRef = adminRTDB.ref(`${SUBSCRIPTIONS_PATH}/${id}`);
  const snapshot = await subscriptionRef.get();
  if (snapshot.val()?.uid !== uid) return false;
  await subscriptionRef.remove();
  return true;
}

export async function sendCallPush(uid, callId) {
  const config = getCallPushConfig();
  if (!config) {
    console.error(
      "Incoming call push is not configured; no notification sent.",
    );
    return { configured: false, delivered: 0 };
  }

  const snapshot = await adminRTDB
    .ref(SUBSCRIPTIONS_PATH)
    .orderByChild("uid")
    .equalTo(uid)
    .get();
  if (!snapshot.exists()) return { configured: true, delivered: 0 };

  setVapidDetails(config.subject, config.publicKey, config.privateKey);
  const subscriptions = Object.entries(snapshot.val());
  const results = await Promise.all(
    subscriptions.map(async ([id, entry]) => {
      if (entry?.uid !== uid || !entry.subscription?.endpoint) return false;
      try {
        await sendNotification(
          entry.subscription,
          JSON.stringify({
            notification: {
              title: "Incoming Vitality call",
              body: "Open Vitality to answer the call.",
              tag: `vitality-call-${callId}`,
            },
            data: {
              callId,
              url: `/chat?callId=${encodeURIComponent(callId)}`,
            },
          }),
          { TTL: 45, urgency: "high" },
        );
        return true;
      } catch (error) {
        if ([404, 410].includes(error.statusCode)) {
          await adminRTDB.ref(`${SUBSCRIPTIONS_PATH}/${id}`).remove();
          return false;
        }
        console.error("Incoming call push delivery failed:", {
          statusCode: error.statusCode,
          name: error.name,
        });
        return false;
      }
    }),
  );

  return {
    configured: true,
    delivered: results.filter(Boolean).length,
  };
}
