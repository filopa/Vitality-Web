"use client";

import {
  MessageCirclePlus,
  Search,
  ShieldCheck,
  User,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import ThemeToggle from "@/app/theme-toggle";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";

function formatChatTime(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  const now = new Date();
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) /
      (1000 * 60 * 60 * 24),
  );

  if (diffDays <= 0) {
    return date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) {
    return date.toLocaleDateString("en-US", { weekday: "short" });
  }
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// ─── Avatar component ─────────────────────────────────────────────────────────
function Avatar({ name, photo, online, size = "size-12" }) {
  const initials = (name || "?")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={`relative shrink-0 ${size}`}>
      <div className="relative size-full overflow-hidden rounded-full">
        {photo ? (
          <Image
            src={photo}
            alt={name || "Avatar"}
            fill
            unoptimized
            sizes="48px"
            className="object-cover"
          />
        ) : (
          <div className="grid size-full place-items-center rounded-full bg-primary/15 text-sm font-bold text-primary">
            {initials}
          </div>
        )}
      </div>
      {online && (
        <span className="absolute bottom-0 right-0 size-3.5 rounded-full border-2 border-background bg-emerald-500" />
      )}
    </div>
  );
}

// ─── Conversation row ─────────────────────────────────────────────────────────
function ConversationRow({ conv }) {
  const timeFormatted = formatChatTime(conv.lastMessageTime);

  return (
    <Link
      href={`/chat/${conv.id}`}
      className="flex items-center gap-4 rounded-2xl px-4 py-3.5 transition-colors hover:bg-accent/50 active:bg-accent"
    >
      <Avatar
        name={conv.peerName}
        photo={conv.peerAvatar}
        online={conv.online}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-sm font-semibold text-foreground">
              {conv.peerName}
            </p>
            {conv.peerVerified && (
              <ShieldCheck
                size={15}
                className="shrink-0 text-primary"
                aria-label="Verified account"
                title="Verified account"
              />
            )}
          </div>
          {timeFormatted && (
            <span className="shrink-0 text-[11px] text-muted">
              {timeFormatted}
            </span>
          )}
        </div>

        {conv.specialty && (
          <p className="text-[11px] font-medium text-primary">
            {conv.specialty}
          </p>
        )}

        <div className="mt-0.5 flex items-center justify-between gap-2">
          {conv.lastMessage ? (
            <p className="truncate text-xs text-muted">{conv.lastMessage}</p>
          ) : (
            <p className="text-xs italic text-muted/80">Start a conversation</p>
          )}

          {conv.unreadCount > 0 && (
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              {conv.unreadCount}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

// ─── Empty state ──────────────────────────────────────────────────────────────
function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-5 py-20 text-center">
      <div className="relative">
        <div className="grid size-28 place-items-center rounded-full bg-accent">
          <MessageCirclePlus
            size={52}
            strokeWidth={1.3}
            className="text-primary"
          />
        </div>
        <div className="absolute -bottom-2 -right-2 grid size-12 place-items-center rounded-2xl bg-primary/20 shadow-md">
          <User size={22} className="text-primary" />
        </div>
      </div>

      <div className="space-y-1.5">
        <h2 className="text-xl font-bold text-foreground">
          No conversations yet.
        </h2>
        <p className="max-w-xs text-sm text-muted">
          Start a conversation with people in the Vitality community.
        </p>
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ChatListView() {
  const { userData, loading: authLoading } = useApp();
  const [searchQuery, setSearchQuery] = useState("");
  const [chats, setChats] = useState([]);
  const [loadingChats, setLoadingChats] = useState(true);

  const currentUid = userData?.uid;

  // Fetch chats on mount and interval
  useEffect(() => {
    if (authLoading) return;
    if (!currentUid) {
      setLoadingChats(false);
      return;
    }

    let isMounted = true;
    let inFlight = false;

    async function loadChats() {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const res = await authedFetch("/api/chat");
        if (res.ok) {
          const json = await res.json();
          if (isMounted) {
            setChats(json.data?.chats || []);
          }
        }
      } catch (err) {
        console.error("Failed to load chats:", err);
      } finally {
        inFlight = false;
        if (isMounted) setLoadingChats(false);
      }
    }

    loadChats();

    // Poll every 5 seconds for new chats/messages
    const interval = setInterval(loadChats, 5000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [authLoading, currentUid]);

  const filtered = chats.filter(
    (c) =>
      c.peerName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.lastMessage?.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const isLoading = authLoading || loadingChats;

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground antialiased lg:pl-24">
      {/* ── Header ── */}
      <header className="sticky top-0 z-30 border-b border-border/50 bg-background/80 shadow-[0_4px_20px_rgba(15,23,42,0.03)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
              <MessageCirclePlus size={18} />
            </div>
            <h1 className="text-lg font-bold text-foreground">Chats</h1>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle showLabel={false} />
          </div>
        </div>
      </header>

      {/* ── Main content ── */}
      <main className="mx-auto w-full max-w-3xl px-5 pb-32 pt-5 sm:px-8 lg:pb-12">
        {/* Search bar */}
        <div className="relative mb-5">
          <Search
            size={16}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            placeholder="Search in conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-2xl border border-border/60 bg-surface py-3 pl-10 pr-4 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {/* Loading skeleton */}
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex items-center gap-4 rounded-2xl border border-border/40 bg-surface p-4"
              >
                <div className="size-12 animate-pulse rounded-full bg-accent" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/3 animate-pulse rounded-full bg-accent" />
                  <div className="h-2.5 w-2/3 animate-pulse rounded-full bg-accent" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length > 0 ? (
          <div className="divide-y divide-border/40 rounded-2xl border border-border/60 bg-surface shadow-sm">
            {filtered.map((conv) => (
              <ConversationRow key={conv.id} conv={conv} />
            ))}
          </div>
        ) : searchQuery.trim() ? (
          <div className="rounded-2xl border border-border/60 bg-surface p-10 text-center">
            <p className="text-sm font-semibold text-foreground">
              No matching conversations
            </p>
            <p className="mt-1 text-xs text-muted">
              Try a different name or keyword.
            </p>
          </div>
        ) : (
          <EmptyState />
        )}
      </main>

      <BottomNav />
    </div>
  );
}
