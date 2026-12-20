"use client";

import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  CornerUpLeft,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Maximize2,
  Mic,
  MoreVertical,
  Paperclip,
  Pause,
  Phone,
  Play,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  Video,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useCall } from "@/app/_components/calls/CallProvider";
import SmartVideoPlayer, {
  notifyMediaPlay,
} from "@/app/_components/media/SmartVideoPlayer";
import DoctorRecordAccessButton from "@/app/_components/records/DoctorRecordAccessButton";
import ConfirmDialog from "@/app/_components/ui/ConfirmDialog";
import ThemeToggle from "@/app/theme-toggle";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { uploadToStorage } from "@/lib/client/upload";

const MAX_CHAT_ATTACHMENT_SIZE = 25 * 1024 * 1024;
const MAX_CHAT_VIDEO_SIZE = 200 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 2000;
const WAVEFORM_BARS = 28;

function formatMessageTime(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  return date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMessageDate(timestamp) {
  if (!timestamp) return "Today";
  const date = new Date(timestamp);
  const now = new Date();
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) /
      (1000 * 60 * 60 * 24),
  );

  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function formatFileSize(size) {
  if (!Number.isFinite(size) || size <= 0) return "";
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getMessagePreview(message) {
  if (message.text) return message.text;
  if (message.sharedPost) return "Shared a post";
  if (message.media?.kind === "image") return "Photo";
  if (message.media?.kind === "pdf")
    return message.media.name || "PDF document";
  if (message.media?.kind === "video") return message.media.name || "Video";
  if (message.media?.kind === "audio") return "Voice message";
  return "";
}

function formatAudioTime(time) {
  const seconds = Number.isFinite(time) ? Math.max(0, Math.floor(time)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function resampleWaveform(samples, targetCount = WAVEFORM_BARS) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return Array.from({ length: targetCount }, (_, i) => {
      const wave =
        0.28 +
        0.48 * Math.abs(Math.sin(i * 0.65 + 0.7)) *
          (0.6 + 0.4 * Math.cos(i * 0.35));
      return Math.round(Math.min(0.95, Math.max(0.15, wave)) * 100) / 100;
    });
  }
  const result = [];
  const step = samples.length / targetCount;
  for (let i = 0; i < targetCount; i += 1) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = start; j < end && j < samples.length; j += 1) {
      sum += Number(samples[j]) || 0.12;
    }
    const avg = sum / Math.max(1, end - start);
    result.push(Math.round(Math.min(1, Math.max(0.12, avg)) * 100) / 100);
  }
  return result;
}

function ChatImage({ media }) {
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  if (!media.publicUrl) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`View image: ${media.name || "Photo"}`}
        className="group relative mb-2 block aspect-[4/3] w-full max-w-[320px] overflow-hidden rounded-2xl bg-black/10 text-left shadow-sm"
      >
        <Image
          src={media.publicUrl}
          alt={media.name || "Shared image"}
          fill
          unoptimized
          sizes="320px"
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <span className="absolute inset-0 flex items-end justify-between bg-gradient-to-t from-black/60 via-transparent to-transparent p-3 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="max-w-[85%] truncate text-xs font-medium">
            {media.name || "Photo"}
          </span>
          <Maximize2 size={17} aria-hidden="true" />
        </span>
      </button>

      <dialog
        ref={dialogRef}
        aria-label={`Image preview: ${media.name || "Photo"}`}
        onCancel={() => setIsOpen(false)}
        onClose={() => setIsOpen(false)}
        className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-none border-0 bg-transparent p-0 text-white backdrop:bg-black/80 backdrop:backdrop-blur-sm"
      >
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          aria-label="Close image preview"
          className="absolute inset-0 cursor-default border-0 bg-transparent p-0"
        />
        <div className="relative z-10 mx-auto flex h-full max-h-[94dvh] w-full max-w-6xl flex-col p-3 sm:p-6">
          <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {media.name || "Photo"}
              </p>
              <p className="text-xs text-white/65">
                {formatFileSize(media.size)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close image preview"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            >
              <X size={20} />
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            <Image
              src={media.publicUrl}
              alt={media.name || "Shared image"}
              fill
              unoptimized
              sizes="100vw"
              className="object-contain"
            />
          </div>
        </div>
      </dialog>
    </>
  );
}

