import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { CARD } from "../_components/dashboard/ui/primitives";

export const metadata = {
  title: { absolute: "Packages | Vitality" },
  robots: { index: false, follow: false },
};

export default function PackagesPage() {
  const packages = [
    [
      "Essential Health Check",
      "$89",
      "Vitals, CBC, metabolic and kidney markers",
    ],
    ["Heart Health Package", "$149", "ECG, lipid panel and cardiology review"],
  ];
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <h1 className="text-2xl font-bold">Health packages</h1>
        <div className="grid gap-4 md:grid-cols-2">
          {packages.map(([name, price, description]) => (
            <section key={name} className={`${CARD} flex flex-col gap-3 p-6`}>
              <h2 className="font-bold">{name}</h2>
              <p className="text-sm text-muted">{description}</p>
              <p className="mt-auto text-xl font-bold text-primary">{price}</p>
            </section>
          ))}
        </div>
      </main>
      <BottomNav />
    </div>
  );
}
