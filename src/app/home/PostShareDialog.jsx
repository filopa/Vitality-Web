"use client";

import {
  Check,
  Copy,
  ExternalLink,
  MessageCircle,
  Search,
  X,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { authedFetch } from "@/lib/client/api";
import { searchUsers } from "@/lib/client/user-search";

export default function PostShareDialog({ post, onClose }) {
  const dialogRef = useRef(null);
  const [postUrl, setPostUrl] = useState("");
  const [query, setQuery] = useState("");
  const [recentChats, setRecentChats] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [searching, setSearching] = useState(false);
  const [sendingUid, setSendingUid] = useState("");
  const [sentUids, setSentUids] = useState(new Set());
  const [showExternalLinks, setShowExternalLinks] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    setPostUrl(
      `${window.location.origin}/posts/${encodeURIComponent(post.target.uid)}/${encodeURIComponent(post.target.postId)}`,
    );
  }, [post.target.postId, post.target.uid]);

  useEffect(() => {
    let active = true;
    async function loadChats() {
      try {
        const response = await authedFetch("/api/chat");
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load recent chats.");
        }
        if (!Array.isArray(json.data?.chats)) {
          throw new Error("The chats response was invalid.");
        }
        if (active) {
          setRecentChats(
            json.data.chats.map((chat) => ({
              uid: chat.peerId || chat.pearId || chat.id,
              name: chat.peerName || "Vitality Member",
              username: chat.peerUsername || "",
              photo: chat.peerAvatar || "",
            })),
          );
        }
      } catch (loadError) {
        if (active) {
          setError(loadError.message || "Could not load recent chats.");
        }
      } finally {
        if (active) setLoadingChats(false);
      }
    }

    loadChats();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return undefined;
    }

    let active = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      setSearching(true);
      setError("");
      try {
        const users = await searchUsers(cleanQuery, {
          limit: 8,
          signal: controller.signal,
        });
        if (active) setSearchResults(users);
      } catch (searchError) {
        if (active && searchError.name !== "AbortError") {
          setError(searchError.message || "Could not search for people.");
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [query]);

  async function copyPostLink() {
    setError("");
    setNotice("");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Copying links is unavailable in this browser.");
      }
      await navigator.clipboard.writeText(postUrl);
      setCopied(true);
      setNotice("Post link copied.");
      setTimeout(() => setCopied(false), 1800);
    } catch (copyError) {
      setError(copyError.message || "Could not copy the post link.");
    }
  }

  async function shareOutsideVitality() {
    setError("");
    setNotice("");
    if (!navigator.share) {
      setShowExternalLinks(true);
      return;
    }

    try {
      await navigator.share({
        title: post.title,
        text: post.text,
        url: postUrl,
      });
    } catch (shareError) {
      if (shareError.name !== "AbortError") {
        setShowExternalLinks(true);
        setError(shareError.message || "Could not share this post.");
      }
    }
  }

  async function sendPost(uid) {
    if (!uid || sentUids.has(uid) || sendingUid) return;
    setSendingUid(uid);
    setError("");
    setNotice("");
    try {
      const response = await authedFetch(
        `/api/auth/posts/${encodeURIComponent(post.target.uid)}/${encodeURIComponent(post.target.postId)}/share`,
        {
          method: "POST",
          body: JSON.stringify({ recipientUid: uid }),
        },
      );
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not share the post.");
      }
      setSentUids((current) => new Set(current).add(uid));
      setNotice("Post shared in your conversation.");
    } catch (sendError) {
      setError(sendError.message || "Could not share the post.");
    } finally {
      setSendingUid("");
    }
  }

  const people =
    query.trim().length >= 2
      ? searchResults
      : recentChats.filter((chat) => chat.uid);
  const encodedUrl = encodeURIComponent(postUrl);
  const encodedText = encodeURIComponent(post.text || "Check out this post.");
  const externalLinks = [
    {
      label: "WhatsApp",
      href: `https://wa.me/?text=${encodedText}%20${encodedUrl}`,
    },
    {
      label: "Telegram",
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    },
    {
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    },
    {
      label: "Email",
      href: `mailto:?subject=${encodeURIComponent(post.title)}&body=${encodedText}%20${encodedUrl}`,
    },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="share-post-heading"
      onCancel={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-none border-0 bg-transparent p-0 text-foreground backdrop:bg-black/55 backdrop:backdrop-blur-sm"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close share options"
        className="absolute inset-0 cursor-default border-0 bg-transparent p-0"
      />
      <div className="relative z-10 mx-auto my-4 flex h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg flex-col rounded-2xl bg-surface sm:my-[5dvh] sm:h-[90dvh] sm:max-h-[850px] sm:w-full sm:border sm:border-border">
        <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 id="share-post-heading" className="font-bold">
              Share post
            </h2>
            <p className="text-xs text-muted">
              Send it to someone or share it outside Vitality.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share options"
            className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-accent hover:text-foreground"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={copyPostLink}
              disabled={!postUrl}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-3 text-sm font-semibold transition hover:bg-accent disabled:opacity-50"
            >
              {copied ? <Check size={17} /> : <Copy size={17} />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <button
              type="button"
              onClick={shareOutsideVitality}
              disabled={!postUrl}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-3 text-sm font-semibold transition hover:bg-accent disabled:opacity-50"
            >
              <ExternalLink size={17} />
              Share outside
            </button>
          </div>

          {showExternalLinks && (
            <div className="mt-3 flex flex-wrap gap-2">
              {externalLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  target={
                    link.href.startsWith("mailto:") ? undefined : "_blank"
                  }
                  rel="noreferrer"
                  className="rounded-full bg-accent px-3 py-2 text-xs font-semibold hover:text-primary"
                >
                  {link.label}
                </a>
              ))}
            </div>
          )}

          <div className="mt-6">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <MessageCircle size={17} className="text-primary" />
              Send in Vitality
            </h3>
            <label className="relative block">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search people by name or username"
                aria-label="Search people to share with"
                className="w-full rounded-xl border border-border bg-background py-2.5 pl-9 pr-3 text-sm outline-none focus:border-primary"
              />
            </label>

            <div className="mt-3 flex flex-col gap-1">
              {searching || (loadingChats && query.trim().length < 2) ? (
                <p className="py-5 text-center text-sm text-muted">
                  Loading people…
                </p>
              ) : people.length === 0 ? (
                <p className="py-5 text-center text-sm text-muted">
                  {query.trim().length >= 2
                    ? "No people found."
                    : "No recent conversations yet. Search for someone to share with."}
                </p>
              ) : (
                people.map((person) => {
                  const uid = person.uid;
                  const name =
                    person.name || person.username || "Vitality Member";
                  const sent = sentUids.has(uid);
                  return (
                    <div
                      key={uid}
                      className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-accent"
                    >
                      <div className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-sm font-bold text-primary">
                        {person.photo || person.photoURL ? (
                          <Image
                            src={person.photo || person.photoURL}
                            alt=""
                            fill
                            unoptimized
                            sizes="40px"
                            className="object-cover"
                          />
                        ) : (
                          name[0]?.toUpperCase() || "V"
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{name}</p>
                        {person.username && (
                          <p className="truncate text-xs text-muted">
                            @{person.username}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => sendPost(uid)}
                        disabled={sent || Boolean(sendingUid)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-60"
                      >
                        {sent ? <Check size={14} /> : null}
                        {sendingUid === uid
                          ? "Sending…"
                          : sent
                            ? "Sent"
                            : "Send"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {error}
            </p>
          )}
          {notice && (
            <output className="mt-3 text-sm text-primary">{notice}</output>
          )}
        </div>
      </div>
    </dialog>
  );
}
