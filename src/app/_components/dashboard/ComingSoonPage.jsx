"use client";

import { ArrowLeft, Sparkles } from "lucide-react";
import Link from "next/link";
import BottomNav from "./BottomNav";
import DashboardHeader from "./DashboardHeader";

export default function ComingSoonPage({
  title,
  description,
  badge = "Coming Soon",
  primaryHref = "/home",
  primaryLabel = "Back to home",
  secondaryHref = "",
  secondaryLabel = "",
}) {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex min-h-[calc(100dvh-96px)] w-full max-w-5xl items-center px-5 pb-32 pt-4 lg:pb-12">
        <section className="mx-auto flex w-full max-w-lg flex-col items-center gap-5 rounded-3xl border border-border/60 bg-surface px-7 py-12 text-center shadow-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3.5 py-1 text-xs font-bold text-primary">
            <Sparkles size={13} />
            {badge}
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm leading-6 text-muted">{description}</p>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={primaryHref}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground shadow-sm transition hover:opacity-90"
            >
              {primaryHref === "/home" && <ArrowLeft size={16} />}
              {primaryLabel}
            </Link>
            {secondaryHref && secondaryLabel && (
              <Link
                href={secondaryHref}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-background px-5 text-sm font-semibold text-foreground transition hover:bg-accent"
              >
                {secondaryLabel}
              </Link>
            )}
          </div>
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
