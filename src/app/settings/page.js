"use client";

import {
  Ban,
  Bell,
  KeyRound,
  Lock,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
} from "lucide-react";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import DashboardHeader from "@/app/_components/dashboard/DashboardHeader";
import { AccountActions } from "@/app/_components/profile/AccountActions";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import {
  disableCallPushSubscription,
  enableCallPushSubscription,
  getCallPushStatus,
} from "@/lib/client/call-push";
import { auth } from "@/lib/firebase";
import { isStrongPassword, PASSWORD_ERROR_MESSAGE } from "@/lib/validations";

export default function SettingsPage() {
  const router = useRouter();
  const { user, userData, refreshUserData, loading } = useApp();

  const [allowEmailPhoneSearch, setAllowEmailPhoneSearch] = useState(false);
  const [dmPermission, setDmPermission] = useState("everyone");
  const [callPermission, setCallPermission] = useState("everyone");
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState("");
  const [privacyError, setPrivacyError] = useState("");

  // Push notifications
  const [pushStatus, setPushStatus] = useState("checking");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState("");

  // Blocked users
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [loadingBlocks, setLoadingBlocks] = useState(true);
  const [unblockingUid, setUnblockingUid] = useState("");

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState("");
  const [passwordError, setPasswordError] = useState("");

  // Doctor verification opt-in
  const [applyingDoctor, setApplyingDoctor] = useState(false);

  const hasPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === "password"),
  );

  useEffect(() => {
    if (!userData) return;
    setAllowEmailPhoneSearch(
      userData.privacy?.allowEmailPhoneSearch === true,
    );
    setDmPermission(userData.privacy?.dmPermission || "everyone");
    setCallPermission(userData.privacy?.callPermission || "everyone");
  }, [userData]);

  useEffect(() => {
    let active = true;
    getCallPushStatus()
      .then((s) => {
        if (active) setPushStatus(s);
      })
      .catch(() => {
        if (active) setPushStatus("unsupported");
      });
    return () => {
      active = false;
    };
  }, []);

  const loadBlocks = useCallback(async () => {
    if (!user) return;
    setLoadingBlocks(true);
    try {
      const res = await authedFetch("/api/auth/blocks");
      const json = await res.json().catch(() => null);
      if (res.ok && Array.isArray(json?.data?.blocked)) {
        setBlockedUsers(json.data.blocked);
      }
    } catch {
      // ignore
    } finally {
      setLoadingBlocks(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) loadBlocks();
  }, [loadBlocks, user]);

  const handleSavePrivacy = async (event) => {
    event.preventDefault();
    setSavingPrivacy(true);
    setPrivacyError("");
    setPrivacyNotice("");
    try {
      const res = await authedFetch("/api/auth/user/profile", {
        method: "PATCH",
        body: JSON.stringify({
          privacy: {
            allowEmailPhoneSearch,
            dmPermission,
            callPermission,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not save privacy settings.");
      }
      await refreshUserData();
      setPrivacyNotice("Privacy settings saved.");
    } catch (err) {
      setPrivacyError(err.message || "Could not save privacy settings.");
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleToggleCallPush = async () => {
    setPushBusy(true);
    setPushMessage("");
    try {
      if (pushStatus === "enabled") {
        await disableCallPushSubscription();
        setPushStatus("prompt");
        setPushMessage("Incoming call notifications disabled on this device.");
      } else {
        const result = await enableCallPushSubscription();
        setPushStatus(result?.status || "enabled");
        setPushMessage("Incoming call notifications enabled on this device.");
      }
    } catch (err) {
      setPushMessage(
        err instanceof Error
          ? err.message
          : "Could not update notification settings.",
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleUnblock = async (targetUid) => {
    setUnblockingUid(targetUid);
    try {
      const res = await authedFetch(
        `/api/auth/blocks?targetUid=${encodeURIComponent(targetUid)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setBlockedUsers((curr) => curr.filter((u) => u.uid !== targetUid));
      }
    } finally {
      setUnblockingUid("");
    }
  };

  const handleChangePassword = async (event) => {
    event.preventDefault();
    setPasswordError("");
    setPasswordNotice("");
    if (!user) return;

    if (!hasPasswordProvider) {
      setPasswordBusy(true);
      try {
        if (!user.email) throw new Error("No email found on this account.");
        await sendPasswordResetEmail(auth, user.email);
        setPasswordNotice(
          "We sent a password setup link to your email address.",
        );
      } catch (err) {
        setPasswordError(
          err instanceof Error
            ? err.message
            : "Could not send password reset email.",
        );
      } finally {
        setPasswordBusy(false);
      }
      return;
    }

    if (!isStrongPassword(newPassword)) {
      setPasswordError(PASSWORD_ERROR_MESSAGE);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }

    setPasswordBusy(true);
    try {
      const credential = EmailAuthProvider.credential(
        user.email,
        currentPassword,
      );
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice("Your password has been updated.");
    } catch (err) {
      setPasswordError(
        err?.code === "auth/wrong-password" ||
          err?.code === "auth/invalid-credential"
          ? "Your current password is incorrect."
          : err?.message || "Could not update password.",
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleApplyDoctor = async () => {
    setApplyingDoctor(true);
    try {
      const res = await authedFetch("/api/auth/user/profile", {
        method: "PATCH",
        body: JSON.stringify({ requestedType: "doctor" }),
      });
      if (res.ok) {
        await refreshUserData();
        router.push("/profile?verify=1");
      }
    } finally {
      setApplyingDoctor(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
        <DashboardHeader />
        <main className="mx-auto max-w-3xl px-5 py-12 text-center text-sm text-muted">
          Loading settings…
        </main>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Account &amp; Privacy Settings
          </h1>
          <p className="mt-1 text-sm text-muted">
            Control who can find, message, or call you, manage notifications,
            and secure your Vitality account.
          </p>
        </div>

        {/* 1. Privacy & Communication Controls */}
        <section className="rounded-3xl border border-border/70 bg-surface p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <Lock size={19} className="text-primary" />
            <h2 className="text-base font-bold">Privacy &amp; Discovery</h2>
          </div>

          <form onSubmit={handleSavePrivacy} className="mt-5 flex flex-col gap-5">
            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-border/60 bg-background/60 p-4">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Allow lookup by email or phone number
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Off by default to protect patient privacy. Turn on only if you
                  want people who have your email or phone number to find your
                  profile in Search.
                </p>
              </div>
              <input
                type="checkbox"
                checked={allowEmailPhoneSearch}
                onChange={(e) => setAllowEmailPhoneSearch(e.target.checked)}
                className="mt-1 size-4 shrink-0 accent-primary"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="dm-permission"
                  className="text-xs font-bold uppercase tracking-wider text-muted"
                >
                  Who can message me
                </label>
                <select
                  id="dm-permission"
                  value={dmPermission}
                  onChange={(e) => setDmPermission(e.target.value)}
                  className="h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                >
                  <option value="everyone">Everyone on Vitality</option>
                  <option value="following">People I follow</option>
                  <option value="doctors">Verified doctors only</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="call-permission"
                  className="text-xs font-bold uppercase tracking-wider text-muted"
                >
                  Who can call me
                </label>
                <select
                  id="call-permission"
                  value={callPermission}
                  onChange={(e) => setCallPermission(e.target.value)}
                  className="h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                >
                  <option value="everyone">Everyone on Vitality</option>
                  <option value="following">People I follow</option>
                  <option value="doctors">Verified doctors only</option>
                </select>
              </div>
            </div>

            {privacyError && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {privacyError}
              </p>
            )}
            {privacyNotice && (
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                {privacyNotice}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPrivacy}
                className="rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
              >
                {savingPrivacy ? "Saving…" : "Save privacy settings"}
              </button>
            </div>
          </form>
        </section>

        {/* 2. Call Push Notifications */}
        <section className="rounded-3xl border border-border/70 bg-surface p-6 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Bell size={19} className="text-primary" />
              <div>
                <h2 className="text-base font-bold">
                  Incoming Call Notifications
                </h2>
                <p className="text-xs text-muted">
                  Receive background push alerts when someone calls you on this
                  device.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={
                pushBusy ||
                pushStatus === "checking" ||
                pushStatus === "unsupported"
              }
              onClick={handleToggleCallPush}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                pushStatus === "enabled"
                  ? "border border-border bg-background text-foreground hover:bg-accent"
                  : "bg-primary text-primary-foreground hover:opacity-90"
              }`}
            >
              {pushBusy
                ? "Updating…"
                : pushStatus === "enabled"
                  ? "Turn off"
                  : pushStatus === "unsupported"
                    ? "Not supported"
                    : "Enable"}
            </button>
          </div>
          {pushMessage && (
            <p className="mt-3 text-xs text-muted">{pushMessage}</p>
          )}
        </section>

        {/* 3. Professional Verification Opt-in (for regular members) */}
        {userData?.type !== "doctor" && userData?.requestedType !== "doctor" && (
          <section className="rounded-3xl border border-primary/25 bg-primary/5 p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
                  <Stethoscope size={20} />
                </span>
                <div>
                  <h2 className="text-base font-bold">
                    Are you a licensed healthcare professional?
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Apply for doctor verification by uploading your medical
                    license and ID to receive a verified badge and request
                    patient medical reports.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={applyingDoctor}
                onClick={handleApplyDoctor}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
              >
                <ShieldCheck size={15} />
                {applyingDoctor ? "Opening…" : "Apply for verification"}
              </button>
            </div>
          </section>
        )}

        {/* 4. Change Password */}
        <section className="rounded-3xl border border-border/70 bg-surface p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <KeyRound size={19} className="text-primary" />
            <h2 className="text-base font-bold">Password &amp; Security</h2>
          </div>

          <form
            onSubmit={handleChangePassword}
            className="mt-4 flex flex-col gap-3.5"
          >
            {hasPasswordProvider ? (
              <>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  aria-label="Current password"
                  className="h-11 rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-primary"
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (8+ chars with a number)"
                    aria-label="New password"
                    className="h-11 rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-primary"
                  />
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    aria-label="Confirm new password"
                    className="h-11 rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-primary"
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-muted">
                You signed in with Google. You can send yourself a password
                setup link if you also want email/password login.
              </p>
            )}

            {passwordError && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {passwordError}
              </p>
            )}
            {passwordNotice && (
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                {passwordNotice}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={passwordBusy}
                className="rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
              >
                {passwordBusy
                  ? "Updating…"
                  : hasPasswordProvider
                    ? "Update password"
                    : "Email password setup link"}
              </button>
            </div>
          </form>
        </section>

        {/* 5. Blocked Accounts */}
        <section className="rounded-3xl border border-border/70 bg-surface p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <Ban size={19} className="text-primary" />
            <h2 className="text-base font-bold">Blocked Accounts</h2>
          </div>
          <p className="mt-1 text-xs text-muted">
            Blocked users cannot message you, call you, follow you, or link you
            as family.
          </p>

          {loadingBlocks ? (
            <p className="mt-4 text-xs text-muted">Loading blocked accounts…</p>
          ) : blockedUsers.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-border/60 bg-background/60 p-4 text-xs text-muted">
              You haven&apos;t blocked anyone.
            </p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2.5">
              {blockedUsers.map((entry) => (
                <li
                  key={entry.uid}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{entry.name}</p>
                    {entry.username && (
                      <p className="truncate text-xs text-muted">
                        @{entry.username}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={unblockingUid === entry.uid}
                    onClick={() => handleUnblock(entry.uid)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-accent disabled:opacity-50"
                  >
                    <UserCheck size={14} />
                    {unblockingUid === entry.uid ? "Unblocking…" : "Unblock"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 6. Danger Zone: Account Deletion */}
        <section className="rounded-3xl border border-rose-500/30 bg-rose-500/5 p-6 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-rose-600 dark:text-rose-400">
            <Trash2 size={18} />
            <h2 className="text-base font-bold">Danger Zone</h2>
          </div>
          <p className="mb-4 text-xs text-muted">
            Permanently deleting your Vitality account removes your profile,
            medical reports, posts, and chats. This cannot be undone.
          </p>
          <AccountActions />
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
