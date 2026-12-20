"use client";

import {
  AtSign,
  Bell,
  Check,
  FileText,
  Heart,
  MessageCircle,
  Repeat2,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";

function formatDate(timestamp) {
  if (!timestamp) return "Recently";
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function NotificationsView() {
  const { user, loading: authLoading } = useApp();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const [accessDecisions, setAccessDecisions] = useState({});
  const [persistedDoctorStatuses, setPersistedDoctorStatuses] = useState({});
  const [familyDecisions, setFamilyDecisions] = useState({});
  const [filterTab, setFilterTab] = useState("all");
  const [markingAll, setMarkingAll] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    if (reloadKey > 0) setError("");

    let active = true;
    let requestInFlight = false;

    const loadNotifications = async (initialLoad = false) => {
      if (requestInFlight) return;
      requestInFlight = true;
      if (initialLoad && active) setLoading(true);

      try {
        const [response, accessResponse] = await Promise.all([
          authedFetch("/api/auth/notifications"),
          authedFetch("/api/auth/records/access").catch(() => null),
        ]);
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load notifications.");
        }
        if (!Array.isArray(json.data?.notifications)) {
          throw new Error("The notifications response was invalid.");
        }

        if (active) {
          setNotifications(json.data.notifications);
          if (accessResponse?.ok) {
            const accessJson = await accessResponse.json().catch(() => null);
            if (Array.isArray(accessJson?.data?.requests)) {
              const map = {};
              for (const req of accessJson.data.requests) {
                if (req.doctorUid && req.status && req.status !== "pending") {
                  map[req.doctorUid] = req.status;
                }
              }
              setPersistedDoctorStatuses(map);
            }
          }
          setError("");
        }
      } catch (loadError) {
        if (active) {
          setError(loadError.message || "Could not load notifications.");
        }
      } finally {
        requestInFlight = false;
        if (active && initialLoad) setLoading(false);
      }
    };

    loadNotifications(true);
    const intervalId = setInterval(() => loadNotifications(), 15000);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [authLoading, reloadKey, user]);

  const markAsRead = async (id) => {
    setSavingId(id);
    setError("");
    try {
      const response = await authedFetch("/api/auth/notifications", {
        method: "PATCH",
        keepalive: true,
        body: JSON.stringify({ id }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update this notification.");
      }
      setNotifications((current) =>
        current.map((notification) =>
          notification.id === id
            ? { ...notification, read: true }
            : notification,
        ),
      );
      window.dispatchEvent(new Event("vitality:notifications-updated"));
    } catch (updateError) {
      setError(updateError.message || "Could not update this notification.");
    } finally {
      setSavingId("");
    }
  };

  const markAllAsRead = async () => {
    setMarkingAll(true);
    setError("");
    try {
      const response = await authedFetch("/api/auth/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAllRead: true }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update notifications.");
      }
      setNotifications((current) =>
        current.map((notification) => ({ ...notification, read: true })),
      );
      window.dispatchEvent(new Event("vitality:notifications-updated"));
    } catch (updateError) {
      setError(updateError.message || "Could not update notifications.");
    } finally {
      setMarkingAll(false);
    }
  };

  const handleFamilyAction = async (notification, action) => {
    const requesterUid = notification.requesterUid || notification.from;
    if (!requesterUid) return;
    setSavingId(notification.id);
    setError("");
    try {
      const response = await authedFetch("/api/auth/user/family", {
        method: "PATCH",
        body: JSON.stringify({ requesterUid, action }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(json?.message || "Could not update family request.");
      }
      setFamilyDecisions((prev) => ({
        ...prev,
        [notification.id]: action === "accept" ? "accepted" : "declined",
      }));
      if (!notification.read) void markAsRead(notification.id);
    } catch (err) {
      setError(err.message || "Could not update family request.");
    } finally {
      setSavingId("");
    }
  };

  const handleRecordAccessAction = async (notification, action) => {
    const doctorUid = notification.doctorUid || notification.from;
    if (!doctorUid) return;
    setSavingId(notification.id);
    setError("");
    try {
      const response = await authedFetch("/api/auth/records/access", {
        method: "PATCH",
        body: JSON.stringify({ doctorUid, action }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        throw new Error(
          json?.message || "Could not update doctor access request.",
        );
      }
      setAccessDecisions((prev) => ({
        ...prev,
        [notification.id]: action === "approve" ? "approved" : "declined",
      }));
      if (!notification.read) {
        await markAsRead(notification.id);
      }
    } catch (actionError) {
      setError(
        actionError.message || "Could not update doctor access request.",
      );
    } finally {
      setSavingId("");
    }
  };

  const unreadCount = notifications.filter(
    (notification) => !notification.read,
  ).length;

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Notifications</h1>
            <p className="mt-1 text-sm text-muted">
              Messages and updates for your account.
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              disabled={markingAll}
              className="shrink-0 rounded-full border border-border px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-accent disabled:opacity-60"
            >
              {markingAll ? "Updating..." : "Mark all as read"}
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-600"
          >
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="shrink-0 font-semibold underline"
            >
              Try again
            </button>
          </div>
        )}

        {loading ? (
          <section className={`${CARD} p-8 text-center text-sm text-muted`}>
            Loading notifications...
          </section>
        ) : error && notifications.length === 0 ? null : notifications.length === 0 ? (
          <section className={`${CARD} p-8 text-center`}>
            <div className="mx-auto grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
              <Bell size={22} />
            </div>
            <h2 className="mt-3 font-bold">No notifications yet</h2>
            <p className="mt-2 text-sm text-muted">
              New messages and account updates will appear here.
            </p>
          </section>
        ) : (
          <section
            className="flex flex-col gap-3"
            aria-label="Your notifications"
          >
            <div className="mb-1 flex flex-wrap items-center gap-2">
              {[
                { id: "all", label: "All" },
                { id: "unread", label: "Unread" },
                { id: "medical", label: "Medical & Family" },
                { id: "social", label: "Social & Chat" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    filterTab === tab.id
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {notifications
              .filter((n) => {
                if (filterTab === "unread") return !n.read;
                if (filterTab === "medical") {
                  return [
                    "recordAccessRequest",
                    "recordAccessResponse",
                    "familyLink",
                  ].includes(n.type);
                }
                if (filterTab === "social") {
                  return ![
                    "recordAccessRequest",
                    "recordAccessResponse",
                    "familyLink",
                  ].includes(n.type);
                }
                return true;
              })
              .map((notification) => {
              const isMessage = notification.type === "message";
              const isRecordRequest =
                notification.type === "recordAccessRequest";
              const isRecordResponse =
                notification.type === "recordAccessResponse";
              const isFamilyRequest =
                notification.type === "familyLink" &&
                Boolean(notification.requesterUid);
              const doctorKey = notification.doctorUid || notification.from;
              const resolvedRecordDecision =
                accessDecisions[notification.id] ||
                (doctorKey ? persistedDoctorStatuses[doctorKey] : "");
              const Icon = isMessage
                ? MessageCircle
                : isRecordRequest
                  ? FileText
                  : isRecordResponse
                    ? ShieldCheck
                    : notification.type === "familyLink"
                      ? Users
                      : notification.type === "post-like"
                        ? Heart
                        : notification.type === "post-repost"
                          ? Repeat2
                          : notification.type === "post-mention"
                            ? AtSign
                            : notification.type === "post-comment-like"
                              ? Heart
                              : notification.type === "post-comment" ||
                                  notification.type === "post-comment-reply"
                                ? MessageCircle
                                : Bell;
              const isPostNotification = Boolean(
                notification.postUid && notification.postId,
              );

              return (
                <article
                  key={notification.id}
                  className={`${CARD} flex items-start gap-4 p-4 ${
                    notification.read ? "" : "border-primary/30 bg-primary/5"
                  }`}
                >
                  <div className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <Icon size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {notification.title || "Vitality update"}
                    </p>
                    <p className="mt-1 text-sm leading-5 text-muted">
                      {notification.message || "You have a new update."}
                    </p>
                    <time
                      className="mt-2 block text-xs text-muted"
                      dateTime={
                        Number.isFinite(new Date(notification.createdAt).getTime())
                          ? new Date(notification.createdAt).toISOString()
                          : undefined
                      }
                    >
                      {formatDate(notification.createdAt)}
                    </time>
                    {isRecordRequest &&
                      (notification.doctorUid || notification.from) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {resolvedRecordDecision ? (
                            <span className="rounded-full border border-border bg-background px-3 py-1 text-xs font-semibold capitalize text-muted">
                              Access {resolvedRecordDecision}
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={savingId === notification.id}
                                onClick={() =>
                                  handleRecordAccessAction(
                                    notification,
                                    "approve",
                                  )
                                }
                                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                              >
                                Approve access
                              </button>
                              <button
                                type="button"
                                disabled={savingId === notification.id}
                                onClick={() =>
                                  handleRecordAccessAction(
                                    notification,
                                    "decline",
                                  )
                                }
                                className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
                              >
                                Decline
                              </button>
                            </>
                          )}
                          <Link
                            href="/records"
                            onClick={() => {
                              if (!notification.read) {
                                void markAsRead(notification.id);
                              }
                            }}
                            className="text-xs font-semibold text-primary hover:underline"
                          >
                            Manage privacy
                          </Link>
                        </div>
                      )}
                    {isFamilyRequest && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {familyDecisions[notification.id] ? (
                          <span className="rounded-full border border-border bg-background px-3 py-1 text-xs font-semibold capitalize text-muted">
                            Request {familyDecisions[notification.id]}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={savingId === notification.id}
                              onClick={() =>
                                handleFamilyAction(notification, "accept")
                              }
                              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                            >
                              Accept family link
                            </button>
                            <button
                              type="button"
                              disabled={savingId === notification.id}
                              onClick={() =>
                                handleFamilyAction(notification, "decline")
                              }
                              className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
                            >
                              Decline
                            </button>
                          </>
                        )}
                        <Link
                          href="/profile"
                          className="text-xs font-semibold text-primary hover:underline"
                        >
                          View profile
                        </Link>
                      </div>
                    )}
                    {notification.type === "familyLink" &&
                      !isFamilyRequest && (
                        <Link
                          href="/profile"
                          onClick={() => {
                            if (!notification.read) {
                              void markAsRead(notification.id);
                            }
                          }}
                          className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                        >
                          View family connections
                        </Link>
                      )}
                    {isRecordResponse && notification.patientUid && (
                      <Link
                        href={`/chat/${encodeURIComponent(notification.patientUid)}`}
                        onClick={() => {
                          if (!notification.read) {
                            void markAsRead(notification.id);
                          }
                        }}
                        className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                      >
                        Open patient chat
                      </Link>
                    )}
                    {isMessage && notification.from && (
                      <Link
                        href={`/chat/${encodeURIComponent(notification.from)}`}
                        onClick={() => {
                          if (!notification.read) {
                            void markAsRead(notification.id);
                          }
                        }}
                        className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                      >
                        Open conversation
                      </Link>
                    )}
                    {isPostNotification && (
                      <Link
                        href={(() => {
                          const query = new URLSearchParams();
                          if (notification.commentId) {
                            query.set("commentId", notification.commentId);
                          }
                          if (notification.parentCommentId) {
                            query.set(
                              "parentCommentId",
                              notification.parentCommentId,
                            );
                          }
                          const search = query.toString();
                          return `/posts/${encodeURIComponent(notification.postUid)}/${encodeURIComponent(notification.postId)}${search ? `?${search}` : ""}`;
                        })()}
                        onClick={() => {
                          if (!notification.read) {
                            void markAsRead(notification.id);
                          }
                        }}
                        className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                      >
                        Open post
                      </Link>
                    )}
                  </div>
                  {!notification.read && (
                    <button
                      type="button"
                      onClick={() => markAsRead(notification.id)}
                      disabled={savingId === notification.id || markingAll}
                      aria-label="Mark notification as read"
                      title="Mark as read"
                      className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent hover:text-primary disabled:opacity-60"
                    >
                      {savingId === notification.id ? (
                        <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : (
                        <Check size={17} />
                      )}
                    </button>
                  )}
                </article>
              );
            })}
          </section>
        )}
      </main>
      <BottomNav />
    </div>
  );
}
