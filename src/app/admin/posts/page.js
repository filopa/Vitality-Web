import PostModerationView from "./PostModerationView";

export const metadata = {
  title: "Post Moderation | Vitality",
  robots: { index: false, follow: false },
};

export default function AdminPostsPage() {
  return <PostModerationView />;
}
