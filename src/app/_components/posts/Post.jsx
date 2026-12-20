"use client";

import {
  Archive,
  Check,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Repeat2,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import PostShareDialog from "@/app/home/PostShareDialog";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";

const EMPTY_ENGAGEMENT = {
  likeCount: 0,
  commentCount: 0,
  repostCount: 0,
  likedByMe: false,
  repostedByMe: false,
};

function getProfileHref(uid, currentUid) {
  if (currentUid && uid === currentUid) return "/profile";
  return `/profile/${encodeURIComponent(uid)}`;
}

function renderText(text, mentions = [], currentUid) {
  const mentionsByUsername = new Map(
    mentions.map((mention) => [mention.username.toLowerCase(), mention]),
  );
  return String(text)
    .split(/(@[A-Za-z0-9_]{2,30})/g)
    .map((part, index) => {
      if (!part.startsWith("@")) return part;
      const mention = mentionsByUsername.get(part.slice(1).toLowerCase());
      if (!mention) return part;
      return (
        <Link
          key={`${mention.uid}-${index}`}
          href={getProfileHref(mention.uid, currentUid)}
          className="font-semibold text-primary hover:underline"
        >
          {part}
        </Link>
      );
    });
}

function PostMedia({ post }) {
  const authorName =
    post.author?.name || post.author?.username || "Vitality Member";

  if (post.media?.provider === "bunny" && post.media.embedUrl) {
    return (
      <div className="relative mx-auto aspect-video max-h-[75dvh] w-full overflow-hidden bg-black">
        <iframe
          src={post.media.embedUrl}
          title={`${authorName}'s video`}
          className="absolute inset-0 size-full border-0"
          loading="lazy"
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="origin"
        />
      </div>
    );
  }

  if (post.media?.provider === "b2" && post.media.publicUrl) {
    return (
      <div className="w-full overflow-hidden bg-black/5 dark:bg-white/5">
        <Image
          src={post.media.publicUrl}
          alt={`Image shared by ${authorName}`}
          width={1200}
          height={900}
          sizes="(min-width: 640px) 600px, 100vw"
          unoptimized
          className="block h-auto max-h-[600px] w-full object-cover"
        />
      </div>
    );
  }

  return null;
}

function PostBody({ post, currentUid }) {
  return (
    <>
      {post.text && (
        <p className="whitespace-pre-wrap px-4 pb-4 text-sm leading-6 text-foreground">
          {renderText(post.text, post.mentions, currentUid)}
        </p>
      )}
      <PostMedia post={post} />
    </>
  );
}

export default function Post({
  post,
  currentUid,
  onLike,
  onComment,
  onRepost,
  onShare,
  onEngagementChange,
  pendingActions = {},
  viewerEngagementLoading = false,
  onFollow,
  isFollowing = false,
  followPending = false,
  onEdit,
  onArchive,
  isArchived = false,
  onDelete,
  className = "",
}) {
  const { user, loading: authLoading } = useApp();
  const router = useRouter();
  const [engagement, setEngagement] = useState({
    ...EMPTY_ENGAGEMENT,
    ...post.engagement,
  });
  const [activeAction, setActiveAction] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sharePost, setSharePost] = useState(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [managementPending, setManagementPending] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [reportPending, setReportPending] = useState(false);
  const optionsRef = useRef(null);
  const hasManagementOptions = Boolean(onEdit || onArchive || onDelete);
  const targetUid = post.interactionUid || post.uid;
  const targetPostId = post.interactionPostId || post.id;
  const canReportPost = Boolean(user && targetUid !== user.uid);
  const authorName =
    post.author?.name || post.author?.username || "Vitality Member";
  const profileHref = getProfileHref(post.uid, currentUid);
  const createdAt = new Date(post.createdAt);
  const dateTime = Number.isNaN(createdAt.getTime())
    ? undefined
    : createdAt.toISOString();
  const dateLabel = dateTime
    ? createdAt.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Recently";

  useEffect(() => {
    setEngagement({ ...EMPTY_ENGAGEMENT, ...post.engagement });
  }, [post.engagement]);

  useEffect(() => {
    if (!optionsOpen) return;

    function closeOptions(event) {
      if (!optionsRef.current?.contains(event.target)) setOptionsOpen(false);
    }

    function closeOptionsOnEscape(event) {
      if (event.key === "Escape") setOptionsOpen(false);
    }

    document.addEventListener("pointerdown", closeOptions);
    document.addEventListener("keydown", closeOptionsOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOptions);
      document.removeEventListener("keydown", closeOptionsOnEscape);
    };
  }, [optionsOpen]);

  async function runManagementAction(action) {
    if (!action || managementPending) return false;
    setManagementPending(true);
    setError("");
    try {
      await action();
      return true;
    } catch (actionError) {
      setError(actionError.message || "Could not update this post.");
      return false;
    } finally {
      setManagementPending(false);
    }
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    const saved = await runManagementAction(() => onEdit?.(post, editText));
    if (saved) setEditing(false);
  }

  async function handleReportSubmit(event) {
    event.preventDefault();
    if (!user || reportPending) return;

    setReportPending(true);
    setError("");
    setNotice("");
    try {
      const response = await authedFetch("/api/auth/reports", {
        method: "POST",
        body: JSON.stringify({
          uid: targetUid,
          postId: targetPostId,
          reason: reportReason,
          details: reportDetails,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not submit this report.");
      }
      setReporting(false);
      setReportDetails("");
      setNotice("Thanks. Your report has been sent for review.");
    } catch (reportError) {
      setError(reportError.message || "Could not submit this report.");
    } finally {
      setReportPending(false);
    }
  }

  async function handleInteraction(action, value) {
    if (!user || activeAction) return;
    setActiveAction(action);
    setError("");
    setNotice("");

    try {
      const handler = action === "like" ? onLike : onRepost;
      if (handler) {
        await handler(post, value);
        return;
      }

      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(targetUid)}/${encodeURIComponent(targetPostId)}/interactions`,
        {
          method: "POST",
          body: JSON.stringify({ action, value }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update this post.");
      }

      setEngagement(json.data.engagement);
      onEngagementChange?.(post, json.data.engagement);
      if (json.data.notificationWarning)
        setNotice(json.data.notificationWarning);
    } catch (actionError) {
      setError(actionError.message || "Could not update this post.");
    } finally {
      setActiveAction("");
    }
  }

  function handleComment() {
    if (!user) return;
    if (onComment) {
      onComment(post);
      return;
    }
    router.push(
      `/posts/${encodeURIComponent(targetUid)}/${encodeURIComponent(targetPostId)}?openComments=1`,
    );
  }

  function handleShare() {
    if (onShare) {
      onShare(post);
      return;
    }
    const content = post.sharedPost || post;
    setSharePost({
      target: { uid: targetUid, postId: targetPostId },
      title: `${content.author?.name || "Vitality"}'s post`,
      text: content.text || "Check out this post on Vitality.",
    });
  }

  return (
    <>
      <article
        id={`post-${post.uid}-${post.id}`}
        className={`overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_4px_12px_rgba(15,23,42,0.04)] ${className}`}
      >
        <header className="flex items-center gap-3 p-4">
          <Link
            href={profileHref}
            aria-label={`View ${authorName}'s profile`}
            className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-primary"
          >
            {post.author?.photo ? (
              <Image
                src={post.author.photo}
                alt=""
                fill
                sizes="40px"
                unoptimized
                className="object-cover"
              />
            ) : (
              <span className="text-sm font-bold">
                {authorName[0]?.toUpperCase() || <User size={18} />}
              </span>
            )}
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                href={profileHref}
                className="truncate text-sm font-bold text-foreground hover:underline"
              >
                {authorName}
              </Link>
              {post.author?.verified && (
                <ShieldCheck
                  size={15}
                  className="shrink-0 text-primary"
                  aria-label="Verified account"
                  title="Verified account"
                />
              )}
              {user && post.uid !== user.uid && onFollow && (
                <button
                  type="button"
                  onClick={() => onFollow(post.uid)}
                  disabled={followPending}
                  aria-label={
                    isFollowing
                      ? `Unfollow ${authorName}`
                      : `Follow ${authorName}`
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/30 px-2 py-1 text-[10px] font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-60"
                >
                  {isFollowing ? <Check size={12} /> : <UserPlus size={12} />}
                  {isFollowing ? "Following" : "Follow"}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted">
              {post.author?.username && (
                <span className="truncate">@{post.author.username}</span>
              )}
              {dateTime && (
                <>
                  {post.author?.username && <span aria-hidden="true">·</span>}
                  <time dateTime={dateTime}>{dateLabel}</time>
                </>
              )}
            </div>
          </div>
          {(hasManagementOptions || canReportPost) && (
            <div className="relative shrink-0" ref={optionsRef}>
              <button
                type="button"
                aria-label="Post options"
                aria-expanded={optionsOpen}
                title="Post options"
                onClick={() => setOptionsOpen((open) => !open)}
                className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-accent hover:text-foreground"
              >
                <MoreHorizontal size={20} />
              </button>
              {optionsOpen && (
                <div className="absolute right-0 top-full z-30 mt-1 min-w-48 rounded-xl border border-border bg-surface p-1.5 shadow-lg">
                  {onEdit && !post.sharedPost && (
                    <button
                      type="button"
                      disabled={managementPending}
                      onClick={() => {
                        setEditText(post.text || "");
                        setEditing(true);
                        setOptionsOpen(false);
                        setError("");
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-50"
                    >
                      <Pencil size={15} />
                      Edit post
                    </button>
                  )}
                  {onArchive && (
                    <button
                      type="button"
                      disabled={managementPending}
                      onClick={() => {
                        setOptionsOpen(false);
                        void runManagementAction(() =>
                          onArchive(post, isArchived),
                        );
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-50"
                    >
                      {isArchived ? (
                        <RotateCcw size={15} />
                      ) : (
                        <Archive size={15} />
                      )}
                      {isArchived ? "Restore from archive" : "Archive post"}
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      disabled={managementPending}
                      onClick={() => {
                        setOptionsOpen(false);
                        void runManagementAction(() => onDelete(post.id));
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      <Trash2 size={15} />
                      Delete post
                    </button>
                  )}
                  {canReportPost && (
                    <button
                      type="button"
                      onClick={() => {
                        setReporting(true);
                        setOptionsOpen(false);
                        setError("");
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-accent"
                    >
                      <Flag size={15} />
                      Report post
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </header>

        {post.sharedPost ? (
          <>
            <p className="flex items-center gap-1.5 px-4 pb-3 text-xs text-muted">
              <Repeat2 size={14} />
              Reposted
            </p>
            <div className="mx-4 mb-4 overflow-hidden rounded-xl border border-border">
              <div className="flex items-center gap-2 px-4 py-3">
                <Link
                  href={getProfileHref(post.sharedPost.uid, currentUid)}
                  className="truncate text-sm font-bold text-foreground hover:underline"
                >
                  {post.sharedPost.author?.name ||
                    post.sharedPost.author?.username ||
                    "Vitality Member"}
                </Link>
                {post.sharedPost.author?.verified && (
                  <ShieldCheck
                    size={14}
                    className="shrink-0 text-primary"
                    aria-label="Verified account"
                    title="Verified account"
                  />
                )}
              </div>
              <PostBody post={post.sharedPost} currentUid={currentUid} />
            </div>
          </>
        ) : (
          <PostBody post={post} currentUid={currentUid} />
        )}

        {!isArchived && (
          <div className="grid grid-cols-4 border-t border-border">
            <button
              type="button"
              onClick={() => handleInteraction("like", !engagement.likedByMe)}
              disabled={
                !user ||
                authLoading ||
                viewerEngagementLoading ||
                Boolean(activeAction) ||
                Boolean(pendingActions.like)
              }
              aria-pressed={engagement.likedByMe}
              className={`flex min-w-0 items-center justify-center gap-1 py-3 text-[11px] font-semibold transition hover:bg-accent disabled:opacity-50 sm:gap-1.5 sm:text-xs ${
                engagement.likedByMe ? "text-rose-600" : "text-muted"
              }`}
            >
              <Heart
                size={16}
                fill={engagement.likedByMe ? "currentColor" : "none"}
              />
              <span className="truncate">Like</span>
              {engagement.likeCount > 0 && (
                <span className="rounded-full bg-background px-1.5 py-0.5 text-[10px] leading-none">
                  {engagement.likeCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleComment}
              disabled={!user || authLoading}
              className="flex min-w-0 items-center justify-center gap-1 py-3 text-[11px] font-semibold text-muted transition hover:bg-accent disabled:opacity-50 sm:gap-1.5 sm:text-xs"
            >
              <MessageCircle size={16} />
              <span className="truncate">Comment</span>
              {engagement.commentCount > 0 && (
                <span className="rounded-full bg-background px-1.5 py-0.5 text-[10px] leading-none">
                  {engagement.commentCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                handleInteraction("repost", !engagement.repostedByMe)
              }
              disabled={
                !user ||
                authLoading ||
                viewerEngagementLoading ||
                Boolean(activeAction) ||
                Boolean(pendingActions.repost)
              }
              aria-pressed={engagement.repostedByMe}
              className={`flex min-w-0 items-center justify-center gap-1 py-3 text-[11px] font-semibold transition hover:bg-accent disabled:opacity-50 sm:gap-1.5 sm:text-xs ${
                engagement.repostedByMe ? "text-primary" : "text-muted"
              }`}
            >
              <Repeat2 size={16} />
              <span className="truncate">
                {engagement.repostedByMe ? "Reposted" : "Repost"}
              </span>
              {engagement.repostCount > 0 && (
                <span className="rounded-full bg-background px-1.5 py-0.5 text-[10px] leading-none">
                  {engagement.repostCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="flex min-w-0 items-center justify-center gap-1 py-3 text-[11px] font-semibold text-muted transition hover:bg-accent sm:gap-1.5 sm:text-xs"
            >
              <Share2 size={16} />
              <span className="truncate">Share</span>
            </button>
          </div>
        )}

        {(error || notice) && (
          <div className="border-t border-border px-4 py-2">
            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}
            {notice && <p className="text-xs text-muted">{notice}</p>}
          </div>
        )}
      </article>
      {sharePost && (
        <PostShareDialog post={sharePost} onClose={() => setSharePost(null)} />
      )}
      {editing && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-lg rounded-2xl border border-border bg-surface p-5 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`edit-post-title-${post.id}`}
          >
            <h2
              id={`edit-post-title-${post.id}`}
              className="text-lg font-bold text-foreground"
            >
              Edit post
            </h2>
            <textarea
              value={editText}
              onChange={(event) => setEditText(event.target.value)}
              maxLength={500}
              rows={5}
              aria-label="Post text"
              className="mt-4 w-full resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            />
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                disabled={managementPending}
                className="rounded-full border border-border px-4 py-2 text-sm font-semibold text-foreground hover:bg-accent disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={managementPending || editText.length > 500}
                className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {managementPending ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
      {reporting && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleReportSubmit}
            className="w-full max-w-lg rounded-2xl border border-border bg-surface p-5 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`report-post-title-${post.id}`}
          >
            <h2
              id={`report-post-title-${post.id}`}
              className="text-lg font-bold text-foreground"
            >
              Report post
            </h2>
            <p className="mt-1 text-sm text-muted">
              Tell us why this post should be reviewed.
            </p>
            <label className="mt-4 flex flex-col gap-1.5 text-sm font-semibold">
              Reason
              <select
                value={reportReason}
                onChange={(event) => setReportReason(event.target.value)}
                className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-foreground outline-none focus:border-primary"
              >
                <option value="spam">Spam</option>
                <option value="misinformation">Misinformation</option>
                <option value="harassment">Harassment</option>
                <option value="inappropriate">Inappropriate content</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="mt-3 flex flex-col gap-1.5 text-sm font-semibold">
              Additional details (optional)
              <textarea
                value={reportDetails}
                onChange={(event) => setReportDetails(event.target.value)}
                maxLength={500}
                rows={3}
                className="resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal text-foreground outline-none focus:border-primary"
              />
            </label>
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReporting(false)}
                disabled={reportPending}
                className="rounded-full border border-border px-4 py-2 text-sm font-semibold text-foreground hover:bg-accent disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportPending}
                className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {reportPending ? "Sending…" : "Submit report"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
