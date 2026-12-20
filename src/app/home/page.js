import BottomNav from "../_components/dashboard/BottomNav";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import SearchBar from "../_components/dashboard/SearchBar";
import PostsFeed from "./PostsFeed";

export const metadata = {
  title: { absolute: "Home | Vitality" },
  robots: { index: false, follow: false }, // private page
};

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <SearchBar />
        <PostsFeed />
      </main>

      <BottomNav />
    </div>
  );
}
