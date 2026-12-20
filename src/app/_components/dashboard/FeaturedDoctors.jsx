import Link from "next/link";
import ProfileAvatar from "@/app/_components/profile/ProfileAvatar";
import { CARD, SectionHeading } from "./ui/primitives";

function DoctorCard({ doctor }) {
  return (
    <Link
      href={`/doctors/${doctor.id}`}
      className={`${CARD} flex gap-4 border border-border/60 p-[17px]`}
    >
      <ProfileAvatar
        src={doctor.avatarURL}
        name={doctor.name || doctor.username || "D"}
        className="h-24 w-20 shrink-0 rounded-xl"
        sizes="80px"
      />

      <div className="flex flex-col gap-1">
        <h3 className="text-base font-bold leading-6 text-foreground">
          {doctor.name || `@${doctor.username}`}
        </h3>
        <p className="text-xs font-semibold leading-4 tracking-[0.05em] text-muted">
          {doctor.specialty || "Verified healthcare professional"}
        </p>
        {doctor.country && (
          <p className="text-xs text-muted">{doctor.country}</p>
        )}
      </div>
    </Link>
  );
}

export default function FeaturedDoctors({ doctors = [] }) {
  return (
    <section aria-labelledby="featured-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <SectionHeading id="featured-title">Featured Doctors</SectionHeading>
        <Link
          href="/doctors"
          className="text-xs font-semibold tracking-[0.05em] text-primary hover:underline"
        >
          See All
        </Link>
      </div>

      {doctors.length ? (
        <ul className="flex gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-2 md:overflow-visible lg:grid-cols-3">
          {doctors.map((doctor) => (
            <li key={doctor.uid} className="min-w-[280px] shrink-0 md:min-w-0">
              <DoctorCard doctor={{ ...doctor, id: doctor.uid }} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${CARD} p-5 text-sm text-muted`}>
          No verified professionals are available yet.
        </p>
      )}
    </section>
  );
}
