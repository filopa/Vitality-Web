"use client";

import { useEffect, useRef, useState } from "react";
import { searchUsers } from "@/lib/client/user-search";

function getActiveMention(text, cursor) {
  const prefix = text.slice(0, cursor);
  const match = /(^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{0,30})$/.exec(prefix);
  if (!match) return null;

  return {
    query: match[2],
    start: prefix.length - match[0].length + match[1].length,
  };
}

export default function MentionTextarea({
  value,
  onChange,
  maxLength = 500,
  rows = 3,
  placeholder,
  ariaLabel,
  disabled = false,
  className,
  containerClassName = "",
  suggestionsAbove = false,
}) {
  const textareaRef = useRef(null);
  const [cursor, setCursor] = useState(value.length);
  const [suggestions, setSuggestions] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const activeMention = getActiveMention(value, cursor);
  const query = activeMention?.query || "";

  useEffect(() => {
    setActiveIndex(0);
  }, [suggestions.length, query]);

  useEffect(() => {
    if (query.length < 2) {
      setSuggestions([]);
      setSearchError("");
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      setSearching(true);
      setSearchError("");
      try {
        setSuggestions(
          await searchUsers(query, { limit: 6, signal: controller.signal }),
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setSearchError(
            error.message || "Could not load mention suggestions.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 200);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [query]);

  function updateCursor(event) {
    setCursor(event.currentTarget.selectionStart ?? value.length);
  }

  function selectMention(user) {
    if (!activeMention) return;
    const prefix = value.slice(0, activeMention.start);
    const suffix = value.slice(cursor);
    const inserted = `@${user.username} `;
    const combined = `${prefix}${inserted}${suffix}`;
    const nextValue = combined.slice(0, maxLength);
    const nextCursor = Math.min(prefix.length + inserted.length, nextValue.length);

    onChange(nextValue);
    setCursor(nextCursor);
    setSuggestions([]);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  }

  function handleKeyDown(event) {
    if (!activeMention || suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(
        (prev) => (prev - 1 + suggestions.length) % suggestions.length,
      );
    } else if (event.key === "Enter" || event.key === "Tab") {
      const selected = suggestions[activeIndex];
      if (selected) {
        event.preventDefault();
        selectMention(selected);
      }
    } else if (event.key === "Escape") {
      setSuggestions([]);
    }
  }

  return (
    <div className={`relative ${containerClassName}`}>
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          updateCursor(event);
        }}
        onKeyDown={handleKeyDown}
        onSelect={updateCursor}
        maxLength={maxLength}
        rows={rows}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        className={className}
      />
      {activeMention && query.length >= 2 && (
        <div
          className={`absolute inset-x-0 z-20 max-h-56 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-lg ${
            suggestionsAbove ? "bottom-full mb-1" : "top-full mt-1"
          }`}
          role="listbox"
          aria-label="Mention suggestions"
        >
          {searching && (
            <p className="px-3 py-2 text-xs text-muted">Searching people…</p>
          )}
          {searchError && (
            <p role="alert" className="px-3 py-2 text-xs text-red-600">
              {searchError}
            </p>
          )}
          {!searching && !searchError && suggestions.length === 0 && (
            <p className="px-3 py-2 text-xs text-muted">No people found.</p>
          )}
          {suggestions.map((user, idx) => (
            <button
              key={user.uid}
              type="button"
              role="option"
              aria-selected={idx === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => selectMention(user)}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition ${
                idx === activeIndex ? "bg-accent" : "hover:bg-accent"
              }`}
            >
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {user.name || user.username}
              </span>
              <span className="shrink-0 text-xs text-muted">
                @{user.username}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
