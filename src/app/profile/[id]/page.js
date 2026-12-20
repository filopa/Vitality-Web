import { Calendar, MapPin, ShieldCheck, User, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import ProfileAvatar from "@/app/_components/profile/ProfileAvatar";
import PublicDoctorAchievements from "@/app/_components/profile/PublicDoctorAchievements";
import JsonLd from "@/app/_components/seo/JsonLd";
import { getApprovedDoctorAchievements } from "@/lib/server/doctor-achievements";
import { getPublicProfilePosts } from "@/lib/server/public-posts";
import { getPublicProfileByIdOrUsername } from "@/lib/server/public-profiles";
import FollowActions from "./_components/FollowActions";
import PublicProfileCallToAction from "./_components/PublicProfileCallToAction";
import PublicProfileHeader from "./_components/PublicProfileHeader";
import PublicProfilePosts from "./_components/PublicProfilePosts";
export const instant = false;

export async function generateMetadata({ params }) {
  await connection();
  const { id } = await params;
  const user = await getPublicProfileByIdOrUsername(id);

  if (!user) {
    return {
      title: "Profile Not Found | Vitality Health",
      description: "The requested medical profile could not be found.",
      robots: { index: false, follow: false },
    };
  }

  const name = user.name;
  const title = `${name} (@${user.username || "member"}) | Vitality Health`;
  const description = user.bio || `View ${name}'s public profile on Vitality.`;
  const photo = user.avatarURL;

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: `/profile/${user.username || user.uid}`,
    },
    openGraph: {
      title,
      description,
      type: "profile",
      url: `/profile/${user.username || user.uid}`,
      images: photo ? [{ url: photo, width: 800, height: 800, alt: name }] : [],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: photo ? [photo] : [],
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function PublicProfilePage({ params }) {
  await connection();
  const { id } = await params;
  const user = await getPublicProfileByIdOrUsername(id);

  if (!user) {
    notFound();
  }

  const isVerifiedDoctor = user.type === "doctor" && user.verified === true;
  const [{ posts, nextCursor }, achievements] = await Promise.all([
    getPublicProfilePosts(user.uid, { profile: user }),
    isVerifiedDoctor ? getApprovedDoctorAchievements(user.uid) : [],
  ]);
  const name = user.name;

  const photo = user.avatarURL;

  const memberSince = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      })
    : "Recently Joined";

  // Public JSON-LD structured data for SEO rich snippets
  const jsonLdData = {
    "@context": "https://schema.org",
    "@type": "Person",
    name,
    description: user.bio || "Member of Vitality Health",
    image: photo || undefined,
  };

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground antialiased">
      {/* Inject Structured Data for Google Search SEO */}
      <JsonLd data={jsonLdData} />

      <PublicProfileHeader />

      {/* Main Container */}
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pb-20 pt-8 sm:px-6">
        {/* Profile Header */}
        <section className="border-b border-border/70 pb-8">
          <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-x-5 gap-y-5 sm:grid-cols-[144px_minmax(0,1fr)] sm:gap-x-10">
            {/* Avatar */}
            <ProfileAvatar
              src={photo}
              name={name}
              className="size-24 shrink-0 rounded-full border-2 border-border bg-surface shadow-sm sm:size-36"
              sizes="(min-width: 640px) 144px, 96px"
              preload
              textClassName="text-3xl font-bold"
            />

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                  {name}
                </h1>
                {isVerifiedDoctor && (
                  <ShieldCheck
                    className="size-5 text-primary"
                    aria-label="Verified account"
                    title="Verified account"
                  />
                )}
              </div>

              {user.username && (
                <p className="mt-0.5 text-sm font-semibold text-primary">
                  @{user.username}
                </p>
              )}

              <div className="mt-3">
                <FollowActions targetUid={user.uid} targetName={name} />
              </div>

              {/* Followers / Following stats */}
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-foreground">
                    {user.followersCount ?? 0}
                  </span>
                  <span className="text-muted">Followers</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-foreground">
                    {user.followingCount ?? 0}
                  </span>
                  <span className="text-muted">Following</span>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                {user.country && (
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3.5 text-primary" />
                    {user.country}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Calendar className="size-3.5 text-primary" />
                  Member since {memberSince}
                </span>
              </div>

              {user.bio && (
                <p className="mt-4 max-w-2xl text-sm leading-relaxed text-foreground/90">
                  {user.bio}
                </p>
              )}
            </div>
          </div>
        </section>

        {isVerifiedDoctor && (
          <PublicDoctorAchievements achievements={achievements} />
        )}

        <PublicProfilePosts
          key={user.uid}
          uid={user.uid}
          name={name}
          initialPosts={posts}
          initialCursor={nextCursor}
        />

        {/* Family Network Section (if public members exist) */}
        {user.family && Object.keys(user.family).length > 0 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <Users className="size-5 text-primary" />
                Family Connections
              </h2>
              <p className="text-xs text-muted">
                Linked family health network on Vitality
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {Object.values(user.family)
                .filter((member) => member && member.accepted !== false)
                .map((member) => (
                  <Link
                    key={member.id}
                    href={`/profile/${encodeURIComponent(member.id)}`}
                    className="flex items-center gap-3 rounded-2xl border border-border/70 bg-surface p-4 shadow-sm transition hover:border-primary/40"
                  >
                    <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-sm font-bold text-primary">
                      {member.name?.charAt(0)?.toUpperCase() || "F"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-foreground">
                        {member.name || "Family Member"}
                      </p>
                      {member.username && (
                        <p className="truncate text-xs text-muted">
                          @{member.username}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold capitalize text-primary">
                      {member.type}
                    </span>
                  </Link>
                ))}
            </div>
          </div>
        )}

        {/* Followers Section */}
        {user.followers && Object.keys(user.followers).length > 0 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <Users className="size-5 text-primary" />
                Followers
              </h2>
              <p className="text-xs text-muted">
                {user.followersCount} people follow {name} on Vitality
              </p>
            </div>
            {/* Show up to 9 follower avatars as a compact grid (never expose raw UIDs) */}
            <div className="flex flex-wrap gap-3">
              {Object.keys(user.followers)
                .slice(0, 9)
                .map((_, idx) => (
                  <div
                    key={idx}
                    className="grid size-10 place-items-center rounded-full border border-primary/20 bg-primary/15 text-xs font-bold text-primary"
                    title="Vitality follower"
                  >
                    <User className="size-4" />
                  </div>
                ))}
              {user.followersCount > 9 && (
                <div className="grid size-10 place-items-center rounded-full border border-border bg-surface text-xs font-bold text-muted">
                  +{user.followersCount - 9}
                </div>
              )}
            </div>
          </div>
        )}

        <PublicProfileCallToAction />
      </main>
    </div>
  );
}
