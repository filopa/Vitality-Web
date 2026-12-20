import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import SearchResults from "./search-results";

export const instant = false;

export const metadata = {
  title: { absolute: "Search people | Vitality" },
  robots: { index: false, follow: false },
};

export default async function SearchPage({ searchParams }) {
  const params = await searchParams;
  const rawQuery = params?.q;
  const query = Array.isArray(rawQuery)
    ? (rawQuery[0] ?? "")
    : (rawQuery ?? "");

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-6 lg:pb-12">
        <div>
          <h1 className="text-2xl font-bold">Search people</h1>
          <p className="mt-1 text-sm text-muted">
            Find any Vitality member by name, username, email, or phone number.
          </p>
        </div>
        <SearchResults initialQuery={query} />
      </main>
      <BottomNav />
    </div>
  );
}
