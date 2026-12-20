import PostReportsView from "./PostReportsView";

export const metadata = {
  title: "Post Reports | Vitality",
  robots: { index: false, follow: false },
};

export default function AdminReportsPage() {
  return <PostReportsView />;
}
