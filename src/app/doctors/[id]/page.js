import Link from "next/link";
import { notFound } from "next/navigation";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import DashboardHeader from "@/app/_components/dashboard/DashboardHeader";
import ProfileAvatar from "@/app/_components/profile/ProfileAvatar";
import PublicDoctorAchievements from "@/app/_components/profile/PublicDoctorAchievements";
import { getApprovedDoctorAchievements } from "@/lib/server/doctor-achievements";
import { getPublicProfileByIdOrUsername } from "@/lib/server/public-profiles";

export const instant = false;

export const metadata = { title: "Verified Doctor | Vitality" };

export default async function DoctorDetailPage({ params }) {
  const { id } = await params;
  const doctor = await getPublicProfileByIdOrUsername(id);
  if (!doctor || doctor.type !== "doctor" || !doctor.verified) notFound();
  const achievements = await getApprovedDoctorAchievements(doctor.uid);

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 pb-32 pt-6 lg:pb-12">
        <section className="rounded-3xl border border-border/60 bg-surface p-6 shadow-sm">
          <div className="flex flex-col gap-5 sm:flex-row">
            <ProfileAvatar
              src={doctor.avatarURL}
              name={doctor.name || doctor.username}
              className="h-52 w-full rounded-2xl sm:h-44 sm:w-36"
              sizes="144px"
              textClassName="text-4xl font-bold"
            />
            <div className="flex flex-1 flex-col gap-2">
              <p className="text-xs font-bold uppercase tracking-widest text-primary">
                Verified healthcare professional
              </p>
              <h1 className="text-2xl font-bold">
                {doctor.name || `@${doctor.username}`}
              </h1>
              {doctor.specialty && (
                <p className="text-sm font-semibold text-primary">
                  {doctor.specialty}
                </p>
              )}
              {doctor.bio && (
                <p className="text-sm leading-6 text-muted">{doctor.bio}</p>
              )}
              {doctor.country && (
                <p className="text-sm text-muted">{doctor.country}</p>
              )}
              <Link
                href={`/profile/${doctor.uid}`}
                className="mt-2 flex h-12 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
              >
                View professional profile
              </Link>
            </div>
          </div>
        </section>
        <PublicDoctorAchievements achievements={achievements} />
        <Link
          href="/doctors"
          className="text-sm font-semibold text-primary hover:underline"
        >
          Back to doctors
        </Link>
      </main>
      <BottomNav />
    </div>
  );
}
