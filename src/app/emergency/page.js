import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";

export const metadata = {
  title: { absolute: "Emergency | Vitality" },
  robots: { index: false, follow: false },
};

export default function EmergencyPage() {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <h1 className="text-2xl font-bold">Emergency care</h1>
        <section
          className={`${CARD} flex flex-col gap-4 border-red-500/30 p-6`}
        >
          <h2 className="font-bold text-red-600">
            If you are in immediate danger
          </h2>
          <p className="text-sm leading-6 text-muted">
            Call your local emergency number now. For non-emergency medical
            advice, contact a healthcare professional through Chat or Find a
            Doctor.
          </p>
          <a
            href="tel:911"
            className="flex h-12 items-center justify-center rounded-full bg-red-600 text-sm font-bold text-white"
          >
            Call local emergency services
          </a>
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
