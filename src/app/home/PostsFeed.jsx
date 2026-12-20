"use client";

import {
  ArrowLeft,
  Heart,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Post from "@/app/_components/posts/Post";
import ConfirmDialog from "@/app/_components/ui/ConfirmDialog";
import PostShareDialog from "@/app/home/PostShareDialog";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import {
  getPostDraftFile,
  removePostDraftFile,
  savePostDraftFile,
} from "@/lib/client/post-draft-storage";
import { uploadToStorage } from "@/lib/client/upload";
import MentionTextarea from "./MentionTextarea";

function postDraftKey(uid) {
  return `vitality:post-draft:${uid}`;
}

function isSameDraftFile(file, draft) {
  return (
    file &&
    draft &&
    file.name === draft.fileName &&
    file.size === draft.fileSize &&
    file.lastModified === draft.fileLastModified &&
    (!draft.fileType || file.type === draft.fileType) &&
    (draft.isVideo === undefined ||
      file.type.startsWith("video/") === draft.isVideo)
  );
}

function getPostTarget(post) {
  return {
    uid: post.interactionUid || post.uid,
    postId: post.interactionPostId || post.id,
  };
}

function getProfileHref(uid, currentUid) {
  if (currentUid && uid === currentUid) return "/profile";
  return `/profile/${encodeURIComponent(uid)}`;
}

function postTargetKey(uid, postId) {
  return JSON.stringify([uid, postId]);
}

function formatPostDate(value) {
  if (!value) return "Recently";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function renderMentionText(text, mentions = [], currentUid = "") {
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

function commentListKey(postKey, parentId) {
  return JSON.stringify([postKey, parentId || ""]);
}

function commentActionKey(postKey, parentId, commentId) {
  return JSON.stringify([postKey, parentId || "", commentId]);
}

function PostCommentsDialog({
  post,
  postKey,
  focusCommentId,
  focusParentCommentId,
  viewerUid,
  comments,
  loading,
  repliesByComment,
  loadingReplies,
  pendingCommentActions,
  value,
  onChange,
  onSubmit,
  onLoadReplies,
  onLike,
  onReplySubmit,
  onReplyDraftChange,
  onEdit,
  onDelete,
  submitting,
  error,
  onClose,
}) {
  const dialogRef = useRef(null);
  const [sort, setSort] = useState("relevant");
  const [expandedReplyIds, setExpandedReplyIds] = useState(new Set());
  const [replyingTo, setReplyingTo] = useState("");
  const [replyValue, setReplyValue] = useState("");
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState("");
  const focusScrolledRef = useRef(false);
  const sortedComments = [...comments].sort((a, b) => {
    if (sort === "newest") return b.createdAt - a.createdAt;
    return (
      (b.engagement?.likeCount || 0) +
        b.replyCount * 2 -
        ((a.engagement?.likeCount || 0) + a.replyCount * 2) ||
      b.createdAt - a.createdAt
    );
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  function toggleReplies(comment) {
    const expanded = expandedReplyIds.has(comment.id);
    setExpandedReplyIds((current) => {
      const next = new Set(current);
      if (expanded) next.delete(comment.id);
      else next.add(comment.id);
      return next;
    });
    const key = commentListKey(postKey, comment.id);
    if (!expanded && !Object.hasOwn(repliesByComment, key)) {
      onLoadReplies(comment);
    }
  }

  useEffect(() => {
    if (!focusCommentId || focusScrolledRef.current) return;

    if (focusParentCommentId) {
      const parent = comments.find(
        (comment) => comment.id === focusParentCommentId,
      );
      if (!parent) return;

      setExpandedReplyIds((current) =>
        current.has(parent.id) ? current : new Set(current).add(parent.id),
      );
      const repliesKey = commentListKey(postKey, parent.id);
      if (!Object.hasOwn(repliesByComment, repliesKey)) {
        if (!loadingReplies.has(repliesKey)) onLoadReplies(parent);
        return;
      }
      if (
        !repliesByComment[repliesKey].some(
          (reply) => reply.id === focusCommentId,
        )
      ) {
        return;
      }
    } else if (!comments.some((comment) => comment.id === focusCommentId)) {
      return;
    }

    const elementId = focusParentCommentId
      ? `post-comment-${focusParentCommentId}-${focusCommentId}`
      : `post-comment-root-${focusCommentId}`;
    const target = document.getElementById(elementId);
    if (target) {
      focusScrolledRef.current = true;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [
    comments,
    focusCommentId,
    focusParentCommentId,
    loadingReplies,
    onLoadReplies,
    postKey,
    repliesByComment,
  ]);

  async function submitReply(event, comment) {
    if (await onReplySubmit(event, comment.id, replyValue)) {
      setExpandedReplyIds((current) => new Set(current).add(comment.id));
      setReplyingTo("");
      setReplyValue("");
    }
  }

  async function submitEdit(event, comment, parentId) {
    event.preventDefault();
    if (await onEdit(comment, parentId, editValue)) setEditing(null);
  }

  function renderComment(comment, parentId = null, isReply = false) {
    const isEditing =
      editing?.id === comment.id && editing?.parentId === parentId;
    const actionKey = commentActionKey(postKey, parentId, comment.id);
    const repliesKey = commentListKey(postKey, comment.id);
    const replies = repliesByComment[repliesKey] || [];
    const expanded = expandedReplyIds.has(comment.id);
    const isOwnComment = comment.uid === viewerUid;
    const commentAuthorName =
      comment.author?.name || comment.author?.username || "Vitality Member";
    const commentAuthorPhoto =
      comment.author?.photo ||
      comment.author?.urlProfile ||
      comment.author?.photoURL ||
      "";

    return (
      <article
        key={comment.id}
        id={`post-comment-${parentId || "root"}-${comment.id}`}
        className={`rounded-xl bg-accent/50 px-3 py-2 ${
          isReply ? "ml-4 border-l-2 border-primary/30" : ""
        }`}
      >
        <div className="flex items-start gap-2">
          <Link
            href={getProfileHref(comment.uid, viewerUid)}
            aria-label={`View ${commentAuthorName}'s profile`}
            className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-primary"
          >
            {commentAuthorPhoto ? (
              <Image
                src={commentAuthorPhoto}
                alt=""
                fill
                sizes="36px"
                unoptimized
                className="object-cover"
              />
            ) : (
              <User size={16} aria-hidden="true" />
            )}
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <Link
                href={getProfileHref(comment.uid, viewerUid)}
                className="truncate text-xs font-bold text-foreground hover:underline"
              >
                {commentAuthorName}
              </Link>
              {comment.author?.verified && (
                <ShieldCheck
                  size={12}
                  className="shrink-0 text-primary"
                  aria-label="Verified account"
                  title="Verified account"
                />
              )}
              {comment.editedAt && (
                <span className="shrink-0 text-[10px] text-muted">Edited</span>
              )}
              <time className="ml-auto shrink-0 text-[10px] text-muted">
                {formatPostDate(comment.createdAt)}
              </time>
            </div>
            {comment.author?.username && (
              <p className="truncate text-[11px] text-muted">
                @{comment.author.username}
              </p>
            )}
          </div>
        </div>

        {isEditing ? (
          <form
            onSubmit={(event) => submitEdit(event, comment, parentId)}
            className="mt-2 flex flex-col gap-2"
          >
            <MentionTextarea
              value={editValue}
              onChange={setEditValue}
              maxLength={500}
              rows={2}
              placeholder="Edit comment… (type @ and 2 letters to mention)"
              ariaLabel="Edit your comment"
              disabled={pendingCommentActions.has(actionKey)}
              suggestionsAbove
              className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-full px-3 py-1.5 text-xs font-semibold text-muted hover:bg-accent"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  !editValue.trim() || pendingCommentActions.has(actionKey)
                }
                className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-foreground">
            {renderMentionText(comment.text, comment.mentions, viewerUid)}
          </p>
        )}

        {!isEditing && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => onLike(comment, parentId)}
              disabled={pendingCommentActions.has(actionKey)}
              aria-pressed={comment.engagement?.likedByMe === true}
              aria-label="Like comment"
              className={`text-xs font-semibold transition disabled:opacity-50 ${
                comment.engagement?.likedByMe ? "text-primary" : "text-muted"
              }`}
            >
              <Heart
                size={13}
                className="mr-1 inline"
                fill={comment.engagement?.likedByMe ? "currentColor" : "none"}
              />
              Like
              {comment.engagement?.likeCount > 0 &&
                ` · ${comment.engagement.likeCount}`}
            </button>
            {!isReply && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo((current) =>
                      current === comment.id ? "" : comment.id,
                    );
                    setReplyValue("");
                  }}
                  aria-expanded={replyingTo === comment.id}
                  className="text-xs font-semibold text-muted hover:text-foreground"
                >
                  Reply
                </button>
                {comment.replyCount > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleReplies(comment)}
                    disabled={loadingReplies.has(repliesKey)}
                    aria-expanded={expanded}
                    className="text-xs font-semibold text-primary disabled:opacity-50"
                  >
                    {loadingReplies.has(repliesKey)
                      ? "Loading replies…"
                      : expanded
                        ? "Hide replies"
                        : `View ${comment.replyCount} ${
                            comment.replyCount === 1 ? "reply" : "replies"
                          }`}
                  </button>
                )}
              </>
            )}
            {isOwnComment && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditing({ id: comment.id, parentId });
                    setEditValue(comment.text);
                  }}
                  className="text-xs font-semibold text-muted hover:text-foreground"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(comment, parentId)}
                  disabled={pendingCommentActions.has(actionKey)}
                  className="text-xs font-semibold text-red-600 hover:text-red-700"
                >
                  Delete
                </button>
              </>
            )}
          </div>
        )}

        {!isReply && replyingTo === comment.id && (
          <form
            onSubmit={(event) => submitReply(event, comment)}
            className="mt-3 flex items-end gap-2"
          >
            <MentionTextarea
              value={replyValue}
              onChange={(nextValue) => {
                onReplyDraftChange(comment.id);
                setReplyValue(nextValue);
              }}
              maxLength={500}
              rows={2}
              placeholder="Reply… (type @ and 2 letters to mention)"
              ariaLabel="Write a reply"
              disabled={submitting}
              suggestionsAbove
              containerClassName="min-w-0 flex-1"
              className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!replyValue.trim() || submitting}
              className="shrink-0 rounded-full bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              Reply
            </button>
          </form>
        )}

        {!isReply && expanded && (
          <div className="mt-3 flex flex-col gap-2">
            {replies.map((reply) => renderComment(reply, comment.id, true))}
            {replies.length === 0 && !loadingReplies.has(repliesKey) && (
              <p className="pl-4 text-xs text-muted">No replies yet.</p>
            )}
          </div>
        )}
      </article>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="post-comments-heading"
      onCancel={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-none border-0 bg-transparent p-0 text-foreground backdrop:bg-black/55 backdrop:backdrop-blur-sm"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close comments"
        className="absolute inset-0 cursor-default border-0 bg-transparent p-0"
      />
      <div className="relative z-10 mx-auto my-4 flex h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl flex-col rounded-2xl bg-surface sm:my-[5dvh] sm:h-[90dvh] sm:max-h-[850px] sm:w-full sm:border sm:border-border">
        <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 id="post-comments-heading" className="font-bold">
              Comments
            </h2>
            <p className="text-xs text-muted">
              {post.engagement?.commentCount ?? comments.length}{" "}
              {(post.engagement?.commentCount ?? comments.length) === 1
                ? "comment"
                : "comments"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comments"
            className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-accent hover:text-foreground"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {loading ? (
            <p className="py-6 text-center text-sm text-muted">
              Loading comments…
            </p>
          ) : error && comments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">
              Could not load comments. Close this window and open it again to
              retry.
            </p>
          ) : comments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">
              No comments yet. Start the conversation.
            </p>
          ) : (
            <>
              <div className="mb-3 flex justify-end">
                <label className="flex items-center gap-2 text-xs text-muted">
                  Sort comments
                  <select
                    value={sort}
                    onChange={(event) => setSort(event.target.value)}
                    className="rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground"
                  >
                    <option value="relevant">Most relevant</option>
                    <option value="newest">Most recent</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-col gap-3">
                {sortedComments.map((comment) => renderComment(comment))}
              </div>
            </>
          )}
        </div>

        <form
          onSubmit={onSubmit}
          className="flex shrink-0 items-end gap-2 border-t border-border p-3"
        >
          <MentionTextarea
            value={value}
            onChange={onChange}
            maxLength={500}
            rows={2}
            placeholder="Comment… (type @ and 2 letters to mention)"
            ariaLabel="Write a comment"
            disabled={submitting}
            containerClassName="min-w-0 flex-1"
            suggestionsAbove
            className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!value.trim() || submitting}
            className="shrink-0 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
          >
            {submitting ? "Sending…" : "Send"}
          </button>
        </form>
        {error && (
          <p role="alert" className="shrink-0 px-4 pb-3 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}

async function uploadPostFile({
  file,
  text,
  resumeDraft,
  filePersisted,
  saveDraft,
  onProgress,
}) {
  const isVideo = file.type.startsWith("video/");
  if (isVideo && !filePersisted) {
    throw new Error("Save the video draft in this browser before uploading.");
  }

  const matchingDraft = isVideo && isSameDraftFile(file, resumeDraft);
  const draft = {
    text,
    fileName: file.name,
    fileSize: file.size,
    fileLastModified: file.lastModified,
    fileType: file.type,
    isVideo,
    ...(matchingDraft && resumeDraft.videoId
      ? { videoId: resumeDraft.videoId }
      : {}),
    ...(isVideo ? { uploadStarted: true } : {}),
  };
  if (!saveDraft(draft)) {
    throw new Error("Could not save your upload so it can be resumed.");
  }

  const media = await uploadToStorage({
    kind: isVideo ? "post-video" : "post-image",
    file,
    resumeVideoId: draft.videoId,
    onProgress,
    onUploadPrepared: (upload) => {
      if (
        upload.provider === "bunny" &&
        !saveDraft({ ...draft, videoId: upload.videoId, uploadStarted: true })
      ) {
        throw new Error("Could not save the video upload for recovery.");
      }
    },
  });

  if (media.provider === "bunny") {
    if (
      !saveDraft({
        ...draft,
        videoId: media.videoId,
        uploadedMedia: media,
        uploadStarted: false,
      })
    ) {
      throw new Error("Could not save the completed video for recovery.");
    }
  }

  return media;
}

export default function PostsFeed({
  singlePostTarget = null,
  focusCommentId = "",
  focusParentCommentId = "",
  openComments = false,
}) {
  const { user, loading: authLoading } = useApp();
  const singleUid = singlePostTarget?.uid || "";
  const singlePostId = singlePostTarget?.postId || "";
  const isSinglePost = Boolean(singleUid && singlePostId);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [feedFilter, setFeedFilter] = useState("all");
  const [postText, setPostText] = useState("");
  const [postFile, setPostFile] = useState(null);
  const [filePersisting, setFilePersisting] = useState(false);
  const [filePersisted, setFilePersisted] = useState(false);
  const [resumeDraft, setResumeDraft] = useState(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [autoResumePending, setAutoResumePending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [posting, setPosting] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [followError, setFollowError] = useState("");
  const [interactionError, setInteractionError] = useState("");
  const [interactionNotice, setInteractionNotice] = useState("");
  const [followedUids, setFollowedUids] = useState(new Set());
  const [pendingFollowUids, setPendingFollowUids] = useState(new Set());
  const [pendingPostActions, setPendingPostActions] = useState(new Set());
  const [activeCommentsKey, setActiveCommentsKey] = useState(null);
  const [commentsByPost, setCommentsByPost] = useState({});
  const [repliesByComment, setRepliesByComment] = useState({});
  const [loadingComments, setLoadingComments] = useState(new Set());
  const [loadingReplies, setLoadingReplies] = useState(new Set());
  const [pendingCommentActions, setPendingCommentActions] = useState(new Set());
  const [commentDrafts, setCommentDrafts] = useState({});
  const [commentRequestIds, setCommentRequestIds] = useState({});
  const [submittingCommentKey, setSubmittingCommentKey] = useState("");
  const [confirmDeleteComment, setConfirmDeleteComment] = useState(null);
  const [sharePost, setSharePost] = useState(null);
  const focusHandledRef = useRef("");
  const openCommentsHandledRef = useRef("");

  useEffect(() => {
    let active = true;

    if (isSinglePost) {
      setDraftLoaded(true);
      return () => {
        active = false;
      };
    }

    if (!user?.uid) {
      setDraftLoaded(false);
      setResumeDraft(null);
      setPostText("");
      setPostFile(null);
      setFilePersisting(false);
      setFilePersisted(false);
      setAutoResumePending(false);
      return () => {
        active = false;
      };
    }

    setDraftLoaded(false);
    setPostText("");
    setPostFile(null);
    setFilePersisting(false);
    setFilePersisted(false);
    setResumeDraft(null);
    setComposerOpen(false);
    setAutoResumePending(false);

    async function restoreDraft() {
      try {
        const saved = window.sessionStorage.getItem(postDraftKey(user.uid));
        if (saved) {
          const draft = JSON.parse(saved);
          if (!draft || typeof draft !== "object") {
            throw new Error("The saved post draft was invalid.");
          }
          setResumeDraft(draft);
          setPostText(typeof draft.text === "string" ? draft.text : "");
          setComposerOpen(true);

          if (draft.isVideo && draft.fileName) {
            const storedFile = await getPostDraftFile(user.uid);
            if (active && storedFile) {
              const file =
                storedFile instanceof File
                  ? storedFile
                  : new File([storedFile], draft.fileName, {
                      type: storedFile.type || "",
                      lastModified: draft.fileLastModified ?? Date.now(),
                    });
              if (isSameDraftFile(file, draft)) {
                setPostFile(file);
                setFilePersisted(true);
                setAutoResumePending(Boolean(draft.uploadStarted));
              }
            }
          }
        }
      } catch (draftError) {
        console.error("Could not restore the post draft:", draftError);
        if (active) setComposerError("The saved draft could not be restored.");
      } finally {
        if (active) setDraftLoaded(true);
      }
    }

    restoreDraft();
    return () => {
      active = false;
    };
  }, [isSinglePost, user?.uid]);

  const saveDraft = useCallback(
    (draft) => {
      if (!user?.uid) return false;
      try {
        if (!draft.text && !draft.fileName && !draft.uploadedMedia) {
          window.sessionStorage.removeItem(postDraftKey(user.uid));
          setResumeDraft(null);
          return true;
        }
        window.sessionStorage.setItem(
          postDraftKey(user.uid),
          JSON.stringify(draft),
        );
        setResumeDraft(draft);
        return true;
      } catch (draftError) {
        console.error("Could not save the post draft:", draftError);
        setComposerError("Your draft could not be saved for recovery.");
        return false;
      }
    },
    [user?.uid],
  );

  async function clearDraft() {
    const hadVideoDraft = Boolean(
      postFile?.type.startsWith("video/") || resumeDraft?.isVideo,
    );
    let cleared = true;

    try {
      if (user?.uid) {
        window.sessionStorage.removeItem(postDraftKey(user.uid));
      }
    } catch (draftError) {
      console.error("Could not clear the published post draft:", draftError);
      setComposerError(
        "The post was published, but the draft could not be cleared.",
      );
      cleared = false;
    }

    if (user?.uid && hadVideoDraft) {
      try {
        await removePostDraftFile(user.uid);
      } catch (draftError) {
        console.error("Could not remove the stored video draft:", draftError);
        setComposerError(
          "The post was published, but its saved video could not be removed from this browser.",
        );
        cleared = false;
      }
    }

    setResumeDraft(null);
    setPostText("");
    setPostFile(null);
    setFilePersisted(false);
    setAutoResumePending(false);
    return cleared;
  }

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    if (reloadKey > 0) setError("");

    let active = true;
    let requestInFlight = false;

    const loadPosts = async (initialLoad = false) => {
      if (requestInFlight) return;
      requestInFlight = true;
      if (initialLoad && active) setLoading(true);

      try {
        const endpoint = isSinglePost
          ? `/api/auth/posts/${encodeURIComponent(singleUid)}/${encodeURIComponent(singlePostId)}`
          : "/api/auth/feed";
        const response = await authedFetch(endpoint);
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load posts.");
        }
        const loadedPosts = isSinglePost
          ? json.data?.post
            ? [json.data.post]
            : null
          : json.data?.posts;
        if (!Array.isArray(loadedPosts)) {
          throw new Error("The posts response was invalid.");
        }

        if (active) {
          setPosts(loadedPosts);
          setFollowedUids(
            new Set(
              loadedPosts
                .filter((post) => post.author?.isFollowing)
                .map((post) => post.uid),
            ),
          );
          setError("");
        }
      } catch (loadError) {
        if (active) setError(loadError.message || "Could not load posts.");
      } finally {
        requestInFlight = false;
        if (active && initialLoad) setLoading(false);
      }
    };

    loadPosts(true);
    const intervalId = setInterval(() => loadPosts(), 30000);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [authLoading, isSinglePost, reloadKey, singlePostId, singleUid, user]);

  function handlePostTextChange(value) {
    setPostText(value);
    if (!draftLoaded) return;

    const nextDraft = { ...(resumeDraft || {}), text: value };
    if (value || nextDraft.fileName || nextDraft.uploadedMedia) {
      saveDraft(nextDraft);
    } else {
      saveDraft({ text: "" });
    }
  }

  async function handlePostFileChange(event) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    setPostFile(file);
    setUploadProgress(0);
    setComposerError("");
    setAutoResumePending(false);
    if (!file) return;

    const nextDraft = isSameDraftFile(file, resumeDraft)
      ? { ...resumeDraft, text: postText }
      : {
          text: postText,
          fileName: file.name,
          fileSize: file.size,
          fileLastModified: file.lastModified,
          fileType: file.type,
          isVideo: file.type.startsWith("video/"),
        };
    if (!saveDraft(nextDraft)) {
      setFilePersisted(false);
      return;
    }

    if (file.type.startsWith("video/")) {
      setFilePersisted(false);
      setFilePersisting(true);
      try {
        await savePostDraftFile(user.uid, file);
        setFilePersisted(true);
      } catch (storageError) {
        console.error("Could not store the video draft:", storageError);
        setComposerError(
          "This browser could not save the video for refresh recovery. Free up browser storage or choose another video.",
        );
      } finally {
        setFilePersisting(false);
      }
      return;
    }

    setFilePersisted(true);
    if (resumeDraft?.isVideo && user?.uid) {
      try {
        await removePostDraftFile(user.uid);
      } catch (storageError) {
        console.error(
          "Could not remove the previous video draft:",
          storageError,
        );
        setComposerError(
          "The previous video draft could not be removed from this browser.",
        );
      }
    }
  }

  async function handleFollowToggle(uid) {
    if (!user || uid === user.uid) return;
    const isFollowing = followedUids.has(uid);
    setFollowError("");
    setPendingFollowUids((current) => new Set(current).add(uid));

    try {
      const response = await authedFetch(
        isFollowing
          ? `/api/auth/user/follow?targetUid=${encodeURIComponent(uid)}`
          : "/api/auth/user/follow",
        {
          method: isFollowing ? "DELETE" : "POST",
          ...(!isFollowing ? { body: JSON.stringify({ targetUid: uid }) } : {}),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update follow status.");
      }

      setFollowedUids((current) => {
        const next = new Set(current);
        if (isFollowing) next.delete(uid);
        else next.add(uid);
        return next;
      });
    } catch (followActionError) {
      setFollowError(
        followActionError.message || "Could not update follow status.",
      );
    } finally {
      setPendingFollowUids((current) => {
        const next = new Set(current);
        next.delete(uid);
        return next;
      });
    }
  }

  const applyEngagement = useCallback((target, engagement) => {
    const targetKey = postTargetKey(target.uid, target.postId);
    setPosts((current) =>
      current.map((post) =>
        postTargetKey(getPostTarget(post).uid, getPostTarget(post).postId) ===
        targetKey
          ? { ...post, engagement }
          : post,
      ),
    );
  }, []);

  async function handlePostAction(post, action, value) {
    if (!user) return;
    const target = getPostTarget(post);
    const targetKey = postTargetKey(target.uid, target.postId);
    const pendingKey = JSON.stringify([targetKey, action]);
    setInteractionError("");
    setInteractionNotice("");
    setPendingPostActions((current) => new Set(current).add(pendingKey));

    try {
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/interactions`,
        {
          method: "POST",
          body: JSON.stringify({ action, value }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not update this post.");
      }

      applyEngagement(target, json.data.engagement);
      if (json.data.notificationWarning) {
        setInteractionNotice(json.data.notificationWarning);
      }
      if (action === "repost") setReloadKey((key) => key + 1);
    } catch (actionError) {
      setInteractionError(actionError.message || "Could not update this post.");
    } finally {
      setPendingPostActions((current) => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  }

  const handleToggleComments = useCallback(
    async (post) => {
      if (!user) return;
      const target = getPostTarget(post);
      const targetKey = postTargetKey(target.uid, target.postId);
      setInteractionError("");
      if (activeCommentsKey === targetKey) {
        setActiveCommentsKey(null);
        return;
      }
      setActiveCommentsKey(targetKey);

      setLoadingComments((current) => new Set(current).add(targetKey));
      try {
        const response = await authedFetch(
          `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/comments`,
        );
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load comments.");
        }
        if (!Array.isArray(json.data?.comments)) {
          throw new Error("The comments response was invalid.");
        }
        setCommentsByPost((current) => ({
          ...current,
          [targetKey]: json.data.comments,
        }));
        applyEngagement(target, json.data.engagement);
      } catch (commentsError) {
        setInteractionError(
          commentsError.message || "Could not load comments.",
        );
      } finally {
        setLoadingComments((current) => {
          const next = new Set(current);
          next.delete(targetKey);
          return next;
        });
      }
    },
    [activeCommentsKey, applyEngagement, commentsByPost, user],
  );

  useEffect(() => {
    if (
      !isSinglePost ||
      !focusCommentId ||
      !user?.uid ||
      loading ||
      focusHandledRef.current ===
        `${singleUid}:${singlePostId}:${focusCommentId}:${focusParentCommentId}`
    ) {
      return;
    }

    const post = posts.find(
      (item) => item.uid === singleUid && item.id === singlePostId,
    );
    if (!post) return;

    focusHandledRef.current = `${singleUid}:${singlePostId}:${focusCommentId}:${focusParentCommentId}`;
    void handleToggleComments(post);
  }, [
    focusCommentId,
    focusParentCommentId,
    handleToggleComments,
    isSinglePost,
    loading,
    posts,
    singlePostId,
    singleUid,
    user?.uid,
  ]);

  useEffect(() => {
    const targetKey = `${singleUid}:${singlePostId}`;
    if (
      !isSinglePost ||
      !openComments ||
      !user?.uid ||
      loading ||
      openCommentsHandledRef.current === targetKey
    ) {
      return;
    }

    const post = posts.find(
      (item) => item.uid === singleUid && item.id === singlePostId,
    );
    if (!post) return;

    openCommentsHandledRef.current = targetKey;
    void handleToggleComments(post);
  }, [
    handleToggleComments,
    isSinglePost,
    loading,
    openComments,
    posts,
    singlePostId,
    singleUid,
    user?.uid,
  ]);

  async function handleLoadReplies(post, parentComment) {
    const target = getPostTarget(post);
    const targetKey = postTargetKey(target.uid, target.postId);
    const repliesKey = commentListKey(targetKey, parentComment.id);
    if (
      Object.hasOwn(repliesByComment, repliesKey) ||
      loadingReplies.has(repliesKey)
    ) {
      return;
    }

    setLoadingReplies((current) => new Set(current).add(repliesKey));
    try {
      const params = new URLSearchParams({
        parentId: parentComment.id,
        sort: "newest",
      });
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/comments?${params}`,
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not load replies.");
      }
      if (!Array.isArray(json.data?.comments)) {
        throw new Error("The replies response was invalid.");
      }
      setRepliesByComment((current) => ({
        ...current,
        [repliesKey]: json.data.comments,
      }));
    } catch (repliesError) {
      setInteractionError(repliesError.message || "Could not load replies.");
    } finally {
      setLoadingReplies((current) => {
        const next = new Set(current);
        next.delete(repliesKey);
        return next;
      });
    }
  }

  function updateCommentInState(targetKey, parentId, commentId, update) {
    if (parentId) {
      const key = commentListKey(targetKey, parentId);
      setRepliesByComment((current) => ({
        ...current,
        [key]: (current[key] || []).map((comment) =>
          comment.id === commentId ? update(comment) : comment,
        ),
      }));
      return;
    }
    setCommentsByPost((current) => ({
      ...current,
      [targetKey]: (current[targetKey] || []).map((comment) =>
        comment.id === commentId ? update(comment) : comment,
      ),
    }));
  }

  async function handleCommentSubmit(
    event,
    post,
    parentId = null,
    textOverride,
  ) {
    event.preventDefault();
    if (!user) return false;
    const target = getPostTarget(post);
    const targetKey = postTargetKey(target.uid, target.postId);
    const requestKey = parentId
      ? commentListKey(targetKey, parentId)
      : targetKey;
    const text = String(textOverride ?? commentDrafts[targetKey] ?? "").trim();
    if (!text || submittingCommentKey) return false;

    const commentId =
      commentRequestIds[requestKey] ||
      globalThis.crypto?.randomUUID?.() ||
      `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    setCommentRequestIds((current) => ({
      ...current,
      [requestKey]: commentId,
    }));
    setSubmittingCommentKey(requestKey);
    setInteractionError("");

    try {
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({
            commentId,
            text,
            ...(parentId ? { parentId } : {}),
          }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not add your comment.");
      }
      if (
        typeof json.data?.comment?.id !== "string" ||
        !json.data?.engagement
      ) {
        throw new Error("The comment response was invalid.");
      }
      const savedComment = {
        ...json.data.comment,
        engagement: json.data.commentEngagement || {
          likeCount: 0,
          likedByMe: false,
        },
      };

      if (parentId) {
        const repliesKey = commentListKey(targetKey, parentId);
        const alreadyLoaded = Object.hasOwn(repliesByComment, repliesKey);
        const parentComment = (commentsByPost[targetKey] || []).find(
          (comment) => comment.id === parentId,
        );
        if (alreadyLoaded || !parentComment?.replyCount) {
          setRepliesByComment((current) => {
            const replies = current[repliesKey] || [];
            return {
              ...current,
              [repliesKey]: replies.some(
                (comment) => comment.id === savedComment.id,
              )
                ? replies
                : [...replies, savedComment],
            };
          });
        } else {
          // Existing replies were not yet fetched; load the full thread so prior replies aren't hidden.
          void handleLoadReplies(post, parentComment);
        }
        setCommentsByPost((current) => ({
          ...current,
          [targetKey]: (current[targetKey] || []).map((comment) =>
            comment.id === parentId
              ? {
                  ...comment,
                  replyCount:
                    json.data.parentReplyCount ??
                    Math.max(0, comment.replyCount + 1),
                }
              : comment,
          ),
        }));
      } else {
        setCommentsByPost((current) => {
          const comments = current[targetKey] || [];
          return {
            ...current,
            [targetKey]: comments.some(
              (comment) => comment.id === savedComment.id,
            )
              ? comments
              : [...comments, savedComment],
          };
        });
        setCommentDrafts((current) => ({ ...current, [targetKey]: "" }));
      }
      setCommentRequestIds((current) => {
        const next = { ...current };
        delete next[requestKey];
        return next;
      });
      applyEngagement(target, json.data.engagement);
      return true;
    } catch (commentError) {
      setInteractionError(
        commentError.message || "Could not add your comment.",
      );
      return false;
    } finally {
      setSubmittingCommentKey("");
    }
  }

  async function handleCommentLike(post, comment, parentId) {
    if (!user) return;
    const target = getPostTarget(post);
    const targetKey = postTargetKey(target.uid, target.postId);
    const pendingKey = commentActionKey(targetKey, parentId, comment.id);
    setPendingCommentActions((current) => new Set(current).add(pendingKey));
    setInteractionError("");

    try {
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/comments/${encodeURIComponent(comment.id)}/interactions`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "like",
            value: !comment.engagement?.likedByMe,
            ...(parentId ? { parentId } : {}),
          }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not react to this comment.");
      }
      if (!json.data?.engagement) {
        throw new Error("The comment reaction response was invalid.");
      }
      updateCommentInState(targetKey, parentId, comment.id, (current) => ({
        ...current,
        engagement: json.data.engagement,
      }));
      if (json.data.notificationWarning) {
        setInteractionNotice(json.data.notificationWarning);
      }
    } catch (likeError) {
      setInteractionError(
        likeError.message || "Could not react to this comment.",
      );
    } finally {
      setPendingCommentActions((current) => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  }

  async function handleCommentEdit(post, comment, parentId, text) {
    const target = getPostTarget(post);
    const targetKey = postTargetKey(target.uid, target.postId);
    const pendingKey = commentActionKey(targetKey, parentId, comment.id);
    setPendingCommentActions((current) => new Set(current).add(pendingKey));
    setInteractionError("");
    try {
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/comments/${encodeURIComponent(comment.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ text, ...(parentId ? { parentId } : {}) }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not edit this comment.");
      }
      if (!json.data?.comment) {
        throw new Error("The edited comment response was invalid.");
      }
      updateCommentInState(targetKey, parentId, comment.id, (current) => ({
        ...current,
        ...json.data.comment,
        engagement: current.engagement,
      }));
      return true;
    } catch (editError) {
      setInteractionError(editError.message || "Could not edit this comment.");
      return false;
    } finally {
      setPendingCommentActions((current) => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  }

  function handleCommentDelete(post, comment, parentId) {
    setConfirmDeleteComment({ post, comment, parentId });
  }

  async function executeCommentDelete() {
    if (!confirmDeleteComment) return;
    const { post, comment, parentId } = confirmDeleteComment;
    const target = getPostTarget(post);
    const targetKey = postTargetKey(target.uid, target.postId);
    const pendingKey = commentActionKey(targetKey, parentId, comment.id);
    setPendingCommentActions((current) => new Set(current).add(pendingKey));
    setInteractionError("");
    try {
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(target.uid)}/${encodeURIComponent(target.postId)}/comments/${encodeURIComponent(comment.id)}`,
        {
          method: "DELETE",
          body: JSON.stringify({ ...(parentId ? { parentId } : {}) }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not delete this comment.");
      }
      if (!json.data?.engagement) {
        throw new Error("The deleted comment response was invalid.");
      }

      if (parentId) {
        const repliesKey = commentListKey(targetKey, parentId);
        setRepliesByComment((current) => ({
          ...current,
          [repliesKey]: (current[repliesKey] || []).filter(
            (item) => item.id !== comment.id,
          ),
        }));
        setCommentsByPost((current) => ({
          ...current,
          [targetKey]: (current[targetKey] || []).map((item) =>
            item.id === parentId
              ? {
                  ...item,
                  replyCount:
                    json.data.parentReplyCount ??
                    Math.max(0, item.replyCount - 1),
                }
              : item,
          ),
        }));
      } else {
        setCommentsByPost((current) => ({
          ...current,
          [targetKey]: (current[targetKey] || []).filter(
            (item) => item.id !== comment.id,
          ),
        }));
        setRepliesByComment((current) => {
          const next = { ...current };
          delete next[commentListKey(targetKey, comment.id)];
          return next;
        });
      }
      applyEngagement(target, json.data.engagement);
      setConfirmDeleteComment(null);
    } catch (deleteError) {
      setInteractionError(
        deleteError.message || "Could not delete this comment.",
      );
    } finally {
      setPendingCommentActions((current) => {
        const next = new Set(current);
        next.delete(pendingKey);
        return next;
      });
    }
  }

  async function handleSharePost(post) {
    const target = getPostTarget(post);
    const content = post.sharedPost || post;
    setSharePost({
      target,
      title: `${content.author?.name || "Vitality"}'s post`,
      text: content.text || "Check out this post on Vitality.",
    });
  }

  async function handleCreatePost(event) {
    event.preventDefault();
    const hasUploadedDraftMedia = Boolean(resumeDraft?.uploadedMedia);
    if (filePersisting) return;
    if (resumeDraft?.fileName && !postFile && !hasUploadedDraftMedia) {
      setComposerError("Select the same file to resume your post.");
      return;
    }
    if (!postText.trim() && !postFile && !hasUploadedDraftMedia) {
      setComposerError("Write a post or attach a photo or video.");
      return;
    }

    setComposerError("");
    setPosting(true);
    try {
      let media = resumeDraft?.uploadedMedia || null;
      if (postFile && !media) {
        media = await uploadPostFile({
          file: postFile,
          text: postText,
          resumeDraft,
          filePersisted,
          saveDraft,
          onProgress: setUploadProgress,
        });
      }

      const response = await authedFetch("/api/auth/posts", {
        method: "POST",
        body: JSON.stringify({ text: postText, media }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not publish the post.");
      }

      const draftCleared = await clearDraft();
      setUploadProgress(0);
      setComposerOpen(!draftCleared);
      setReloadKey((key) => key + 1);
    } catch (postError) {
      setComposerError(postError.message || "Could not publish the post.");
    } finally {
      setPosting(false);
    }
  }

  useEffect(() => {
    if (
      isSinglePost ||
      !autoResumePending ||
      !draftLoaded ||
      !postFile ||
      !filePersisted ||
      posting
    ) {
      return;
    }

    setAutoResumePending(false);
    setPosting(true);
    setComposerError("");
    uploadPostFile({
      file: postFile,
      text: postText,
      resumeDraft,
      filePersisted,
      saveDraft,
      onProgress: setUploadProgress,
    })
      .catch((uploadError) => {
        setComposerError(
          uploadError.message || "Could not resume the video upload.",
        );
      })
      .finally(() => setPosting(false));
  }, [
    autoResumePending,
    draftLoaded,
    filePersisted,
    isSinglePost,
    postFile,
    posting,
    postText,
    resumeDraft,
    saveDraft,
  ]);

  const displayedFileName = postFile?.name || resumeDraft?.fileName;
  const needsFileReselection = Boolean(
    resumeDraft?.fileName && !postFile && !resumeDraft.uploadedMedia,
  );
  const cannotPublish =
    posting ||
    filePersisting ||
    needsFileReselection ||
    (postFile?.type.startsWith("video/") && !filePersisted) ||
    (!postText.trim() && !postFile && !resumeDraft?.uploadedMedia);
  const activeCommentsPost = activeCommentsKey
    ? posts.find((post) => {
        const target = getPostTarget(post);
        return postTargetKey(target.uid, target.postId) === activeCommentsKey;
      }) || null
    : null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      {isSinglePost ? (
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/home"
            className="inline-flex items-center gap-2 text-sm font-semibold text-foreground hover:text-primary"
          >
            <ArrowLeft size={17} />
            Back to home
          </Link>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            aria-label="Refresh post"
            title="Refresh post"
            className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent hover:text-foreground"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Posts</h2>
          <div className="flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={() => {
                  setComposerOpen((open) => !open);
                  setComposerError("");
                }}
                aria-expanded={composerOpen}
                aria-controls={composerOpen ? "create-post-form" : undefined}
                disabled={posting || filePersisting}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
              >
                {composerOpen ? <X size={16} /> : <Plus size={16} />}
                {composerOpen ? "Cancel" : "Create post"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              aria-label="Refresh posts"
              title="Refresh posts"
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent hover:text-foreground"
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>
      )}

      {!isSinglePost && user && composerOpen && (
        <form
          id="create-post-form"
          onSubmit={handleCreatePost}
          className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4"
        >
          <MentionTextarea
            value={postText}
            onChange={handlePostTextChange}
            maxLength={500}
            rows={3}
            placeholder="What would you like to share?"
            ariaLabel="Post text"
            disabled={posting || filePersisting}
            className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
          {resumeDraft?.isVideo &&
            needsFileReselection &&
            !resumeDraft.uploadedMedia && (
              <p className="text-xs text-muted">
                Video draft is not available in browser storage. Select the same
                video and publish to resume the upload.
              </p>
            )}
          {resumeDraft?.isVideo && resumeDraft.uploadStarted && posting && (
            <p className="text-xs text-muted">
              Resuming the video upload from browser storage…
            </p>
          )}
          {resumeDraft?.uploadedMedia && (
            <p className="text-xs text-muted">
              Your uploaded video is ready to publish.
            </p>
          )}
          {displayedFileName && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-primary/5 px-3 py-2 text-xs">
              <span className="truncate text-muted">
                {displayedFileName}
                {!postFile && needsFileReselection ? " — select again" : ""}
              </span>
              {uploadProgress > 0 && uploadProgress < 100 && (
                <span>{uploadProgress}%</span>
              )}
              <button
                type="button"
                onClick={() => {
                  const hadVideoDraft = Boolean(
                    postFile?.type.startsWith("video/") || resumeDraft?.isVideo,
                  );
                  setPostFile(null);
                  setFilePersisted(false);
                  setUploadProgress(0);
                  setAutoResumePending(false);
                  saveDraft({ text: postText });
                  if (hadVideoDraft && user?.uid) {
                    removePostDraftFile(user.uid).catch((storageError) => {
                      console.error(
                        "Could not remove the stored video draft:",
                        storageError,
                      );
                      setComposerError(
                        "The video draft could not be removed from this browser.",
                      );
                    });
                  }
                }}
                aria-label="Remove attached media"
                disabled={posting || filePersisting}
                className="text-muted hover:text-foreground disabled:opacity-50"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {composerError && (
            <p role="alert" className="text-sm text-red-600">
              {composerError}
            </p>
          )}
          <div className="flex items-center justify-between">
            <label className="cursor-pointer rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent">
              Add photo or video
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                className="hidden"
                disabled={posting || filePersisting}
                onChange={handlePostFileChange}
              />
            </label>
            <button
              type="submit"
              disabled={cannotPublish}
              className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
            >
              {posting
                ? postFile?.type.startsWith("video/")
                  ? "Uploading video…"
                  : "Publishing…"
                : "Publish"}
            </button>
          </div>
        </form>
      )}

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
      {followError && (
        <p role="alert" className="text-sm text-red-600">
          {followError}
        </p>
      )}
      {interactionError && !activeCommentsPost && (
        <p role="alert" className="text-sm text-red-600">
          {interactionError}
        </p>
      )}
      {interactionNotice && (
        <output className="text-sm text-muted">{interactionNotice}</output>
      )}

      {!isSinglePost && !loading && !error && posts.length > 0 && (
        <div
          role="tablist"
          aria-label="Filter feed"
          className="flex flex-wrap items-center gap-2"
        >
          {[
            { id: "all", label: "All posts" },
            { id: "following", label: "Following" },
            { id: "doctors", label: "Verified Doctors" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={feedFilter === tab.id}
              onClick={() => setFeedFilter(tab.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                feedFilter === tab.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "border border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted">
          Loading posts...
        </div>
      ) : error ? null : posts.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface px-6 py-10 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
            <Search size={21} />
          </div>
          <p className="mt-3 font-semibold">No posts to show yet</p>
          <p className="mt-1 text-sm text-muted">
            Posts from you and people across Vitality will appear here.
          </p>
          <Link
            href="/search"
            className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline"
          >
            <User size={16} />
            Find people
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {posts
            .filter((post) => {
              if (isSinglePost || feedFilter === "all") return true;
              if (feedFilter === "following") {
                return post.uid === user?.uid || followedUids.has(post.uid);
              }
              if (feedFilter === "doctors") {
                return Boolean(
                  post.author?.verified || post.sharedPost?.author?.verified,
                );
              }
              return true;
            })
            .map((post) => {
            const target = getPostTarget(post);
            const targetKey = postTargetKey(target.uid, target.postId);
            const likeActionKey = JSON.stringify([targetKey, "like"]);
            const repostActionKey = JSON.stringify([targetKey, "repost"]);
            const isOwnPost = Boolean(user?.uid && post.uid === user.uid);

            return (
              <Post
                key={`${post.uid}-${post.id}`}
                post={post}
                currentUid={user?.uid}
                onLike={(targetPost, value) =>
                  handlePostAction(targetPost, "like", value)
                }
                onComment={(targetPost) => handleToggleComments(targetPost)}
                onRepost={(targetPost, value) =>
                  handlePostAction(targetPost, "repost", value)
                }
                onShare={handleSharePost}
                onEdit={
                  isOwnPost
                    ? async (targetPost, nextText) => {
                        const res = await authedFetch("/api/auth/posts", {
                          method: "PATCH",
                          body: JSON.stringify({
                            postId: targetPost.id,
                            text: nextText,
                          }),
                        });
                        const json = await res.json().catch(() => ({}));
                        if (!res.ok || !json.success) {
                          throw new Error(
                            json.message || "Could not update post.",
                          );
                        }
                        setPosts((curr) =>
                          curr.map((p) =>
                            p.id === targetPost.id && p.uid === targetPost.uid
                              ? { ...p, text: nextText }
                              : p,
                          ),
                        );
                      }
                    : undefined
                }
                onDelete={
                  isOwnPost
                    ? async (targetPost) => {
                        const res = await authedFetch("/api/auth/posts", {
                          method: "DELETE",
                          body: JSON.stringify({ postId: targetPost.id }),
                        });
                        const json = await res.json().catch(() => ({}));
                        if (!res.ok || !json.success) {
                          throw new Error(
                            json.message || "Could not delete post.",
                          );
                        }
                        setPosts((curr) =>
                          curr.filter(
                            (p) =>
                              !(
                                p.id === targetPost.id &&
                                p.uid === targetPost.uid
                              ),
                          ),
                        );
                      }
                    : undefined
                }
                pendingActions={{
                  like: pendingPostActions.has(likeActionKey),
                  repost: pendingPostActions.has(repostActionKey),
                }}
                onFollow={handleFollowToggle}
                isFollowing={followedUids.has(post.uid)}
                followPending={pendingFollowUids.has(post.uid)}
              />
            );
          })}
        </div>
      )}
      {activeCommentsPost && (
        <PostCommentsDialog
          key={activeCommentsKey}
          post={activeCommentsPost}
          postKey={activeCommentsKey}
          focusCommentId={isSinglePost ? focusCommentId : ""}
          focusParentCommentId={isSinglePost ? focusParentCommentId : ""}
          viewerUid={user?.uid}
          comments={commentsByPost[activeCommentsKey] || []}
          loading={loadingComments.has(activeCommentsKey)}
          repliesByComment={repliesByComment}
          loadingReplies={loadingReplies}
          pendingCommentActions={pendingCommentActions}
          value={commentDrafts[activeCommentsKey] || ""}
          onChange={(value) => {
            setCommentDrafts((current) => ({
              ...current,
              [activeCommentsKey]: value,
            }));
            setCommentRequestIds((current) => {
              const next = { ...current };
              delete next[activeCommentsKey];
              return next;
            });
          }}
          onSubmit={(event) => handleCommentSubmit(event, activeCommentsPost)}
          onLoadReplies={(comment) =>
            handleLoadReplies(activeCommentsPost, comment)
          }
          onLike={(comment, parentId) =>
            handleCommentLike(activeCommentsPost, comment, parentId)
          }
          onReplySubmit={(event, parentId, text) =>
            handleCommentSubmit(event, activeCommentsPost, parentId, text)
          }
          onReplyDraftChange={(parentId) => {
            const requestKey = commentListKey(activeCommentsKey, parentId);
            setCommentRequestIds((current) => {
              const next = { ...current };
              delete next[requestKey];
              return next;
            });
          }}
          onEdit={(comment, parentId, text) =>
            handleCommentEdit(activeCommentsPost, comment, parentId, text)
          }
          onDelete={(comment, parentId) =>
            handleCommentDelete(activeCommentsPost, comment, parentId)
          }
          submitting={Boolean(submittingCommentKey)}
          error={interactionError}
          onClose={() => setActiveCommentsKey(null)}
        />
      )}
      {sharePost && (
        <PostShareDialog post={sharePost} onClose={() => setSharePost(null)} />
      )}
      <ConfirmDialog
        open={Boolean(confirmDeleteComment)}
        title={confirmDeleteComment?.parentId ? "Delete reply" : "Delete comment"}
        message={
          confirmDeleteComment?.parentId
            ? "Are you sure you want to delete this reply?"
            : "Delete this comment? Any replies to it will also be deleted."
        }
        confirmLabel="Delete"
        busy={Boolean(
          confirmDeleteComment &&
            pendingCommentActions.has(
              commentActionKey(
                postTargetKey(
                  getPostTarget(confirmDeleteComment.post).uid,
                  getPostTarget(confirmDeleteComment.post).postId,
                ),
                confirmDeleteComment.parentId,
                confirmDeleteComment.comment.id,
              ),
            ),
        )}
        onConfirm={executeCommentDelete}
        onCancel={() => setConfirmDeleteComment(null)}
      />
    </div>
  );
}
