"use client";

import Link from "next/link";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import Logo from "@/app/_components/Logo";
import ThemeToggle from "@/app/theme-toggle";
import { useApp } from "@/lib/AppProvider";

export default function PublicProfileHeader() {
  const { user, loading } = useApp();

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 shadow-[0_4px_20px_rgba(15,23,42,0.03)] backdrop-blur-md lg:pl-24">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-3.5 sm:px-8">
          <Link href={user ? "/home" : "/"} className="flex items-center gap-2.5">
            <Logo />
          </Link>

          <div className="flex items-center gap-3">
            <ThemeToggle showLabel={false} />
            {loading ? (
              <span
                aria-hidden="true"
                className="h-8 w-24 animate-pulse rounded-full bg-accent"
              />
            ) : user ? (
              <>
                <Link
                  href="/home"
                  className="text-xs font-semibold text-muted transition hover:text-foreground"
                >
                  Home
                </Link>
                <Link
                  href="/profile"
                  className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  My Profile
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="text-xs font-semibold text-muted transition hover:text-foreground"
                >
                  Sign In
                </Link>
                <Link
                  href="/signup"
                  className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  Join Vitality
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      {user && <BottomNav />}
    </>
  );
}
