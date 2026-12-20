import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getVerifiedDoctors } from "@/lib/server/public-profiles";
import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";
import ProfileAvatar from "../_components/profile/ProfileAvatar";

export const instant = false;

export const metadata = {
  title: { absolute: "Doctors | Vitality" },
  robots: { index: false, follow: false },
};

async function DoctorsContent({ searchParams }) {
  await connection();
  const params = (await searchParams) ?? {};
  const query = String(params.q ?? params.specialty ?? "")
    .trim()
    .toLowerCase();
  const verifiedDoctors = await getVerifiedDoctors();
  const specialties = [
    ...new Set(
      verifiedDoctors
        .map((d) => String(d.specialty || "").trim())
        .filter(Boolean),
    ),
  ].sort();
  const doctors = query
    ? verifiedDoctors.filter((doctor) =>
        `${doctor.name} ${doctor.username} ${doctor.specialty} ${doctor.country}`
          .toLowerCase()
          .includes(query),
      )
    : verifiedDoctors;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">Find a verified doctor</h1>
        <p className="text-sm text-muted">
          {query
            ? `${doctors.length} result${doctors.length === 1 ? "" : "s"} for "${query}"`
            : "Browse healthcare professionals with verified profiles"}
        </p>
      </div>

      <form action="/doctors" className="flex gap-2">
        <input
          type="search"
          name="q"
          defaultValue={String(params.q ?? params.specialty ?? "")}
          placeholder="Search by doctor name, specialty, or country..."
          aria-label="Search verified doctors"
          className="h-12 min-w-0 flex-1 rounded-full border border-border bg-surface px-4 text-sm text-foreground outline-none focus:border-primary"
        />
        <button
          type="submit"
          className="h-12 shrink-0 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground transition hover:opacity-90"
        >
          Search
        </button>
        {query && (
          <Link
            href="/doctors"
            className="flex h-12 shrink-0 items-center rounded-full border border-border bg-surface px-4 text-xs font-semibold text-foreground hover:bg-accent"
          >
            Clear
          </Link>
        )}
      </form>

      {specialties.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/doctors"
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              !query
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            All ({verifiedDoctors.length})
          </Link>
          {specialties.slice(0, 12).map((spec) => (
            <Link
              key={spec}
              href={`/doctors?specialty=${encodeURIComponent(spec)}`}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                query === spec.toLowerCase()
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              {spec}
            </Link>
          ))}
        </div>
      )}

      {doctors.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {doctors.map((doctor) => (
            <li key={doctor.uid}>
              <Link
                href={`/profile/${encodeURIComponent(doctor.uid)}`}
                className={`${CARD} flex gap-4 border border-border/60 p-4 transition hover:-translate-y-0.5 hover:border-primary/40`}
              >
                <ProfileAvatar
                  src={doctor.avatarURL}
                  name={doctor.name || doctor.username || "D"}
                  className="h-28 w-24 shrink-0 rounded-xl"
                  sizes="96px"
                />
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="font-bold">
                    {doctor.name || `@${doctor.username}`}
                  </h2>
                  <p className="text-xs font-semibold text-primary">
                    {doctor.specialty || "Verified healthcare professional"}
                  </p>
                  {doctor.country && (
                    <p className="text-xs text-muted">{doctor.country}</p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className={`${CARD} p-8 text-center text-sm text-muted`}>
          No doctors match this search.
        </div>
      )}
    </main>
  );
}

export default function DoctorsPage({ searchParams }) {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <Suspense
        fallback={
          <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
            <div className={`${CARD} p-8 text-center text-sm text-muted`}>
              Loading verified doctors…
            </div>
          </main>
        }
      >
        <DoctorsContent searchParams={searchParams} />
      </Suspense>
      <BottomNav />
    </div>
  );
}
