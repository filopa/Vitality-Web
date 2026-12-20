"use client";

import { AlertTriangle, HeartPulse, PhoneCall, ShieldAlert, User } from "lucide-react";
import Link from "next/link";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import DashboardHeader from "@/app/_components/dashboard/DashboardHeader";
import { useApp } from "@/lib/AppProvider";

const EMERGENCY_LINES = [
  { label: "Ambulance (Egypt)", number: "123", note: "Medical emergencies" },
  { label: "Emergency Police (Egypt)", number: "122", note: "Immediate danger" },
  { label: "Fire & Rescue (Egypt)", number: "180", note: "Fire & rescue services" },
  {
    label: "International Mobile Emergency",
    number: "112",
    note: "Works across most GSM networks worldwide",
  },
];

export default function EmergencyPage() {
  const { userData } = useApp();
  const contact = userData?.emergencyContact || null;
  const vitals = userData?.vitals || null;

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <section className="rounded-3xl border border-rose-500/30 bg-rose-500/5 p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-rose-600 text-white">
              <ShieldAlert size={22} />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                Emergency Assistance
              </h1>
              <p className="mt-1 text-sm leading-6 text-muted">
                Vitality is not an emergency dispatch service. If you or someone
                near you is experiencing a life-threatening emergency, call your
                local emergency number immediately.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {EMERGENCY_LINES.map((line) => (
              <a
                key={line.number}
                href={`tel:${line.number}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 transition hover:border-rose-500/50"
              >
                <div>
                  <p className="text-sm font-bold text-foreground">
                    {line.label}
                  </p>
                  <p className="text-xs text-muted">{line.note}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3.5 py-2 text-xs font-bold text-white">
                  <PhoneCall size={14} />
                  {line.number}
                </span>
              </a>
            ))}
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-border/70 bg-surface p-6 shadow-sm">
            <div className="flex items-center gap-2 text-primary">
              <User size={18} />
              <h2 className="text-base font-bold text-foreground">
                Your Emergency Contact
              </h2>
            </div>
            {contact?.name && contact?.phone ? (
              <div className="mt-4 flex flex-col gap-3">
                <div>
                  <p className="text-lg font-bold">{contact.name}</p>
                  {contact.relationship && (
                    <p className="text-xs font-semibold text-primary">
                      {contact.relationship}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-muted">{contact.phone}</p>
                  {contact.notes && (
                    <p className="mt-2 rounded-xl bg-accent/60 p-3 text-xs text-foreground">
                      {contact.notes}
                    </p>
                  )}
                </div>
                <a
                  href={`tel:${contact.phone}`}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground transition hover:opacity-90"
                >
                  <PhoneCall size={16} />
                  Call {contact.name}
                </a>
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-3">
                <p className="text-sm text-muted">
                  Add a trusted family member or friend so their contact details
                  are always ready in one tap.
                </p>
                <Link
                  href="/profile"
                  className="inline-flex h-11 w-fit items-center rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground transition hover:opacity-90"
                >
                  Add emergency contact
                </Link>
              </div>
            )}
          </div>

          <div className="rounded-3xl border border-border/70 bg-surface p-6 shadow-sm">
            <div className="flex items-center gap-2 text-primary">
              <HeartPulse size={18} />
              <h2 className="text-base font-bold text-foreground">
                Quick Medical ID
              </h2>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-background p-3">
                <dt className="text-[11px] font-semibold text-muted">Blood</dt>
                <dd className="mt-1 text-base font-bold">
                  {vitals?.bloodType
                    ? `${vitals.bloodType}${vitals.bloodRh === "NEG" ? "-" : "+"}`
                    : "—"}
                </dd>
              </div>
              <div className="rounded-2xl bg-background p-3">
                <dt className="text-[11px] font-semibold text-muted">Height</dt>
                <dd className="mt-1 text-base font-bold">
                  {vitals?.height ? `${vitals.height} cm` : "—"}
                </dd>
              </div>
              <div className="rounded-2xl bg-background p-3">
                <dt className="text-[11px] font-semibold text-muted">Weight</dt>
                <dd className="mt-1 text-base font-bold">
                  {vitals?.weight ? `${vitals.weight} kg` : "—"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-3 text-xs font-semibold">
              <Link href="/records" className="text-primary hover:underline">
                Open medical reports
              </Link>
              <Link href="/profile" className="text-muted hover:text-foreground">
                Update vitals
              </Link>
            </div>
          </div>
        </section>

        <p className="flex items-center gap-2 text-xs text-muted">
          <AlertTriangle size={14} className="shrink-0" />
          Outside Egypt? Always dial your country&apos;s official emergency
          service (such as 112, 999, or 911).
        </p>
      </main>
      <BottomNav />
    </div>
  );
}
