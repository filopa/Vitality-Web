"use client";

import {
  Activity,
  Award,
  FileText,
  Flag,
  Stethoscope,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { authedFetch } from "@/lib/client/api";

const SECTIONS = [
  {
    href: "/admin/doctor-applications",
    label: "Doctor applications",
    description: "Review provider verification requests.",
    value: "pendingDoctorApplications",
    Icon: Stethoscope,
  },
  {
    href: "/admin/doctor-achievements",
    label: "Doctor achievements",
    description: "Verify certificates before they appear publicly.",
    Icon: Award,
  },
  {
    href: "/admin/users",
    label: "User management",
    description: "Search accounts and suspend or restore access.",
    Icon: Users,
  },
  {
    href: "/admin/posts",
    label: "Post moderation",
    description: "Hide or restore posts without deleting them.",
    value: "postsCount",
    Icon: FileText,
  },
  {
    href: "/admin/reports",
    label: "Post reports",
    description: "Review reports submitted by community members.",
    value: "pendingReports",
    Icon: Flag,
  },
];

export default function AdminOverview() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    authedFetch("/api/admin/overview")
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok || !json.success) {
          throw new Error(json.message || "Could not load the admin overview.");
        }
        if (active) setOverview(json.data);
      })
      .catch((loadError) => {
        if (active)
          setError(loadError.message || "Could not load the admin overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="flex flex-col gap-6">
      <header>
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Activity size={17} />
          Administration
        </div>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          Admin overview
        </h1>
        <p className="mt-1 text-sm text-muted">
          Manage healthcare providers, members, posts, and community reports.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-600"
        >
          {error}
        </p>
      )}

      <section
        aria-label="Admin sections"
        className="grid gap-4 sm:grid-cols-2"
      >
        {SECTIONS.map(({ href, label, description, value, Icon }) => (
          <Link
            key={href}
            href={href}
            className="group rounded-2xl border border-border bg-surface p-5 shadow-sm transition hover:border-primary/40 hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <Icon size={21} />
              </div>
              <span className="rounded-full bg-background px-3 py-1 text-sm font-bold tabular-nums text-foreground">
                {value ? (loading ? "…" : (overview?.[value] ?? 0)) : "Manage"}
              </span>
            </div>
            <h2 className="mt-4 font-bold group-hover:text-primary">{label}</h2>
            <p className="mt-1 text-sm leading-5 text-muted">{description}</p>
          </Link>
        ))}
      </section>
    </main>
  );
}
