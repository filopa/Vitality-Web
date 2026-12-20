"use client";

import { Settings, Shield } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { CHAT_ITEM, NAV_ITEMS } from "@/lib/dashboard-data";

const isActive = (pathname, href) =>
  pathname === href || pathname.startsWith(`${href}/`);

function NavItem({ item, active, showLabel, large = false, badge = 0 }) {
  return (
    <Link
      href={item.href}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
      className={`relative flex flex-col items-center justify-center gap-1 rounded-xl transition ${
        large ? "h-14 w-16" : "size-[42px]"
      } ${active ? "text-primary" : "text-muted hover:text-foreground"}`}
    >
      <span className="relative">
        <item.icon size={23} strokeWidth={1.8} />
        {badge > 0 && (
          <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground shadow-sm">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </span>
      {showLabel && (
        <span className="text-[11px] font-medium leading-none">
          {item.label}
        </span>
      )}
    </Link>
  );
}

const GLASS = "border border-border/60 bg-surface/80 backdrop-blur-xl";
const SETTINGS_ITEM = { label: "Settings", href: "/settings", icon: Settings };
const ADMIN_ITEM = { label: "Admin", href: "/admin", icon: Shield };

export default function BottomNav() {
  const pathname = usePathname();
  const { user, userData, isAdmin } = useApp();
  const [unreadChats, setUnreadChats] = useState(0);

  useEffect(() => {
    if (!user || !userData?.uid) {
      setUnreadChats(0);
      return undefined;
    }

    let active = true;
    const loadUnread = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await authedFetch("/api/chat");
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (!active || !Array.isArray(json?.data?.chats)) return;
        const total = json.data.chats.reduce(
          (sum, c) => sum + (Number(c.unreadCount) || 0),
          0,
        );
        setUnreadChats(total);
      } catch {
        // Non-fatal badge poll
      }
    };

    loadUnread();
    const id = setInterval(loadUnread, 15_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [user, userData?.uid]);

  return (
    <>
      {/* Phone & tablet: floating pill */}
      <nav
        aria-label="Primary"
        className="fixed bottom-[max(0.85rem,env(safe-area-inset-bottom))] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 lg:hidden"
      >
        <div
          className={`flex items-center gap-3 rounded-full px-5 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.08)] ${GLASS}`}
        >
          {NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <NavItem
                key={item.href}
                item={item}
                active={active}
                showLabel={active}
              />
            );
          })}
          <NavItem
            item={SETTINGS_ITEM}
            active={isActive(pathname, SETTINGS_ITEM.href)}
            showLabel={isActive(pathname, SETTINGS_ITEM.href)}
          />
        </div>
        <div
          className={`grid size-[60px] place-items-center rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.08)] ${GLASS}`}
        >
          <NavItem
            item={CHAT_ITEM}
            active={isActive(pathname, CHAT_ITEM.href)}
            badge={unreadChats}
          />
        </div>
      </nav>

      {/* Desktop: left sidebar */}
      <nav
        aria-label="Sidebar"
        className={`fixed inset-y-0 left-0 z-40 hidden w-24 flex-col items-center gap-2 border-y-0 border-l-0 py-8 lg:flex ${GLASS}`}
      >
        {NAV_ITEMS.map((item) => (
          <NavItem
            key={item.href}
            item={item}
            active={isActive(pathname, item.href)}
            showLabel
            large
          />
        ))}
        <div className="mt-auto flex flex-col items-center justify-center gap-2">
          {isAdmin && (
            <NavItem
              item={ADMIN_ITEM}
              active={isActive(pathname, ADMIN_ITEM.href)}
              showLabel
              large
            />
          )}
          <NavItem
            item={SETTINGS_ITEM}
            active={isActive(pathname, SETTINGS_ITEM.href)}
            showLabel
            large
          />
          <NavItem
            item={CHAT_ITEM}
            active={isActive(pathname, CHAT_ITEM.href)}
            showLabel
            large
            badge={unreadChats}
          />
        </div>
      </nav>
    </>
  );
}
