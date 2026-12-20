"use client";

import { Search, ShieldCheck, UserRound, UserRoundX } from "lucide-react";
import { useState } from "react";
import ConfirmDialog from "@/app/_components/ui/ConfirmDialog";
import { authedFetch } from "@/lib/client/api";

export default function AdminUsersView() {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [updatingUid, setUpdatingUid] = useState("");
  const [confirmSuspendUser, setConfirmSuspendUser] = useState(null);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);

  async function search(event) {
    event.preventDefault();
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) {
      setError("Enter at least 2 characters to search.");
      return;
    }

    setLoading(true);
    setError("");
    setSearched(true);
    try {
      const response = await authedFetch(
        `/api/admin/users?q=${encodeURIComponent(cleanQuery)}`,
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not search user accounts.");
      }
      setUsers(json.data.users);
    } catch (searchError) {
      setError(searchError.message || "Could not search user accounts.");
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }

  async function setSuspended(user, confirmed = false) {
    const action = user.disabled ? "restore" : "suspend";
    if (action === "suspend" && !confirmed) {
      setConfirmSuspendUser(user);
      return;
    }

    setUpdatingUid(user.uid);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/users/${encodeURIComponent(user.uid)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update this account.");
      }
      setUsers((current) =>
        current.map((entry) =>
          entry.uid === user.uid
            ? { ...entry, disabled: json.data.disabled }
            : entry,
        ),
      );
    } catch (updateError) {
      setError(updateError.message || "Could not update this account.");
    } finally {
      setUpdatingUid("");
    }
  }

  return (
    <main className="flex flex-col gap-6">
      <header>
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <UserRound size={17} />
          Administration
        </div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          User management
        </h1>
        <p className="mt-1 text-sm text-muted">
          Find accounts by name, username, email, or phone number.
        </p>
      </header>

      <form
        onSubmit={search}
        className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4 sm:flex-row"
      >
        <label className="sr-only" htmlFor="admin-user-query">
          Search users
        </label>
        <input
          id="admin-user-query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={64}
          placeholder="Name, username, email, or phone"
          className="min-w-0 flex-1 rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          <Search size={17} />
          {loading ? "Searching…" : "Search"}
        </button>
      </form>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-4 text-sm text-red-600"
        >
          {error}
        </p>
      )}

      {searched && !loading && users.length === 0 && !error && (
        <p className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-muted">
          No matching accounts found.
        </p>
      )}

      <section aria-label="Search results" className="flex flex-col gap-3">
        {users.map((user) => (
          <article
            key={user.uid}
            className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold">{user.name}</h2>
                {user.isAdmin && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary">
                    <ShieldCheck size={13} />
                    Admin
                  </span>
                )}
                {user.disabled && (
                  <span className="rounded-full bg-red-500/10 px-2 py-1 text-[11px] font-semibold text-red-600">
                    Suspended
                  </span>
                )}
              </div>
              <p className="mt-1 truncate text-sm text-muted">
                {user.username ? `@${user.username}` : user.email}
                {user.username && user.email ? ` · ${user.email}` : ""}
              </p>
              <p className="mt-1 text-xs capitalize text-muted">
                {user.type}
                {user.verified ? " · Verified provider" : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={user.isAdmin || updatingUid === user.uid}
              onClick={() => setSuspended(user)}
              className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                user.disabled
                  ? "border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10"
                  : "border-red-500/30 text-red-600 hover:bg-red-500/10"
              }`}
            >
              {user.disabled ? (
                <UserRound size={16} />
              ) : (
                <UserRoundX size={16} />
              )}
              {updatingUid === user.uid
                ? "Saving…"
                : user.disabled
                  ? "Restore account"
                  : "Suspend account"}
            </button>
          </article>
        ))}
      </section>

      <ConfirmDialog
        open={Boolean(confirmSuspendUser)}
        title="Suspend this account?"
        message={
          confirmSuspendUser
            ? `Suspending ${confirmSuspendUser.name}'s account will sign them out and hide their public profile until restored.`
            : ""
        }
        confirmLabel="Suspend account"
        busy={Boolean(updatingUid)}
        onConfirm={async () => {
          const target = confirmSuspendUser;
          setConfirmSuspendUser(null);
          if (target) await setSuspended(target, true);
        }}
        onCancel={() => setConfirmSuspendUser(null)}
      />
    </main>
  );
}
