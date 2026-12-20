import { MessageCircle, Stethoscope, Video } from "lucide-react";
import Link from "next/link";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import DashboardHeader from "@/app/_components/dashboard/DashboardHeader";

export const metadata = {
  title: { absolute: "Consultations | Vitality" },
};

export default function ConsultationsPage() {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Consultations</h1>
          <p className="mt-1 text-sm text-muted">
            Connect directly with verified healthcare professionals through
            private chat, voice notes, and 1-on-1 audio or video calls.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Link
            href="/doctors"
            className="flex flex-col gap-3 rounded-3xl border border-border/70 bg-surface p-6 shadow-sm transition hover:border-primary/40"
          >
            <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Stethoscope size={22} />
            </span>
            <h2 className="text-lg font-bold">Browse Verified Doctors</h2>
            <p className="text-sm text-muted">
              Search verified specialists, view their approved credentials, and
              start a private conversation.
            </p>
          </Link>

          <Link
            href="/chat"
            className="flex flex-col gap-3 rounded-3xl border border-border/70 bg-surface p-6 shadow-sm transition hover:border-primary/40"
          >
            <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">
              <MessageCircle size={22} />
            </span>
            <h2 className="text-lg font-bold">Active Chats &amp; Calls</h2>
            <p className="text-sm text-muted">
              Continue ongoing conversations, send medical reports securely, or
              start an audio/video call.
            </p>
          </Link>
        </div>

        <section className="flex items-start gap-3 rounded-3xl border border-primary/20 bg-primary/5 p-5 text-sm">
          <Video size={20} className="mt-0.5 shrink-0 text-primary" />
          <div>
            <p className="font-bold text-foreground">
              Scheduled Appointment Booking — Coming Soon
            </p>
            <p className="mt-1 text-xs leading-5 text-muted">
              Calendar time-slot booking and automated reminders are on our
              roadmap. In the meantime, message any verified doctor directly on
              Vitality.
            </p>
          </div>
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
