"use client";

import { Play, Video } from "lucide-react";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { useCall } from "@/app/_components/calls/CallProvider";

const MEDIA_PLAY_EVENT = "vitality:media-play";

export function notifyMediaPlay(sourceId) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(MEDIA_PLAY_EVENT, { detail: { sourceId } }),
  );
}

function buildPlayableEmbedUrl(embedUrl) {
  if (!embedUrl) return "";
  try {
    const parsed = new URL(embedUrl);
    parsed.searchParams.set("autoplay", "true");
    parsed.searchParams.set("preload", "true");
    parsed.searchParams.set("responsive", "true");
    return parsed.toString();
  } catch {
    return embedUrl;
  }
}

function RouteChangeStopper({ onRouteChange }) {
  const pathname = usePathname();
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      onRouteChange();
    }
  }, [onRouteChange, pathname]);

  return null;
}

/**
 * Viewport-, route-, and call-aware Bunny Stream video player:
 * - Never autoplays or mounts off-screen iframes while scrolling.
 * - Starts playing in 1 tap when the user clicks Play.
 * - Immediately unmounts & stops audio when scrolled out of view,
 *   when another video/voice note starts, when a call rings/starts,
 *   when the browser tab is backgrounded, or when navigating away.
 */
export default function SmartVideoPlayer({
  embedUrl,
  title = "Video",
  subtitle = "",
  className = "aspect-video max-h-[75dvh] w-full",
}) {
  const playerId = useId();
  const { call: activeCall, starting: startingCall } = useCall();
  const containerRef = useRef(null);
  const [playing, setPlaying] = useState(false);

  // Stop immediately when a call is incoming, outgoing, or active
  useEffect(() => {
    if (activeCall || startingCall) {
      setPlaying(false);
    }
  }, [activeCall, startingCall]);

  // Stop when another video or voice message starts playing, or when tab hides
  useEffect(() => {
    if (!playing) return undefined;

    const handleOtherMediaPlay = (event) => {
      if (event.detail?.sourceId !== playerId) {
        setPlaying(false);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        setPlaying(false);
      }
    };
    const handlePageHide = () => setPlaying(false);

    window.addEventListener(MEDIA_PLAY_EVENT, handleOtherMediaPlay);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener(MEDIA_PLAY_EVENT, handleOtherMediaPlay);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [playerId, playing]);

  // Stop & unmount iframe automatically when scrolled out of the viewport
  useEffect(() => {
    if (!playing) return undefined;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry && !entry.isIntersecting) {
          setPlaying(false);
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [playing]);

  if (!embedUrl) return null;

  const handlePlay = () => {
    if (activeCall || startingCall) return;
    notifyMediaPlay(playerId);
    setPlaying(true);
  };

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden bg-slate-950 ${className}`}
    >
      {playing && (
        <Suspense fallback={null}>
          <RouteChangeStopper onRouteChange={() => setPlaying(false)} />
        </Suspense>
      )}
      {playing ? (
        <iframe
          src={buildPlayableEmbedUrl(embedUrl)}
          title={title}
          className="absolute inset-0 size-full border-0"
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="origin"
        />
      ) : (
        <button
          type="button"
          onClick={handlePlay}
          aria-label={`Play ${title}`}
          className="group absolute inset-0 flex size-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-900 via-slate-950 to-cyan-950/70 px-6 text-center text-white transition hover:from-slate-900 hover:to-cyan-900/70"
        >
          <span className="grid size-16 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_8px_30px_rgba(0,216,220,0.35)] transition-transform duration-200 group-hover:scale-110">
            <Play size={26} fill="currentColor" className="translate-x-0.5" />
          </span>
          <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1 text-xs font-semibold text-white/90 backdrop-blur-sm">
            <Video size={13} className="text-primary" />
            <span className="max-w-[220px] truncate">
              {subtitle || "Tap to play video"}
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
