self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const notification = payload.notification || {};
  event.waitUntil(
    self.registration.showNotification(
      notification.title || "Incoming Vitality call",
      {
        body: notification.body || "Open Vitality to answer the call.",
        icon: notification.icon || "/vitality-icon-192.png",
        badge: "/vitality-icon-192.png",
        tag: notification.tag || "vitality-incoming-call",
        requireInteraction: true,
        data: {
          url: payload.data?.url || "/chat",
          callId:
            typeof payload.data?.callId === "string"
              ? payload.data.callId
              : null,
        },
        renotify: true,
      },
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification.data?.url || "/chat",
    self.location.origin,
  );
  if (targetUrl.origin !== self.location.origin) return;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windowClients) => {
        const client = windowClients.find(
          (windowClient) =>
            new URL(windowClient.url).origin === self.location.origin,
        );
        if (client) {
          if (event.notification.data?.callId) {
            client.postMessage({
              type: "VITALITY_INCOMING_CALL",
              callId: event.notification.data.callId,
            });
          }
          try {
            return await client.focus();
          } catch {
            // Fall through to openWindow if focus fails on mobile PWA
          }
        }
        return self.clients.openWindow(targetUrl.href);
      }),
  );
});