function ChatAudioPlayer({ media, isMe }) {
  const playerId = useId();
  const { call: activeCall, starting: startingCall } = useCall();
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const fallbackDuration =
    Number.isFinite(Number(media.durationSec)) && Number(media.durationSec) > 0
      ? Number(media.durationSec)
      : 0;
  const [duration, setDuration] = useState(fallbackDuration);
  const [playError, setPlayError] = useState("");

  // Pause automatically when a call starts/rings or when another audio/video starts playing
  useEffect(() => {
    if ((activeCall || startingCall) && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [activeCall, startingCall]);

  useEffect(() => {
    const handleOtherMediaPlay = (event) => {
      if (
        event.detail?.sourceId !== playerId &&
        audioRef.current &&
        !audioRef.current.paused
      ) {
        audioRef.current.pause();
      }
    };
    window.addEventListener("vitality:media-play", handleOtherMediaPlay);
    return () =>
      window.removeEventListener("vitality:media-play", handleOtherMediaPlay);
  }, [playerId]);

  const bars = useMemo(
    () => resampleWaveform(media.waveform, WAVEFORM_BARS),
    [media.waveform],
  );

  const effectiveDuration = duration || fallbackDuration;
  const progress =
    effectiveDuration > 0
      ? Math.min(1, Math.max(0, currentTime / effectiveDuration))
      : 0;

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio || !media.publicUrl) return;

    if (audio.paused) {
      if (audio.ended) audio.currentTime = 0;
      notifyMediaPlay(playerId);
      try {
        audio.playbackRate = playbackRate;
        await audio.play();
        setPlayError("");
      } catch {
        setPlayError("Couldn't play this audio.");
      }
    } else {
      audio.pause();
    }
  };

  const cycleSpeed = () => {
    const next = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    setPlaybackRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const handleSeekBar = (index) => {
    const audio = audioRef.current;
    if (!audio || !effectiveDuration) return;
    const targetTime = ((index + 0.5) / bars.length) * effectiveDuration;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  return (
    <div
      className={`mb-1.5 flex w-[min(66vw,260px)] max-w-full items-center gap-2.5 rounded-2xl border px-3 py-2.5 ${
        isMe
          ? "border-primary-foreground/20 bg-black/15"
          : "border-border/60 bg-background/85"
      }`}
    >
      <button
        type="button"
        onClick={togglePlayback}
        aria-label={playing ? "Pause voice message" : "Play voice message"}
        className={`grid size-9 shrink-0 place-items-center rounded-full shadow-sm transition hover:scale-105 ${
          isMe
            ? "bg-primary-foreground text-primary"
            : "bg-primary text-primary-foreground"
        }`}
      >
        {playing ? (
          <Pause size={15} fill="currentColor" />
        ) : (
          <Play size={15} fill="currentColor" className="translate-x-0.5" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        {/* Interactive waveform bars */}
        <div
          className="flex h-7 items-center gap-[2px]"
          role="group"
          aria-label="Voice message waveform"
        >
          {bars.map((amp, index) => {
            const barRatio = (index + 1) / bars.length;
            const filled = barRatio <= progress;
            return (
              <button
                key={index}
                type="button"
                onClick={() => handleSeekBar(index)}
                aria-label={`Seek to ${Math.round((index / bars.length) * 100)}%`}
                className="flex h-full flex-1 items-center justify-center p-0"
              >
                <span
                  style={{ height: `${Math.round(Math.max(18, amp * 100))}%` }}
                  className={`w-[3px] rounded-full transition-colors ${
                    filled
                      ? isMe
                        ? "bg-primary-foreground"
                        : "bg-primary"
                      : isMe
                        ? "bg-primary-foreground/35"
                        : "bg-muted/35"
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="mt-1 flex items-center justify-between gap-2">
          <span
            className={`text-[10px] font-medium tabular-nums ${
              isMe ? "text-primary-foreground/80" : "text-muted"
            }`}
          >
            {playing || currentTime > 0
              ? formatAudioTime(currentTime)
              : formatAudioTime(effectiveDuration)}
            {effectiveDuration > 0 && (playing || currentTime > 0)
              ? ` / ${formatAudioTime(effectiveDuration)}`
              : ""}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold transition ${
              isMe
                ? "bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25"
                : "bg-accent text-foreground hover:bg-border"
            }`}
          >
            {playbackRate}x
          </button>
        </div>

        {playError && (
          <p role="alert" className="mt-1 text-[10px] text-rose-500">
            {playError}
          </p>
        )}
      </div>

      {/* biome-ignore lint/a11y/useMediaCaption: Voice messages do not include caption tracks. */}
      <audio
        ref={audioRef}
        src={media.publicUrl}
        preload="metadata"
        className="hidden"
        onLoadedMetadata={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onDurationChange={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(event) =>
          setCurrentTime(event.currentTarget.currentTime)
        }
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => {
          setPlaying(false);
          setPlayError("Couldn't load this audio.");
        }}
      />
    </div>
  );
}

function ChatMedia({ media, isMe }) {
  if (media.provider === "bunny" && media.kind === "video") {
    return (
      <div className="mb-2 w-[min(68vw,300px)] max-w-full overflow-hidden rounded-2xl border border-white/10 bg-black shadow-md">
        <SmartVideoPlayer
          embedUrl={media.embedUrl}
          title={media.name || "Shared video"}
          subtitle="Tap to play"
          className="aspect-video w-full"
        />
        <div className="flex items-center justify-between gap-3 px-3 py-2 text-white">
          <span className="min-w-0 truncate text-xs font-semibold">
            {media.name || "Video"}
          </span>
          <span className="shrink-0 text-[10px] text-white/65">
            {formatFileSize(media.size)}
          </span>
        </div>
      </div>
    );
  }

  if (media.kind === "image") {
    return <ChatImage media={media} />;
  }

  if (media.kind === "audio") {
    return <ChatAudioPlayer media={media} isMe={isMe} />;
  }

  if (media.kind === "pdf" && media.publicUrl) {
    return (
      <a
        href={media.publicUrl}
        target="_blank"
        rel="noreferrer"
        className={`mb-2 flex w-[min(100%,300px)] items-center gap-3 rounded-xl border p-3 transition ${
          isMe
            ? "border-primary-foreground/20 bg-black/15 text-primary-foreground hover:bg-black/25"
            : "border-border/60 bg-background/70 text-foreground hover:bg-background"
        }`}
      >
        <FileText size={22} className="shrink-0" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">
            {media.name || "PDF document"}
          </span>
          <span className="block text-xs opacity-75">
            PDF · {formatFileSize(media.size)} · Open
          </span>
        </span>
      </a>
    );
  }

  return null;
}

function Avatar({ name, photo, size = "size-9" }) {
  const initials = (name || "?")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={`relative shrink-0 overflow-hidden rounded-full ${size}`}>
      {photo ? (
        <Image
          src={photo}
          alt={name || "Avatar"}
          fill
          unoptimized
          sizes="40px"
          className="rounded-full object-cover"
        />
      ) : (
        <div className="grid size-full place-items-center rounded-full bg-primary/15 text-xs font-bold text-primary">
          {initials}
        </div>
      )}
    </div>
  );
}

function StatusTick({ seen, pending }) {
  if (pending) {
    return (
      <LoaderCircle
        size={12}
        className="animate-spin text-primary-foreground/60"
      />
    );
  }
  if (seen) {
    return (
      <CheckCheck
        size={14}
        className="text-primary-foreground"
        title="Seen"
      />
    );
  }
  return (
    <Check size={14} className="text-primary-foreground/60" title="Sent" />
  );
}

// ─── Swipeable Message Bubble ─────────────────────────────────────────────────
function MessageBubble({
  msg,
  isMe,
  peerName,
  peerAvatar,
  onReply,
  onRequestDelete,
}) {
  const timeStr = formatMessageTime(msg.time);
  const isOptimistic = String(msg.id).startsWith("opt-");
  const [swipeX, setSwipeX] = useState(0);
  const swipeStartRef = useRef(null);
  const swipingRef = useRef(false);

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    swipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
    swipingRef.current = false;
  };

  const handleTouchMove = (e) => {
    if (!swipeStartRef.current || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - swipeStartRef.current.x;
    const dy = e.touches[0].clientY - swipeStartRef.current.y;

    if (!swipingRef.current) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        swipeStartRef.current = null;
        return;
      }
      if (dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        swipingRef.current = true;
      }
    }

    if (swipingRef.current) {
      // Rightward swipe with smooth elastic resistance up to 68px
      const clamped = Math.max(0, Math.min(68, dx * 0.72));
      setSwipeX(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (swipeX >= 42) {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignore unsupported vibrate
        }
      }
      onReply(msg);
    }
    swipeStartRef.current = null;
    swipingRef.current = false;
    setSwipeX(0);
  };

  const replyIndicatorOpacity = Math.min(1, swipeX / 42);

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="relative select-none sm:select-text"
    >
      {/* Swipe-to-reply visual icon revealed on the left */}
      {swipeX > 4 && (
        <div
          aria-hidden="true"
          style={{
            opacity: replyIndicatorOpacity,
            transform: `translateY(-50%) scale(${0.7 + 0.3 * replyIndicatorOpacity})`,
          }}
          className={`pointer-events-none absolute left-1 top-1/2 grid size-8 place-items-center rounded-full transition-colors ${
            swipeX >= 42
              ? "bg-primary text-primary-foreground shadow-md"
              : "bg-surface text-muted border border-border"
          }`}
        >
          <CornerUpLeft size={15} />
        </div>
      )}

      <div
        style={{
          transform: swipeX > 0 ? `translateX(${swipeX}px)` : undefined,
          transition: swipingRef.current ? "none" : "transform 180ms ease-out",
        }}
        className={`group relative flex items-end gap-2 ${
          isMe ? "flex-row-reverse" : ""
        }`}
      >
        {!isMe && <Avatar name={peerName} photo={peerAvatar} size="size-7" />}

        <div
          className={`relative flex min-w-0 flex-col rounded-2xl px-3.5 py-2.5 shadow-sm ${
            isMe
              ? "rounded-br-sm bg-primary text-primary-foreground"
              : "rounded-bl-sm border border-border/50 bg-surface text-foreground"
          }`}
          style={{ maxWidth: "min(80vw, 360px)" }}
        >
          {msg.reply && (
            <div
              className={`mb-2 rounded-lg border-l-2 px-2.5 py-1 text-xs ${
                isMe
                  ? "border-primary-foreground/60 bg-black/10 text-primary-foreground"
                  : "border-primary bg-primary/10 text-muted"
              }`}
            >
              <p className="text-[11px] font-bold opacity-90">
                {(isMe
                  ? msg.reply.senderId === msg.senderId
                  : msg.reply.senderId !== msg.senderId)
                  ? "You"
                  : peerName}
              </p>
              <p className="truncate text-[11px] italic opacity-80">
                {msg.reply.text}
              </p>
            </div>
          )}

          {msg.sharedPost ? (
            <Link
              href={`/posts/${encodeURIComponent(msg.sharedPost.uid)}/${encodeURIComponent(msg.sharedPost.postId)}`}
              className={`flex min-w-48 items-center gap-3 rounded-xl border p-3 transition hover:opacity-80 ${
                isMe
                  ? "border-primary-foreground/20 bg-black/10"
                  : "border-border bg-background"
              }`}
            >
              <Share2 size={18} className="shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">
                  Shared a post
                </span>
                <span className="block text-xs opacity-75">
                  View post on Vitality
                </span>
              </span>
            </Link>
          ) : null}

          {msg.media && <ChatMedia media={msg.media} isMe={isMe} />}

          {msg.text && !msg.sharedPost && (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
              {msg.text}
            </p>
          )}

          <div
            className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${
              isMe ? "text-primary-foreground/75" : "text-muted"
            }`}
          >
            <span>{timeStr}</span>
            {isMe && <StatusTick seen={msg.seen} pending={isOptimistic} />}
          </div>
        </div>

        {/* Desktop hover actions (Reply + Delete own message) */}
        <div
          className={`flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 ${
            isMe ? "order-first" : ""
          }`}
        >
          <button
            type="button"
            onClick={() => onReply(msg)}
            title="Reply (or swipe right on mobile)"
            aria-label="Reply to message"
            className="grid size-7 place-items-center rounded-full border border-border bg-surface text-muted shadow-sm hover:text-foreground"
          >
            <CornerUpLeft size={13} />
          </button>
          {isMe && !isOptimistic && (
            <button
              type="button"
              onClick={() => onRequestDelete(msg)}
              title="Unsend message"
              aria-label="Unsend message"
              className="grid size-7 place-items-center rounded-full border border-border bg-surface text-muted shadow-sm hover:text-rose-600"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ConversationView({ conversationId }) {
  const { userData, loading: authLoading } = useApp();
  const { call: activeCall, startCall, starting: startingCall } = useCall();
  const router = useRouter();
  const currentUid = userData?.uid;

  const [peer, setPeer] = useState({
    name: "Loading...",
    avatar: "",
    specialty: null,
    type: "user",
    online: false,
  });
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [replyingTo, setReplyingTo] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedFilePreview, setSelectedFilePreview] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [sendError, setSendError] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveBars, setLiveBars] = useState(() =>
    Array.from({ length: 24 }, () => 0.14),
  );
  const [resumeVideoId, setResumeVideoId] = useState(null);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockedByPeer, setBlockedByPeer] = useState(false);
  const [peerDoctorAccess, setPeerDoctorAccess] = useState(null);
  const [accessBusy, setAccessBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [messageToDelete, setMessageToDelete] = useState(null);
  const [deletingMessage, setDeletingMessage] = useState(false);

  const mainScrollRef = useRef(null);
  const textareaRef = useRef(null);
  const bottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const menuRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const animFrameRef = useRef(null);
  const recordingChunksRef = useRef([]);
  const recordedSamplesRef = useRef([]);
  const recordingStartAtRef = useRef(0);
  const recordingCancelRef = useRef(false);
  const uploadAbortControllerRef = useRef(null);
  const isInitialLoad = useRef(true);
  const sendingRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const activeConversationRef = useRef(conversationId);

  // Reset all state immediately when navigating to a different conversation (prevents cross-conversation leaks)
  useEffect(() => {
    activeConversationRef.current = conversationId;
    isInitialLoad.current = true;
    setMessages([]);
    setHasMore(false);
    setLoading(true);
    setInput("");
    setReplyingTo(null);
    setSelectedFile(null);
    setResumeVideoId(null);
    setSendError("");
    setBlockedByMe(false);
    setBlockedByPeer(false);
    setPeerDoctorAccess(null);
    setMenuOpen(false);
    setPeer({
      name: "Loading...",
      avatar: "",
      specialty: null,
      type: "user",
      online: false,
    });
  }, [conversationId]);

  // Image preview URL for selected photo attachment
  useEffect(() => {
    if (!selectedFile || !selectedFile.type.startsWith("image/")) {
      setSelectedFilePreview("");
      return undefined;
    }
    const url = URL.createObjectURL(selectedFile);
    setSelectedFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  // Close header overflow menu on outside click
  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [menuOpen]);

  useEffect(() => {
    if (!isRecording) return undefined;
    const intervalId = setInterval(
      () => setRecordingSeconds((seconds) => seconds + 1),
      1000,
    );
    return () => clearInterval(intervalId);
  }, [isRecording]);

  const stopRecordingResources = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
  }, []);

  useEffect(
    () => () => {
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
      stopRecordingResources();
      uploadAbortControllerRef.current?.abort();
    },
    [stopRecordingResources],
  );

  const sendFileDirectly = useCallback(
    async ({ file, text = "", replyPayload = null, audioMeta = null }) => {
      if (!file || !conversationId || !currentUid) return;
      sendingRef.current = true;
      setSending(true);
      setSendError("");

      const optimisticId = `opt-${Date.now()}`;
      const localAudioUrl =
        audioMeta && file.type.startsWith("audio/")
          ? URL.createObjectURL(file)
          : "";

      if (audioMeta) {
        setMessages((prev) => [
          ...prev,
          {
            id: optimisticId,
            messageId: optimisticId,
            senderId: currentUid,
            time: Date.now(),
            text: "",
            seen: false,
            reply: replyPayload,
            media: {
              provider: "b2-private",
              kind: "audio",
              publicUrl: localAudioUrl,
              mimeType: file.type,
              name: file.name,
              size: file.size,
              durationSec: audioMeta.durationSec,
              waveform: audioMeta.waveform,
            },
          },
        ]);
        setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 40);
      }

      try {
        const kind = file.type.startsWith("video/")
          ? "chat-video"
          : "chat-media";
        const controller = new AbortController();
        uploadAbortControllerRef.current = controller;
        setUploadingMedia(true);
        setUploadProgress(0);

        const uploaded = await uploadToStorage({
          kind,
          file,
          resumeVideoId: kind === "chat-video" ? resumeVideoId : undefined,
          signal: controller.signal,
          onProgress: setUploadProgress,
          onUploadPrepared: (upload) => {
            if (upload.provider === "bunny") setResumeVideoId(upload.videoId);
          },
        });

        const media = {
          ...uploaded,
          kind:
            kind === "chat-video"
              ? "video"
              : file.type.startsWith("image/")
                ? "image"
                : file.type === "application/pdf"
                  ? "pdf"
                  : "audio",
          mimeType: file.type,
          name: file.name,
          size: file.size,
          ...(audioMeta
            ? {
                durationSec: audioMeta.durationSec,
                waveform: audioMeta.waveform,
              }
            : {}),
        };

        setUploadingMedia(false);
        uploadAbortControllerRef.current = null;

        const res = await authedFetch(
          `/api/chat/${encodeURIComponent(conversationId)}`,
          {
            method: "POST",
            body: JSON.stringify({
              text,
              reply: replyPayload,
              media,
            }),
          },
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success || !json.data?.message) {
          throw new Error(json.message || "Failed to send attachment.");
        }

        const savedMessage = json.data.message;
        setMessages((prev) => {
          if (prev.some((m) => m.id === optimisticId)) {
            return prev.map((m) => (m.id === optimisticId ? savedMessage : m));
          }
          if (prev.some((m) => m.id === savedMessage.id)) return prev;
          return [...prev, savedMessage];
        });

        setSelectedFile(null);
        setResumeVideoId(null);
        setInput("");
        setReplyingTo(null);
        setUploadProgress(0);
        setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 50);
      } catch (error) {
        if (audioMeta) {
          setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        }
        setSendError(
          error?.name === "AbortError"
            ? "Upload cancelled. You can try again."
            : error instanceof Error
              ? error.message
              : "Network error while uploading attachment.",
        );
      } finally {
        if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
        setUploadingMedia(false);
        uploadAbortControllerRef.current = null;
        sendingRef.current = false;
        setSending(false);
      }
    },
    [conversationId, currentUid, resumeVideoId],
  );

  const handleSelectFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const allowedVideoTypes = ["video/mp4", "video/quicktime", "video/webm"];
    const allowedAttachmentTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "audio/aac",
      "audio/mpeg",
      "audio/mp4",
      "audio/ogg",
      "audio/wav",
      "audio/webm",
    ];
    const isVideo = allowedVideoTypes.includes(file.type);
    if (!isVideo && !allowedAttachmentTypes.includes(file.type)) {
      setSendError("Choose an image, PDF, audio file, or supported video.");
      return;
    }

    const maxSize = isVideo ? MAX_CHAT_VIDEO_SIZE : MAX_CHAT_ATTACHMENT_SIZE;
    if (file.size > maxSize) {
      setSendError(
        `This file is too large. The limit is ${isVideo ? "200" : "25"} MB.`,
      );
      return;
    }

    setSendError("");
    setSelectedFile(file);
    setResumeVideoId(null);
  };

  const startVoiceRecording = async () => {
    setSendError("");
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setSendError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      recordingChunksRef.current = [];
      recordedSamplesRef.current = [];
      recordingCancelRef.current = false;
      recordingStartAtRef.current = Date.now();

      // Live Web Audio Analyser for real-time voice waveform bars
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          const buffer = new Uint8Array(analyser.frequencyBinCount);
          let lastSampleAt = 0;

          const tick = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(buffer);
            let peak = 0;
            for (let i = 0; i < buffer.length; i += 1) {
              const v = Math.abs((buffer[i] - 128) / 128);
              if (v > peak) peak = v;
            }
            const level = Math.min(1, Math.max(0.12, peak * 2.6));
            const now = performance.now();
            if (now - lastSampleAt >= 75) {
              lastSampleAt = now;
              recordedSamplesRef.current.push(level);
              setLiveBars((prev) => [...prev.slice(1), level]);
            }
            animFrameRef.current = requestAnimationFrame(tick);
          };
          animFrameRef.current = requestAnimationFrame(tick);
        } catch {
          // Proceed with recording even if visualizer fails
        }
      }

      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const mimeType =
        typeof MediaRecorder.isTypeSupported === "function"
          ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type))
          : undefined;
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      mediaRecorderRef.current = recorder;
      let recordedBytes = 0;

      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        recordingChunksRef.current.push(event.data);
        recordedBytes += event.data.size;
        if (
          recordedBytes > MAX_CHAT_ATTACHMENT_SIZE &&
          recorder.state === "recording"
        ) {
          setSendError("Recording reached the 25 MB limit and was sent.");
          recorder.stop();
        }
      };

      recorder.onerror = () => {
        setSendError("The voice recording failed. Please try again.");
      };

      recorder.onstop = () => {
        const wasCancelled = recordingCancelRef.current;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recordingStartAtRef.current) / 100) / 10,
        );
        const waveform = resampleWaveform(
          recordedSamplesRef.current,
          WAVEFORM_BARS,
        );
        const blob = new Blob(recordingChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        stopRecordingResources();
        setIsRecording(false);
        setRecordingSeconds(0);
        setLiveBars(Array.from({ length: 24 }, () => 0.14));

        if (wasCancelled) return;

        const normalizedType = blob.type.split(";")[0].toLowerCase();
        const extension =
          normalizedType === "audio/mp4"
            ? "m4a"
            : normalizedType === "audio/ogg"
              ? "ogg"
              : "webm";

        if (!blob.size) {
          setSendError("No audio was recorded. Please try again.");
          return;
        }
        if (blob.size > MAX_CHAT_ATTACHMENT_SIZE) {
          setSendError("Recording is larger than the 25 MB attachment limit.");
          return;
        }
        if (
          !["audio/mp4", "audio/ogg", "audio/webm"].includes(normalizedType)
        ) {
          setSendError("This browser produced an unsupported audio format.");
          return;
        }

        const voiceFile = new File(
          [blob],
          `voice-message-${Date.now()}.${extension}`,
          { type: normalizedType },
        );
        const replyPayload = replyingTo
          ? {
              messageId: replyingTo.id || replyingTo.messageId,
              text: getMessagePreview(replyingTo),
              senderId: replyingTo.senderId,
            }
          : null;

        // Send voice message directly in 1 tap (no intermediate file chip)
        void sendFileDirectly({
          file: voiceFile,
          replyPayload,
          audioMeta: { durationSec, waveform },
        });
      };

      recorder.start(250);
      setIsRecording(true);
    } catch (error) {
      stopRecordingResources();
      setIsRecording(false);
      setSendError(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Allow microphone access to record a voice message."
          : "Couldn't start recording. Please check your microphone.",
      );
    }
  };

  const cancelVoiceRecording = () => {
    recordingCancelRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      stopRecordingResources();
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  };

  const finishAndSendVoice = () => {
    recordingCancelRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const clearSelectedFile = () => {
    if (sending) return;
    setSelectedFile(null);
    setResumeVideoId(null);
    setUploadProgress(0);
    setSendError("");
  };

  const fetchConversation = useCallback(
    async (isPolling = false) => {
      if (!conversationId || !currentUid) return;
      if (isPolling && (sendingRef.current || pollInFlightRef.current)) return;
      if (isPolling && document.visibilityState === "hidden") return;

      const requestedId = conversationId;
      pollInFlightRef.current = true;
      try {
        const markSeen =
          typeof document === "undefined" ||
          document.visibilityState === "visible";
        const res = await authedFetch(
          `/api/chat/${encodeURIComponent(requestedId)}?markSeen=${markSeen ? "true" : "false"}`,
        );
        const json = await res.json().catch(() => ({}));
        if (activeConversationRef.current !== requestedId) return;

        if (!res.ok) {
          if (json.code === "SELF_CHAT") router.replace("/chat");
          else if (!isPolling) {
            setSendError(json.message || "Could not load conversation.");
          }
          return;
        }
        if (json.success && json.data) {
          if (json.data.peer) setPeer(json.data.peer);
          setBlockedByMe(Boolean(json.data.blockedByMe));
          setBlockedByPeer(Boolean(json.data.blockedByPeer));
          setPeerDoctorAccess(json.data.peerDoctorAccess || null);

          if (Array.isArray(json.data.messages)) {
            if (!isPolling) setHasMore(Boolean(json.data.hasMore));

            const container = mainScrollRef.current;
            const nearBottom = container
              ? container.scrollHeight -
                  container.scrollTop -
                  container.clientHeight <
                160
              : true;

            let hadNewServerMessage = false;
            setMessages((prev) => {
              const serverMsgs = json.data.messages;
              const serverById = new Map(serverMsgs.map((m) => [m.id, m]));
              const oldestServerTime = serverMsgs[0]?.time ?? Infinity;

              const olderLoaded = prev.filter(
                (m) =>
                  !String(m.id).startsWith("opt-") &&
                  !serverById.has(m.id) &&
                  (m.time || 0) < oldestServerTime,
              );

              const pendingOpt = prev.filter(
                (m) =>
                  String(m.id).startsWith("opt-") &&
                  !serverMsgs.some(
                    (srv) =>
                      srv.senderId === m.senderId &&
                      srv.text === m.text &&
                      Math.abs(srv.time - m.time) < 30000,
                  ),
              );

              const merged = [...olderLoaded, ...serverMsgs, ...pendingOpt];
              if (merged.length > prev.length) hadNewServerMessage = true;

              if (
                prev.length === merged.length &&
                prev.every(
                  (item, index) =>
                    item.id === merged[index].id &&
                    item.seen === merged[index].seen,
                )
              ) {
                return prev;
              }
              return merged;
            });

            if (isInitialLoad.current) {
              isInitialLoad.current = false;
              setTimeout(() => {
                bottomRef.current?.scrollIntoView({ behavior: "auto" });
              }, 60);
            } else if (hadNewServerMessage && nearBottom) {
              setTimeout(() => {
                bottomRef.current?.scrollIntoView({ behavior: "smooth" });
              }, 50);
            }
          }
        }
      } catch (err) {
        console.error("Failed to load conversation:", err);
      } finally {
        pollInFlightRef.current = false;
        if (!isPolling && activeConversationRef.current === requestedId) {
          setLoading(false);
        }
      }
    },
    [conversationId, currentUid, router],
  );

  const loadOlderMessages = async () => {
    if (!conversationId || !currentUid || loadingOlder || !hasMore) return;
    const oldest = messages.find((m) => !String(m.id).startsWith("opt-"));
    if (!oldest?.time) return;

    const container = mainScrollRef.current;
    const prevScrollHeight = container?.scrollHeight || 0;

    setLoadingOlder(true);
    try {
      const res = await authedFetch(
        `/api/chat/${encodeURIComponent(conversationId)}?limit=50&before=${encodeURIComponent(String(oldest.time))}&beforeId=${encodeURIComponent(String(oldest.id))}&markSeen=false`,
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && Array.isArray(json.data?.messages)) {
        setHasMore(Boolean(json.data.hasMore));
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = json.data.messages.filter(
            (m) => !existingIds.has(m.id),
          );
          return [...uniqueOlder, ...prev];
        });
        // Preserve scroll position so prepended messages don't jump the viewport
        requestAnimationFrame(() => {
          if (container) {
            const delta = container.scrollHeight - prevScrollHeight;
            container.scrollTop += delta;
          }
        });
      }
    } catch (err) {
      console.error("Failed to load older messages:", err);
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!currentUid) {
      setLoading(false);
      return;
    }
    fetchConversation(false);

    const interval = setInterval(() => {
      fetchConversation(true);
    }, 3000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchConversation(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authLoading, currentUid, fetchConversation]);

  const handleReply = (msg) => {
    setReplyingTo(msg);
    setTimeout(() => textareaRef.current?.focus(), 30);
  };

  const handleSend = async () => {
    const cleanText = input.trim().slice(0, MAX_MESSAGE_LENGTH);
    const file = selectedFile;
    if ((!cleanText && !file) || sending || isRecording) return;

    const replyPayload = replyingTo
      ? {
          messageId: replyingTo.id || replyingTo.messageId,
          text: getMessagePreview(replyingTo),
          senderId: replyingTo.senderId,
        }
      : null;

    if (file) {
      await sendFileDirectly({ file, text: cleanText, replyPayload });
      return;
    }

    const optimisticId = `opt-${Date.now()}`;
    sendingRef.current = true;
    setSending(true);
    setSendError("");

    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        messageId: optimisticId,
        senderId: currentUid,
        time: Date.now(),
        text: cleanText,
        seen: false,
        reply: replyPayload,
      },
    ]);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setReplyingTo(null);
    setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 40);

    try {
      const res = await authedFetch(
        `/api/chat/${encodeURIComponent(conversationId)}`,
        {
          method: "POST",
          body: JSON.stringify({
            text: cleanText,
            reply: replyPayload,
          }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success || !json.data?.message) {
        throw new Error(json.message || "Failed to send message.");
      }

      const savedMessage = json.data.message;
      setMessages((prev) =>
        prev.map((m) => (m.id === optimisticId ? savedMessage : m)),
      );
    } catch (error) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInput(cleanText);
      setReplyingTo(replyingTo);
      setSendError(
        error instanceof Error
          ? error.message
          : "Network error while sending message.",
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleConfirmDeleteMessage = async () => {
    if (!messageToDelete || deletingMessage) return;
    setDeletingMessage(true);
    const targetId = messageToDelete.id || messageToDelete.messageId;
    try {
      const res = await authedFetch(
        `/api/chat/${encodeURIComponent(conversationId)}?messageId=${encodeURIComponent(targetId)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setMessages((prev) =>
          prev.filter((m) => (m.id || m.messageId) !== targetId),
        );
      } else {
        const json = await res.json().catch(() => ({}));
        setSendError(json.message || "Could not delete this message.");
      }
    } catch {
      setSendError("Network error while deleting message.");
    } finally {
      setDeletingMessage(false);
      setMessageToDelete(null);
    }
  };

  const handleRecordAccessDecision = async (action) => {
    if (!peer.uid || accessBusy) return;
    setAccessBusy(true);
    setSendError("");
    try {
      const res = await authedFetch("/api/auth/records/access", {
        method: "PATCH",
        body: JSON.stringify({ doctorUid: peer.uid, action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || "Could not update records access.");
      }
      setPeerDoctorAccess({ status: json.data?.status || action });
    } catch (err) {
      setSendError(err.message || "Could not update records access.");
    } finally {
      setAccessBusy(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!peer.uid || blockBusy) return;
    setBlockBusy(true);
    setMenuOpen(false);
    setSendError("");
    try {
      const res = await authedFetch("/api/auth/blocks", {
        method: blockedByMe ? "DELETE" : "POST",
        body: JSON.stringify({ targetUid: peer.uid }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || "Could not update block status.");
      }
      setBlockedByMe(!blockedByMe);
    } catch (err) {
      setSendError(err.message || "Could not update block status.");
    } finally {
      setBlockBusy(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleStartCall = async (mode) => {
    setSendError("");
    try {
      await startCall({
        peerUid: peer.uid || conversationId,
        peerName: peer.name,
        peerAvatar: peer.avatar,
        mode,
      });
    } catch (error) {
      setSendError(error.message || "Could not start the call.");
    }
  };

  const isBlocked = blockedByMe || blockedByPeer;

  return (
    <div className="flex h-dvh flex-col bg-background font-brand text-foreground antialiased">
      {/* ── Conversation header ── */}
      <header className="z-30 shrink-0 border-b border-border/50 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-3 py-3 sm:gap-3 sm:px-6">
          <Link
            href="/chat"
            aria-label="Back to chats"
            className="grid size-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground"
          >
            <ArrowLeft size={20} />
          </Link>

          <Link
            href={peer.uid ? `/profile/${encodeURIComponent(peer.uid)}` : "#"}
            className="flex min-w-0 flex-1 items-center gap-2.5"
          >
            <Avatar
              name={peer.name}
              photo={peer.avatar}
              size="size-9 sm:size-10"
            />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate text-sm font-bold text-foreground">
                <span className="truncate">{peer.name}</span>
                {peer.verified && (
                  <ShieldCheck
                    size={15}
                    className="shrink-0 text-primary"
                    aria-label="Verified account"
                    title="Verified account"
                  />
                )}
              </p>
              <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold">
                {peer.online ? (
                  <>
                    <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span className="text-emerald-500">ONLINE</span>
                  </>
                ) : (
                  <span className="truncate text-muted">
                    {peer.specialty || "Member"}
                  </span>
                )}
                {peer.username && (
                  <span className="hidden truncate text-muted sm:inline">
                    · @{peer.username}
                  </span>
                )}
              </p>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {peer.uid && !isBlocked && (
              <>
                {!peer.verified && (
                  <DoctorRecordAccessButton
                    patientUid={peer.uid}
                    patientName={peer.name}
                    compact
                  />
                )}
                <button
                  type="button"
                  onClick={() => handleStartCall("audio")}
                  disabled={Boolean(activeCall) || startingCall}
                  aria-label="Start audio call"
                  title="Audio call"
                  className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Phone size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall("video")}
                  disabled={Boolean(activeCall) || startingCall}
                  aria-label="Start video call"
                  title="Video call"
                  className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Video size={18} />
                </button>
              </>
            )}
            <div className="hidden sm:block">
              <ThemeToggle showLabel={false} />
            </div>
            {peer.uid && (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((open) => !open)}
                  aria-label="Conversation options"
                  aria-expanded={menuOpen}
                  className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground"
                >
                  <MoreVertical size={18} />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-11 z-40 w-52 overflow-hidden rounded-2xl border border-border bg-surface p-1.5 shadow-xl">
                    <Link
                      href={`/profile/${encodeURIComponent(peer.uid)}`}
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
                    >
                      <User size={15} className="text-muted" />
                      View profile
                    </Link>
                    <Link
                      href="/records"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
                    >
                      <ShieldCheck size={15} className="text-muted" />
                      Medical records privacy
                    </Link>
                    <button
                      type="button"
                      disabled={blockBusy}
                      onClick={handleToggleBlock}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
                    >
                      <Ban size={15} />
                      {blockedByMe ? "Unblock user" : "Block user"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Patient-side Record Access Banner when chatting with a verified doctor */}
        {peer.verified &&
          peerDoctorAccess &&
          ["pending", "approved"].includes(peerDoctorAccess.status) && (
            <div className="border-t border-border/50 bg-primary/5">
              <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:px-6">
                <div className="flex items-center gap-2 text-foreground">
                  <ShieldAlert size={15} className="shrink-0 text-primary" />
                  <span>
                    {peerDoctorAccess.status === "pending"
                      ? `Dr. ${peer.name} requested access to view your medical reports.`
                      : `Dr. ${peer.name} currently has access to your medical reports.`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {peerDoctorAccess.status === "pending" ? (
                    <>
                      <button
                        type="button"
                        disabled={accessBusy}
                        onClick={() => handleRecordAccessDecision("approve")}
                        className="rounded-full bg-primary px-3 py-1 font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={accessBusy}
                        onClick={() => handleRecordAccessDecision("decline")}
                        className="rounded-full border border-border bg-surface px-3 py-1 font-semibold text-foreground transition hover:bg-accent disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={accessBusy}
                      onClick={() => handleRecordAccessDecision("revoke")}
                      className="rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1 font-semibold text-rose-600 transition hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-400"
                    >
                      Revoke access
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
      </header>

      {/* ── Messages area ── */}
      <main ref={mainScrollRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3.5 px-4 py-6 sm:px-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-20 text-sm text-muted">
              <span className="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <span>Loading conversation...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-20 text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                <Send size={20} />
              </div>
              <h3 className="text-base font-bold text-foreground">
                Start the conversation
              </h3>
              <p className="max-w-xs text-xs text-muted">
                Say hello to {peer.name}. Private Vitality conversation — media
                attachments are stored in private cloud storage.
              </p>
            </div>
          ) : (
            <>
              {hasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    disabled={loadingOlder}
                    className="rounded-full border border-border bg-surface px-4 py-1.5 text-xs font-semibold text-foreground transition hover:bg-accent disabled:opacity-50"
                  >
                    {loadingOlder ? "Loading older…" : "Load older messages"}
                  </button>
                </div>
              )}

              {messages.map((msg, index) => {
                const isMe = msg.senderId === currentUid;
                const currentDay = formatMessageDate(msg.time);
                const prevDay =
                  index > 0 ? formatMessageDate(messages[index - 1]?.time) : "";
                const showDateDivider = currentDay && currentDay !== prevDay;
                return (
                  <div
                    key={msg.id || msg.messageId}
                    className="flex flex-col gap-3"
                  >
                    {showDateDivider && (
                      <div className="flex items-center justify-center">
                        <span className="rounded-full bg-accent px-4 py-1 text-[11px] font-semibold text-muted">
                          {currentDay}
                        </span>
                      </div>
                    )}
                    <MessageBubble
                      msg={msg}
                      isMe={isMe}
                      peerName={peer.name}
                      peerAvatar={peer.avatar}
                      onReply={handleReply}
                      onRequestDelete={(m) => setMessageToDelete(m)}
                    />
                  </div>
                );
              })}
            </>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* ── Input bar ── */}
      <footer className="shrink-0 border-t border-border/50 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-3xl flex-col px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf,audio/aac,audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm,video/mp4,video/quicktime,video/webm"
            onChange={handleSelectFile}
            className="hidden"
          />

          {isBlocked && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-xs text-muted">
              <span>
                {blockedByMe
                  ? "You blocked this user. Unblock them to send messages or start calls."
                  : "You can no longer message this conversation."}
              </span>
              {blockedByMe && (
                <button
                  type="button"
                  disabled={blockBusy}
                  onClick={handleToggleBlock}
                  className="shrink-0 rounded-full bg-primary px-3 py-1 font-bold text-primary-foreground"
                >
                  Unblock
                </button>
              )}
            </div>
          )}

          {!isBlocked && (
            <>
              {/* Replying banner */}
              {replyingTo && (
                <div className="mb-2 flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-foreground">
                  <div className="flex items-center gap-2 truncate">
                    <CornerUpLeft size={13} className="shrink-0 text-primary" />
                    <span className="shrink-0 font-semibold text-primary">
                      Replying to:
                    </span>
                    <span className="truncate italic text-muted">
                      {getMessagePreview(replyingTo)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="ml-2 text-muted hover:text-foreground"
                    title="Cancel reply"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {/* Selected attachment preview */}
              {selectedFile && !isRecording && (
                <div className="mb-2 flex items-center gap-3 rounded-xl border border-border/60 bg-surface px-3 py-2">
                  {selectedFilePreview ? (
                    <div className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-accent">
                      <Image
                        src={selectedFilePreview}
                        alt=""
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    </div>
                  ) : selectedFile.type.startsWith("image/") ? (
                    <ImageIcon size={18} className="shrink-0 text-primary" />
                  ) : (
                    <FileText size={18} className="shrink-0 text-primary" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold">
                      {selectedFile.name}
                    </span>
                    <span className="block text-[11px] text-muted">
                      {formatFileSize(selectedFile.size)}
                    </span>
                  </span>
                  {!sending && (
                    <button
                      type="button"
                      onClick={clearSelectedFile}
                      aria-label="Remove attachment"
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent hover:text-foreground"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              )}

              {uploadingMedia && (
                <div className="mb-2 rounded-xl border border-border/60 bg-surface px-3 py-2">
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="font-medium text-muted">
                      Sending attachment · {uploadProgress}%
                    </span>
                    <button
                      type="button"
                      onClick={() => uploadAbortControllerRef.current?.abort()}
                      className="font-semibold text-primary hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-accent"
                    role="progressbar"
                    aria-label="Attachment upload progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={uploadProgress}
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-[width]"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {sendError && (
                <p
                  role="alert"
                  className="mb-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400"
                >
                  {sendError}
                </p>
              )}

              {/* Live Waveform Voice Recording Bar (1-tap send directly as voice message!) */}
              {isRecording ? (
                <div className="flex items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/5 px-3 py-2">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    aria-label="Cancel voice recording"
                    title="Cancel recording"
                    className="grid size-9 shrink-0 place-items-center rounded-xl text-rose-600 transition hover:bg-rose-500/15 dark:text-rose-400"
                  >
                    <Trash2 size={18} />
                  </button>

                  <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-rose-500" />
                  <span className="shrink-0 text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    {Math.floor(recordingSeconds / 60)}:
                    {String(recordingSeconds % 60).padStart(2, "0")}
                  </span>

                  {/* Live animated waveform bars */}
                  <div
                    className="flex h-8 flex-1 items-center justify-center gap-[3px] overflow-hidden px-1"
                    aria-hidden="true"
                  >
                    {liveBars.map((level, idx) => (
                      <span
                        key={idx}
                        style={{
                          height: `${Math.round(Math.max(18, level * 100))}%`,
                        }}
                        className="w-[3px] rounded-full bg-primary transition-[height] duration-75"
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={finishAndSendVoice}
                    aria-label="Send voice message"
                    title="Send voice message"
                    className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-md transition hover:opacity-90"
                  >
                    <Send size={16} />
                  </button>
                </div>
              ) : (
                <div className="flex items-end gap-2">
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                      aria-label="Attach a file"
                      title="Attach an image, PDF, audio, or video"
                      className="grid size-10 place-items-center rounded-xl text-muted transition hover:bg-accent hover:text-foreground disabled:opacity-40"
                    >
                      <Paperclip size={19} />
                    </button>
                  </div>

                  {/* Text field */}
                  <div className="relative flex-1">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      maxLength={MAX_MESSAGE_LENGTH}
                      value={input}
                      onChange={(e) => {
                        setInput(e.target.value);
                        if (sendError) setSendError("");
                        e.target.style.height = "auto";
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`;
                      }}
                      onKeyDown={handleKeyDown}
                      placeholder="Write a message..."
                      aria-label="Message"
                      className="w-full resize-none rounded-2xl border border-border/60 bg-surface py-2.5 pl-4 pr-12 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
                      style={{ maxHeight: 132 }}
                    />

                    {input.length >= 1500 && (
                      <span
                        className={`absolute bottom-2.5 right-3 text-[10px] font-bold ${
                          input.length >= 1900
                            ? "text-rose-500"
                            : "text-amber-500"
                        }`}
                      >
                        {input.length}/{MAX_MESSAGE_LENGTH}
                      </span>
                    )}
                  </div>

                  {/* Dynamic Send or Voice Mic button (WhatsApp-style) */}
                  {input.trim() || selectedFile ? (
                    <button
                      type="button"
                      onClick={handleSend}
                      disabled={sending}
                      aria-label={sending ? "Sending message" : "Send message"}
                      className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-md transition hover:opacity-90 disabled:opacity-40"
                    >
                      {sending ? (
                        <LoaderCircle size={17} className="animate-spin" />
                      ) : (
                        <Send size={16} />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startVoiceRecording}
                      disabled={sending}
                      aria-label="Record voice message"
                      title="Record voice message"
                      className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-40"
                    >
                      <Mic size={19} />
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </footer>

      <ConfirmDialog
        open={Boolean(messageToDelete)}
        title="Unsend message?"
        message="This message will be permanently removed from the conversation for both participants."
        confirmLabel="Unsend"
        busy={deletingMessage}
        onConfirm={handleConfirmDeleteMessage}
        onCancel={() => setMessageToDelete(null)}
      />
    </div>
  );
}
