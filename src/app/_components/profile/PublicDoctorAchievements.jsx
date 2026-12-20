import { Award, BadgeCheck } from "lucide-react";

export default function PublicDoctorAchievements({ achievements = [] }) {
  if (!achievements.length) return null;

  return (
    <section
      className="flex flex-col gap-4"
      aria-labelledby="doctor-achievements-heading"
    >
      <div>
        <h2
          id="doctor-achievements-heading"
          className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground"
        >
          <Award className="size-5 text-primary" />
          Certificates & achievements
        </h2>
        <p className="text-xs text-muted">
          Credentials reviewed and verified by Vitality
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {achievements.map((achievement) => (
          <article
            key={achievement.id}
            className="rounded-2xl border border-border/70 bg-surface p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-semibold text-foreground">
                {achievement.title}
              </h3>
              <BadgeCheck
                className="size-5 shrink-0 text-emerald-600"
                aria-label="Verified achievement"
                title="Verified achievement"
              />
            </div>
            <p className="mt-1 text-sm text-muted">
              {achievement.issuer}
              {achievement.year ? ` · ${achievement.year}` : ""}
            </p>
            {achievement.description && (
              <p className="mt-3 text-sm leading-5 text-foreground/80">
                {achievement.description}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
