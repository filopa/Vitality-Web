"use client";

import Link from "next/link";
import { useApp } from "@/lib/AppProvider";

export default function PublicProfileCallToAction() {
  const { user, loading } = useApp();

  if (loading || user) return null;

  return (
    <div className="mt-6 rounded-3xl border border-primary/20 bg-gradient-to-r from-primary/10 via-surface to-accent/20 p-8 text-center shadow-sm">
      <h3 className="text-lg font-bold text-foreground sm:text-xl">
        Connect with Medical Providers on Vitality
      </h3>
      <p className="mx-auto mt-2 max-w-md text-xs text-muted">
        Vitality is a modern digital health network connecting community members
        with verified healthcare professionals, private messaging, and secure
        medical records.
      </p>
      <div className="mt-5 flex justify-center gap-3">
        <Link
          href="/signup"
          className="rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-primary-foreground shadow-md transition hover:opacity-90"
        >
          Get Started for Free
        </Link>
        <Link
          href="/"
          className="rounded-full border border-border bg-surface px-5 py-2.5 text-xs font-semibold text-foreground transition hover:bg-accent"
        >
          Learn More
        </Link>
      </div>
    </div>
  );
}
