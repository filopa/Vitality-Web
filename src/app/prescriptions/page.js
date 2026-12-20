import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";

export const metadata = {
  title: { absolute: "Prescriptions | Vitality" },
  robots: { index: false, follow: false },
};

export default function PrescriptionsPage() {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <h1 className="text-2xl font-bold">Prescriptions</h1>
        <section className={`${CARD} p-8 text-center`}>
          <h2 className="font-bold">No prescriptions yet</h2>
          <p className="mt-2 text-sm text-muted">
            Prescriptions issued by your doctors will appear here.
          </p>
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
