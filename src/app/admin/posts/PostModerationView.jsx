"use client";

import { Eye, EyeOff, FileText, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "@/app/_components/ui/ConfirmDialog";
import { authedFetch } from "@/lib/client/api";

function mediaLabel(media) {
  if (media?.provider === "bunny") return "Video";
  if (media?.provider === "b2") return "Image";
  return "";
}

export default function PostModerationView() {
  const [status, setStatus] = useState("active");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState("");
  const [confirmHidePost, setConfirmHidePost] = useState(null);
  const [error, setError] = useState("");

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ status });
      if (appliedQuery) params.set("q", appliedQuery);
      const response = await authedFetch(`/api/admin/posts?${params}`);
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not load posts.");
      }
      setPosts(json.data.posts);
    } catch (loadError) {
      setError(loadError.message || "Could not load posts.");
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, [status, appliedQuery]);

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  async function moderate(post, confirmed = false) {
    const action = status === "active" ? "hide" : "restore";
    if (action === "hide" && !confirmed) {
      setConfirmHidePost(post);
      return;
    }

    const key = `${post.uid}:${post.id}`;
    setPendingId(key);
    setError("");
    try {
      const response = await authedFetch(
        `/api/admin/posts/${encodeURIComponent(post.uid)}/${encodeURIComponent(post.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update this post.");
      }
      setPosts((current) =>
        current.filter(
          (entry) => entry.uid !== post.uid || entry.id !== post.id,
        ),
      );
    } catch (moderationError) {
      setError(moderationError.message || "Could not update this post.");
    } finally {
      setPendingId("");
    }
  }

  function applySearch(event) {
    event.preventDefault();
    setAppliedQuery(query.trim());
  }

  return (
    <main className="flex flex-col gap-6">
      <header>
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <FileText size={17} />
          Administration
        </div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          Post moderation
        </h1>
        <p className="mt-1 text-sm text-muted">
          Hide content from the network and restore it when appropriate.
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {["active", "hidden"].map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setStatus(item)}
            aria-pressed={status === item}
            className={`rounded-full px-4 py-2 text-sm font-semibold capitalize ${
              status === item
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            {item === "active" ? "Visible posts" : "Hidden posts"}
          </button>
        ))}
      </div>

      <form onSubmit={applySearch} className="flex gap-2">
        <label className="sr-only" htmlFor="admin-post-query">
          Search posts
        </label>
        <input
          id="admin-post-query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={100}
          placeholder="Search post text, author, or user ID"
          className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-4 py-3 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold hover:bg-accent"
        >
          <Search size={16} />
          Search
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
      {loading ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">
          Loading posts…
        </p>
      ) : posts.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-muted">
          No {status === "active" ? "visible" : "hidden"} posts found.
        </p>
      ) : (
        <section aria-label={`${status} posts`} className="flex flex-col gap-3">
          {posts.map((post) => {
            const key = `${post.uid}:${post.id}`;
            return (
              <article
                key={key}
                className="rounded-2xl border border-border bg-surface p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-bold">{post.author.name}</h2>
                    <p className="mt-0.5 text-xs text-muted">
                      {post.author.username
                        ? `@${post.author.username} · `
                        : ""}
                      {post.uid}
                    </p>
                  </div>
                  <time className="text-xs text-muted">
                    {new Date(post.createdAt).toLocaleString()}
                  </time>
                </div>
                {post.text && (
                  <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6">
                    {post.text}
                  </p>
                )}
                {mediaLabel(post.media) && (
                  <p className="mt-3 text-xs font-medium text-muted">
                    {mediaLabel(post.media)} attached
                  </p>
                )}
                <button
                  type="button"
                  disabled={pendingId === key}
                  onClick={() => moderate(post)}
                  className={`mt-4 inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50 ${
                    status === "active"
                      ? "border-red-500/30 text-red-600 hover:bg-red-500/10"
                      : "border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10"
                  }`}
                >
                  {status === "active" ? (
                    <EyeOff size={16} />
                  ) : (
                    <Eye size={16} />
                  )}
                  {pendingId === key
                    ? "Saving…"
                    : status === "active"
                      ? "Hide post"
                      : "Restore post"}
                </button>
              </article>
            );
          })}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(confirmHidePost)}
        title="Hide this post?"
        message="This post will be hidden from the network. You can restore it later from Hidden posts."
        confirmLabel="Hide post"
        busy={Boolean(pendingId)}
        onConfirm={async () => {
          const target = confirmHidePost;
          setConfirmHidePost(null);
          if (target) await moderate(target, true);
        }}
        onCancel={() => setConfirmHidePost(null)}
      />
    </main>
  );
}
