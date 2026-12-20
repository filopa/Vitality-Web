"use client";

import { useEffect, useState } from "react";
import Post from "@/app/_components/posts/Post";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";

const EMPTY_ENGAGEMENT = {
  likeCount: 0,
  commentCount: 0,
  repostCount: 0,
  likedByMe: false,
  repostedByMe: false,
};

export default function PublicProfilePosts({
  uid,
  name,
  initialPosts,
  initialCursor,
}) {
  const [posts, setPosts] = useState(initialPosts);
  const [nextCursor, setNextCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { user, loading: authLoading } = useApp();
  const [viewerEngagementUid, setViewerEngagementUid] = useState("");
  const viewerEngagementLoading =
    Boolean(user?.uid) && viewerEngagementUid !== user.uid;

  useEffect(() => {
    if (authLoading) return undefined;
    if (!user?.uid) {
      setViewerEngagementUid("");
      setPosts((current) =>
        current.map((post) => ({
          ...post,
          engagement: {
            ...(post.engagement || EMPTY_ENGAGEMENT),
            likedByMe: false,
            repostedByMe: false,
          },
        })),
      );
      return undefined;
    }

    let active = true;
    async function loadViewerEngagement() {
      try {
        const response = await authedFetch(
          `/api/public-profiles/${encodeURIComponent(uid)}/posts?viewer=1`,
          { cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(
            result.message || "Could not load post interactions.",
          );
        }
        if (!Array.isArray(result.data?.posts)) {
          throw new Error("The post interactions response was invalid.");
        }

        const engagementByPost = new Map(
          result.data.posts.map((post) => [post.id, post.engagement]),
        );
        if (active) {
          setPosts((current) =>
            current.map((post) => ({
              ...post,
              engagement: engagementByPost.get(post.id) || post.engagement,
            })),
          );
        }
      } catch (loadError) {
        if (active) {
          setError(loadError.message || "Could not load post interactions.");
        }
      } finally {
        if (active) setViewerEngagementUid(user.uid);
      }
    }

    loadViewerEngagement();
    return () => {
      active = false;
    };
  }, [authLoading, uid, user?.uid]);

  async function loadMore() {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError("");

    try {
      const url = `/api/public-profiles/${encodeURIComponent(uid)}/posts?before=${encodeURIComponent(nextCursor)}`;
      const response = user
        ? await authedFetch(url, { cache: "no-store" })
        : await fetch(url, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || "Could not load more posts.");
      }
      if (!Array.isArray(result.data?.posts)) {
        throw new Error("The posts response was invalid.");
      }

      setPosts((current) => [...current, ...result.data.posts]);
      setNextCursor(result.data.nextCursor);
    } catch (loadError) {
      setError(loadError.message || "Could not load more posts.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="profile-posts">
      <div>
        <h2
          id="profile-posts"
          className="text-xl font-bold tracking-tight text-foreground"
        >
          Posts
        </h2>
        <p className="text-xs text-muted">Public posts shared by {name}</p>
      </div>

      {posts.length ? (
        <div className="flex flex-col gap-4">
          {posts.map((post) => (
            <Post
              key={`${post.uid}-${post.id}`}
              post={post}
              currentUid={user?.uid}
              viewerEngagementLoading={viewerEngagementLoading}
              onEngagementChange={(updatedPost, engagement) =>
                setPosts((current) =>
                  current.map((item) =>
                    item.id === updatedPost.id ? { ...item, engagement } : item,
                  ),
                )
              }
            />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-border bg-surface px-4 py-8 text-center text-sm text-muted">
          No public posts yet.
        </p>
      )}

      {error && (
        <p role="alert" className="text-center text-sm text-red-600">
          {error}
        </p>
      )}
      {nextCursor && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loading}
          className="self-center rounded-full border border-border bg-surface px-5 py-2 text-sm font-semibold text-foreground transition hover:bg-accent disabled:opacity-60"
        >
          {loading ? "Loading..." : "Load more posts"}
        </button>
      )}
    </section>
  );
}
