import Link from "next/link";

const ADMIN_SECTIONS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/doctor-applications", label: "Doctors" },
  { href: "/admin/doctor-achievements", label: "Achievements" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/posts", label: "Posts" },
  { href: "/admin/reports", label: "Reports" },
];

export default function AdminLayout({ children }) {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground antialiased">
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Link href="/admin" className="text-lg font-bold tracking-tight">
            Vitality <span className="text-primary">Admin</span>
          </Link>
          <nav
            aria-label="Admin sections"
            className="flex gap-1 overflow-x-auto"
          >
            {ADMIN_SECTIONS.map((section) => (
              <Link
                key={section.href}
                href={section.href}
                className="shrink-0 rounded-full px-3 py-2 text-sm font-medium text-muted transition hover:bg-accent hover:text-foreground"
              >
                {section.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
        {children}
      </div>
    </div>
  );
}
