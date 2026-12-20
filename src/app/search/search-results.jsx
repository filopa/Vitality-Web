"use client";

import { Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import ProfileAvatar from "@/app/_components/profile/ProfileAvatar";
import { useApp } from "@/lib/AppProvider";
import { searchUsers } from "@/lib/client/user-search";
import { CARD } from "../_components/dashboard/ui/primitives";

export default function SearchResults({ initialQuery }) {
  const { user, loading: authLoading } = useApp();
  const userId = user?.uid;
  const [query, setQuery] = useState(initialQuery);
  const [roleFilter, setRoleFilter] = useState("all");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const text = initialQuery.trim();
    if (authLoading) return;
    if (!userId) {
      setResults([]);
      setError("");
      setLoading(false);
      return;
    }
    if (text.length < 2) {
      setResults([]);
      setError("");
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");
    searchUsers(text, {
      limit: 20,
      signal: controller.signal,
      includeSelf: true,
    })
      .then(setResults)
      .catch((searchError) => {
        if (searchError.name !== "AbortError") {
          setError(searchError.message || "Search failed. Please try again.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [initialQuery, authLoading, userId]);

  return (
    <>
      <search>
        <form action="/search" className="flex gap-2">
          <label htmlFor="people-search" className="sr-only">
            Search people
          </label>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              id="people-search"
              name="q"
              type="search"
              minLength={2}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name or @username"
              className="h-12 w-full rounded-full border border-border bg-surface pl-11 pr-4 text-sm outline-none focus:border-primary"
            />
          </div>
          <button
            type="submit"
            className="h-12 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground"
          >
            Search
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {[
            { id: "all", label: "All" },
            { id: "doctors", label: "Verified Doctors" },
            { id: "members", label: "Members" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                roleFilter === tab.id
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </search>

      {authLoading ? (
        <div className={`${CARD} p-8 text-center text-sm text-muted`}>
          Checking your sign-in…
        </div>
      ) : !user ? (
        <div className={`${CARD} p-8 text-center`}>
          <p className="text-sm text-muted">
            Sign in to search Vitality members.
          </p>
          <Link
            href={`/login?redirect=${encodeURIComponent(`/search?q=${encodeURIComponent(initialQuery)}`)}`}
            className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground"
          >
            Sign in
          </Link>
        </div>
      ) : initialQuery.trim().length < 2 ? (
        <div className={`${CARD} p-8 text-center text-sm text-muted`}>
          Enter at least 2 characters to search for a member.
        </div>
      ) : loading ? (
        <div className={`${CARD} p-8 text-center text-sm text-muted`}>
          Searching members…
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-600"
        >
          {error}
        </div>
      ) : results.length === 0 ? (
        <div className={`${CARD} p-8 text-center text-sm text-muted`}>
          No users found. Try a different name or username.
        </div>
      ) : (
        (() => {
          const visibleResults = results.filter((entry) => {
            if (roleFilter === "doctors") {
              return entry.type === "doctor" && entry.verified;
            }
            if (roleFilter === "members") {
              return !(entry.type === "doctor" && entry.verified);
            }
            return true;
          });
          if (visibleResults.length === 0) {
            return (
              <div className={`${CARD} p-8 text-center text-sm text-muted`}>
                No matching accounts in this category.
              </div>
            );
          }
          return (
            <>
              <p className="text-sm text-muted">
                {visibleResults.length}{" "}
                {visibleResults.length === 1 ? "user" : "users"} found
              </p>
              <ul className="grid gap-3 md:grid-cols-2">
                {visibleResults.map((user) => (
              <li key={user.uid}>
                <Link
                  href={`/profile/${encodeURIComponent(user.username || user.uid)}`}
                  className={`${CARD} flex items-center gap-3 border border-border/60 p-4 transition hover:border-primary/40 hover:bg-accent/40`}
                >
                  <ProfileAvatar
                    src={user.photoURL}
                    name={user.name || user.username}
                    className="size-12 shrink-0 rounded-full"
                    sizes="48px"
                    textClassName="text-base font-semibold"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {user.name || user.username || "Vitality member"}
                      </span>
                      {user.type === "doctor" && user.verified && (
                        <ShieldCheck
                          role="img"
                          aria-label="Verified account"
                          className="size-4 shrink-0 text-primary"
                        />
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {user.username ? `@${user.username}` : "Member"}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
          );
        })()
      )}
    </>
  );
}
