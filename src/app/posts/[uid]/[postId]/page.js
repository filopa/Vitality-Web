import { Suspense } from "react";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import DashboardHeader from "@/app/_components/dashboard/DashboardHeader";
import PostsFeed from "@/app/home/PostsFeed";

export const metadata = {
  title: "Post | Vitality",
  robots: { index: false, follow: false },
};

async function PostDetail({ params, searchParams }) {
  const [{ uid, postId }, query] = await Promise.all([params, searchParams]);
  return (
    <PostsFeed
      singlePostTarget={{ uid, postId }}
      focusCommentId={
        typeof query?.commentId === "string" ? query.commentId : ""
      }
      focusParentCommentId={
        typeof query?.parentCommentId === "string" ? query.parentCommentId : ""
      }
      openComments={query?.openComments === "1"}
    />
  );
}

export default function PostPage({ params, searchParams }) {
  return (
    <div className="min-h-dvh bg-background font-brand text-foreground lg:pl-24">
      <DashboardHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pb-32 pt-4 lg:pb-12">
        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted">
              Loading post…
            </div>
          }
        >
          <PostDetail params={params} searchParams={searchParams} />
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </div>
  );
}
