import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";

export const metadata = {
  title: { absolute: "Find Labs | Vitality" },
  robots: { index: false, follow: false },
};

export default function LabsPage() {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <h1 className="text-2xl font-bold">Find labs</h1>
        <search>
          <form action="/labs" className="flex gap-2">
            <label htmlFor="lab-query" className="sr-only">
              Search lab tests
            </label>
            <input
              id="lab-query"
              name="q"
              className="h-12 min-w-0 flex-1 rounded-full border border-border bg-surface px-5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="Search tests or lab names"
            />
            <button
              type="submit"
              className="h-12 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground"
            >
              Search
            </button>
          </form>
        </search>
        <section className={`${CARD} p-8 text-center`}>
          <h2 className="font-bold">Lab directory is not connected yet</h2>
          <p className="mt-2 text-sm text-muted">
            Search is ready, but no lab provider is configured for this
            environment.
          </p>
        </section>
      </main>
      <BottomNav />
    </div>
  );
}
