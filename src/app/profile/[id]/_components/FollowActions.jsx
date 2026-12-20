"use client";

import { Ban, Check, MessageCircle, Pencil, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import DoctorRecordAccessButton from "@/app/_components/records/DoctorRecordAccessButton";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";

/**
 * Shown on /profile/[id] — handles Follow / Unfollow and Message buttons.
 *
 * Props:
 *   targetUid   — UID of the profile being viewed
 *   targetName  — Display name (for button labels)
 */
export default function FollowActions({ targetUid, targetName }) {
  const router = useRouter();
  const { user, loading } = useApp();

  const [following, setFollowing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [checking, setChecking] = useState(true); // true while we verify follow state
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  // On mount — if signed in, check whether we already follow this user
  useEffect(() => {
    let active = true;
    setChecking(true);
    setFollowing(false);

    if (loading) {
      return () => {
        active = false;
      };
    }
    if (!user) {
      setChecking(false);
      return () => {
        active = false;
      };
    }
    (async () => {
      try {
        const [res, blockRes] = await Promise.all([
          authedFetch("/api/auth/user/follow"),
          authedFetch("/api/auth/blocks").catch(() => null),
        ]);
        if (res.ok) {
          const json = await res.json();
          const list = json.data?.following ?? [];
          if (active) setFollowing(list.some((f) => f.uid === targetUid));
        }
        if (blockRes?.ok) {
          const blockJson = await blockRes.json().catch(() => null);
          const list = blockJson?.data?.blocked ?? [];
          if (active) setBlocked(list.some((b) => b.uid === targetUid));
        }
      } catch {
        // ignore — just show the default state
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loading, user, targetUid]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const requireAuth = (_action) => {
    if (loading) return false;
    if (!user) {
      // Redirect to login, come back after
      router.push(
        `/login?redirect=${encodeURIComponent(`/profile/${targetUid}`)}`,
      );
      return false;
    }
    if (user.uid === targetUid) {
      showToast("That's your own profile!");
      return false;
    }
    return true;
  };

  const handleFollow = async () => {
    if (!requireAuth()) return;
    setSaving(true);
    try {
      const res = await authedFetch("/api/auth/user/follow", {
        method: "POST",
        body: JSON.stringify({ targetUid }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message);
      setFollowing(true);
      showToast(`You are now following ${targetName}!`);
      router.refresh();
    } catch (err) {
      showToast(err.message || "Could not follow. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleUnfollow = async () => {
    if (!requireAuth()) return;
    setSaving(true);
    try {
      const res = await authedFetch(
        `/api/auth/user/follow?targetUid=${encodeURIComponent(targetUid)}`,
        { method: "DELETE" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message);
      setFollowing(false);
      showToast(`Unfollowed ${targetName}.`);
      router.refresh();
    } catch (err) {
      showToast(err.message || "Could not unfollow. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleMessage = () => {
    if (!requireAuth()) return;
    router.push(`/chat/${encodeURIComponent(targetUid)}`);
  };

  const handleToggleBlock = async () => {
    if (!requireAuth()) return;
    setSaving(true);
    try {
      const res = await authedFetch("/api/auth/blocks", {
        method: blocked ? "DELETE" : "POST",
        body: JSON.stringify({ targetUid }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message);
      const nextBlocked = !blocked;
      setBlocked(nextBlocked);
      if (nextBlocked) setFollowing(false);
      showToast(
        nextBlocked ? `Blocked ${targetName}.` : `Unblocked ${targetName}.`,
      );
    } catch (err) {
      showToast(err.message || "Could not update block status.");
    } finally {
      setSaving(false);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!loading && user?.uid === targetUid) {
    return (
      <div className="flex flex-wrap items-center gap-2 pt-2 sm:pt-0">
        <Link
          href="/profile/edit"
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs font-semibold text-foreground transition hover:bg-accent"
        >
          <Pencil size={13} />
          Edit profile
        </Link>
        <Link
          href="/profile"
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground transition hover:opacity-90"
        >
          Manage my account
        </Link>
      </div>
    );
  }

  // While checking follow state just render placeholders to avoid layout shift
  const busy = loading || checking || saving;

  return (
    <div className="flex flex-col gap-2">
      {/* Action row */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2 sm:pt-0">
        {!blocked && (
          <>
            {following ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleUnfollow}
                className="flex items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-5 py-2.5 text-xs font-bold text-primary transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-60"
              >
                {busy ? (
                  <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <>
                    <Check size={13} />
                    Following
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleFollow}
                className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground shadow-md transition hover:opacity-90 disabled:opacity-60"
              >
                {busy ? (
                  <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <>
                    <UserPlus size={13} />
                    {user ? "Follow" : "Connect on Vitality"}
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleMessage}
              className="flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs font-semibold text-foreground transition hover:bg-accent"
            >
              <MessageCircle size={13} />
              {user ? "Message" : "Send Message"}
            </button>

            <DoctorRecordAccessButton
              patientUid={targetUid}
              patientName={targetName}
            />
          </>
        )}

        {user && (
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleBlock}
            className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition disabled:opacity-60 ${
              blocked
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-surface text-muted hover:border-rose-500/40 hover:text-rose-600"
            }`}
          >
            <Ban size={13} />
            {blocked ? "Unblock" : "Block"}
          </button>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <p className="text-[11px] font-semibold text-primary animate-in fade-in slide-in-from-bottom-1 duration-200">
          {toast}
        </p>
      )}
    </div>
  );
}
