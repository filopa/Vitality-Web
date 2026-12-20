import Image from "next/image";
import Link from "next/link";

export default function Logo({ href }) {
  const content = (
    <>
      <Image
        className="h-10 w-10 shrink-0 sm:h-12 sm:w-12"
        src="https://f003.backblazeb2.com/file/Video-Dolphin/android-icon-foreground.png"
        alt="Vitality"
        width={48}
        height={48}
      />
      <span className="text-xl font-bold tracking-tight sm:text-2xl">
        Vitality
      </span>
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="flex shrink-0 items-center gap-1.5 transition hover:opacity-90"
      >
        {content}
      </Link>
    );
  }

  return (
    <div className="flex shrink-0 items-center justify-center gap-1.5">
      {content}
    </div>
  );
}
