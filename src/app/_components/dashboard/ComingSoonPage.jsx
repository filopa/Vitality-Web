"use client";

import { ArrowLeft, Construction } from "lucide-react";
import Link from "next/link";
import BottomNav from "./BottomNav";
import DashboardHeader from "./DashboardHeader";

export default function ComingSoonPage({ title, description }) {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex min-h-[calc(100dvh-96px)] w-full max-w-5xl items-center px-5 pb-32 pt-4 lg:pb-12">
        <section className="mx-auto flex w-full max-w-md flex-col items-center gap-5 rounded-3xl border border-border/60 bg-surface px-6 py-12 text-center shadow-sm">
          <span className="grid size-16 place-items-center rounded-full bg-primary/10 text-primary">
            <Construction size={30} />
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="text-sm leading-6 text-muted">{description}</p>
          </div>
          <Link
            href="/home"
            className="flex h-12 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            <ArrowLeft size={18} />
            Back to home
          </Link>
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
