"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { getMissingFields } from "@/lib/profile";

const NOTIFICATIONS_URL = "/api/chat/calls/notifications";
const HIDDEN_PATHS = [
  "/",
  "/login",
  "/signup",
  "/register",
  "/forgot-password",
  "/complete-profile",
  "/terms",
  "/privacy",
];

function isHiddenPath(pathname) {
  if (!pathname) return false;
  return HIDDEN_PATHS.some((path) =>
    path === "/"
      ? pathname === "/"
      : pathname === path || pathname.startsWith(`${path}/`),
  );
}

function dismissStorageKey(uid) {
  return `vitality:call-notifications-dismissed:${uid}`;
}

async function requestCallNotifications(options) {
  const response = await authedFetch(NOTIFICATIONS_URL, options);
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new Error(
      result?.message || "Could not configure incoming call notifications.",
    );
  }
  return result.data;
}

function isIOSDevice() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isStandaloneApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone === true
  );
}

function decodeApplicationServerKey(value) {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(window.atob(base64), (character) =>
    character.charCodeAt(0),
  );
}

function CallNotificationSetupInner() {
  const pathname = usePathname();
  const { userData } = useApp();
  const uid = userData?.uid;
  const profileComplete = Boolean(
    userData && getMissingFields(userData).length === 0,
  );
  const [status, setStatus] = useState("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const registrationRef = useRef(null);
  const vapidPublicKeyRef = useRef("");

  function handleDismiss() {
    setDismissed(true);
    if (!uid) return;
    try {
      window.localStorage.setItem(dismissStorageKey(uid), "1");
    } catch {
      // Ignore storage errors in private browsing modes.
    }
  }

  useEffect(() => {
    let active = true;
    registrationRef.current = null;
    vapidPublicKeyRef.current = "";
    setError("");

    if (!uid || !profileComplete) {
      setDismissed(false);
      setStatus("hidden");
      return () => {
        active = false;
      };
    }

    try {
      setDismissed(
        window.localStorage.getItem(dismissStorageKey(uid)) === "1",
      );
    } catch {
      setDismissed(false);
    }

    const iosDevice = isIOSDevice();
    if (iosDevice && !isStandaloneApp()) {
      setStatus("install");
      return () => {
        active = false;
      };
    }

    if (
      !window.isSecureContext ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setStatus("unsupported");
      return () => {
        active = false;
      };
    }

    setStatus("checking");
    const initializeNotifications = async () => {
      try {
        const config = await requestCallNotifications();
        await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        const registration = await navigator.serviceWorker.ready;
        if (!active) return;

        registrationRef.current = registration;
        vapidPublicKeyRef.current = config.vapidPublicKey;
        const subscription = await registration.pushManager.getSubscription();

        if (Notification.permission === "denied") {
          if (subscription) {
            await requestCallNotifications({
              method: "DELETE",
              body: JSON.stringify({ endpoint: subscription.endpoint }),
            });
          }
          if (active) setStatus("denied");
          return;
        }

        if (Notification.permission === "granted" && subscription) {
          await requestCallNotifications({
            method: "POST",
            body: JSON.stringify(subscription.toJSON()),
          });
          if (active) setStatus("enabled");
          return;
        }

        if (active) setStatus("ready");
      } catch (setupError) {
        console.error(
          "Could not initialize incoming call notifications:",
          setupError,
        );
        if (active) {
          setError(setupError.message || "Could not configure notifications.");
          setStatus("error");
        }
      }
    };

    initializeNotifications();
    return () => {
      active = false;
    };
  }, [uid, profileComplete]);

  async function enableNotifications() {
    setBusy(true);
    setError("");
    try {
      const permission =
        Notification.permission === "granted"
          ? "granted"
          : await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "ready");
        return;
      }

      const registration =
        registrationRef.current || (await navigator.serviceWorker.ready);
      const existingSubscription =
        await registration.pushManager.getSubscription();
      const subscription =
        existingSubscription ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(
            vapidPublicKeyRef.current,
          ),
        }));

      await requestCallNotifications({
        method: "POST",
        body: JSON.stringify(subscription.toJSON()),
      });
      setStatus("enabled");
    } catch (enableError) {
      console.error(
        "Could not enable incoming call notifications:",
        enableError,
      );
      setError(enableError.message || "Could not enable notifications.");
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  async function disableNotifications() {
    setBusy(true);
    setError("");
    try {
      const registration =
        registrationRef.current || (await navigator.serviceWorker.ready);
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await requestCallNotifications({
          method: "DELETE",
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
      setStatus("ready");
    } catch (disableError) {
      console.error(
        "Could not disable incoming call notifications:",
        disableError,
      );
      setError(disableError.message || "Could not disable notifications.");
    } finally {
      setBusy(false);
    }
  }

  if (
    !uid ||
    !profileComplete ||
    isHiddenPath(pathname) ||
    dismissed ||
    ["hidden", "checking", "enabled"].includes(status)
  ) {
    return null;
  }

  return (
    <aside
      aria-live="polite"
      className="fixed bottom-24 left-4 z-[110] w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-4 text-sm text-surface-foreground shadow-xl lg:bottom-4 lg:left-28"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">Incoming call notifications</p>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss call notification banner"
          className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted transition hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      {status === "install" && (
        <p className="mt-2 text-muted">
          On iPhone/iPad with iOS 16.4 or newer, use Safari outside Private
          Browsing, tap Share, choose Add to Home Screen, then open the new icon
          and enable notifications.
        </p>
      )}
      {status === "unsupported" && (
        <p className="mt-2 text-muted">
          This browser cannot receive background notifications. Keep Vitality
          open to receive calls.
        </p>
      )}
      {status === "denied" && (
        <>
          <p className="mt-2 text-muted">
            Notifications are blocked. Allow them for Vitality in your device
            settings, then reload the app.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full border border-border px-4 py-2 font-semibold"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="rounded-full px-3 py-2 text-xs font-semibold text-muted hover:text-foreground"
            >
              Not now
            </button>
          </div>
        </>
      )}
      {status === "ready" && (
        <>
          <p className="mt-2 text-muted">
            Allow notifications so you can see incoming calls when Vitality is
            in the background.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={enableNotifications}
              disabled={busy}
              className="rounded-full bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60"
            >
              {busy ? "Enabling…" : "Enable call notifications"}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              disabled={busy}
              className="rounded-full border border-border px-3 py-2 text-xs font-semibold text-muted hover:bg-accent hover:text-foreground disabled:opacity-60"
            >
              Not now
            </button>
          </div>
        </>
      )}
      {status === "enabled" && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-muted">
            Call notifications are on for this device.
          </p>
          <button
            type="button"
            onClick={disableNotifications}
            disabled={busy}
            className="shrink-0 rounded-full border border-border px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
          >
            {busy ? "…" : "Turn off"}
          </button>
        </div>
      )}
      {status === "error" && (
        <div className="mt-2">
          <p role="alert" className="text-red-600">
            {error}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full border border-border px-4 py-2 font-semibold"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="rounded-full px-3 py-2 text-xs font-semibold text-muted hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}

export default function CallNotificationSetup() {
  return (
    <Suspense fallback={null}>
      <CallNotificationSetupInner />
    </Suspense>
  );
}
