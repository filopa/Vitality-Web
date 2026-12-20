"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ThemeToggle from "@/app/theme-toggle";

const ADMIN_SECTIONS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/doctor-applications", label: "Doctors" },
  { href: "/admin/doctor-achievements", label: "Achievements" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/posts", label: "Posts" },
  { href: "/admin/reports", label: "Reports" },
];

export default function AdminLayout({ children }) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground antialiased">
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <Link href="/admin" className="text-lg font-bold tracking-tight">
              Vitality <span className="text-primary">Admin</span>
            </Link>
            <div className="flex items-center gap-2 sm:hidden">
              <Link
                href="/home"
                className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
              >
                <ArrowLeft size={14} />
                App
              </Link>
              <ThemeToggle showLabel={false} />
            </div>
          </div>

          <nav
            aria-label="Admin sections"
            className="flex gap-1 overflow-x-auto"
          >
            {ADMIN_SECTIONS.map((section) => {
              const active =
                section.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(section.href);
              return (
                <Link
                  key={section.href}
                  href={section.href}
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold transition ${
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted hover:bg-accent hover:text-foreground"
                  }`}
                >
                  {section.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 sm:flex">
            <Link
              href="/home"
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
            >
              <ArrowLeft size={14} />
              Back to Vitality
            </Link>
            <ThemeToggle showLabel={false} />
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
        {children}
      </div>
    </div>
  );
}
