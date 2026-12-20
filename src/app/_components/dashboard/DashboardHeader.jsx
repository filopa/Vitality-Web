"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import ThemeToggle from "@/app/theme-toggle";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { ICONS } from "@/lib/dashboard-data";

function getGreeting(hour) {
  if (hour < 12) return "Good Morning,";
  if (hour < 18) return "Good Afternoon,";
  return "Good Evening,";
}

export default function DashboardHeader() {
  const { user, userData } = useApp();
  const [greeting, setGreeting] = useState("Hello,"); // real greeting is set on the client (user's timezone)
  const [unreadCount, setUnreadCount] = useState(null);

  useEffect(() => setGreeting(getGreeting(new Date().getHours())), []);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) {
      setUnreadCount(null);
      return undefined;
    }

    let active = true;
    let requestInFlight = false;
    const loadUnreadCount = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const response = await authedFetch(
          "/api/auth/notifications?countOnly=true",
        );
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load notification count.");
        }
        if (!Number.isSafeInteger(json.data?.unreadCount)) {
          throw new Error("The notification count response was invalid.");
        }
        if (active) setUnreadCount(json.data.unreadCount);
      } catch (error) {
        console.error("Could not load unread notification count:", error);
      } finally {
        requestInFlight = false;
      }
    };

    loadUnreadCount();
    const intervalId = setInterval(loadUnreadCount, 15000);
    window.addEventListener("vitality:notifications-updated", loadUnreadCount);
    return () => {
      active = false;
      clearInterval(intervalId);
      window.removeEventListener(
        "vitality:notifications-updated",
        loadUnreadCount,
      );
    };
  }, [user?.uid]);

  const name = userData?.name ?? "there";

  return (
    <header className="sticky top-0 z-30 bg-background/80 shadow-[0_4px_20px_rgba(15,23,42,0.05)] backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <div className="relative grid size-10 place-items-center overflow-hidden rounded-full bg-primary/20 font-semibold text-primary">
            {userData?.photoURL ? (
              <Image
                src={userData?.photoURL}
                alt=""
                fill
                sizes="40px"
                unoptimized
                className="object-cover"
              />
            ) : (
              <span aria-hidden="true">{name[0]?.toUpperCase()}</span>
            )}
          </div>

          <div className="flex flex-col">
            <p className="text-xs font-semibold leading-4 tracking-[0.05em] text-muted">
              {greeting}
            </p>
            <h1 className="text-xl font-semibold leading-7 text-primary">
              {name}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div>
            <ThemeToggle showLabel={false} />
          </div>
          <div>
            {" "}
            <Link
              href="/notifications"
              aria-label={
                unreadCount > 0
                  ? `Notifications, ${unreadCount} unread`
                  : "Notifications"
              }
              title={
                unreadCount > 0 ? `${unreadCount} unread` : "Notifications"
              }
              className="relative flex size-10 items-center justify-center rounded-full bg-surface text-foreground shadow-[0_4px_20px_rgba(15,23,42,0.05)] transition hover:bg-primary/10"
            >
              <ICONS.bell />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}
