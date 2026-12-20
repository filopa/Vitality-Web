"use client";

import { useEffect, useState } from "react";
import { Mars, Venus } from "lucide-react";

const LABEL =
  "text-xs font-semibold uppercase leading-4 tracking-[0.05em] text-muted";
const GENDERS = [
  { value: "male", label: "Male", Icon: Mars },
  { value: "female", label: "Female", Icon: Venus },
];
const MONTHS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
];

function parseBirthdayParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return { year: "", month: "", day: "" };
  return { year: match[1], month: match[2], day: match[3] };
}

function getDaysInMonth(year, month) {
  if (!month) return 31;
  const numericMonth = Number(month);
  const numericYear = year ? Number(year) : 2000; // leap year when year not yet picked
  return new Date(numericYear, numericMonth, 0).getDate();
}

export function GenderField({ value, onChange, error }) {
  return (
    <div className="flex flex-col gap-2">
      <span id="gender-label" className={LABEL}>
        Gender
      </span>

      <div
        role="radiogroup"
        aria-labelledby="gender-label"
        className="grid grid-cols-2 gap-3"
      >
        {GENDERS.map(({ value: option, label, Icon }) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={value === option}
            onClick={() => onChange(option)}
            className={`flex items-center justify-center gap-2 rounded-lg border p-3 transition ${
              value === option
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted hover:border-primary"
            }`}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}

export function BirthdayField({ value, onChange, error, minAge = 18 }) {
  const [parts, setParts] = useState(() => parseBirthdayParts(value));

  useEffect(() => {
    const parsed = parseBirthdayParts(value);
    if (parsed.year && parsed.month && parsed.day) {
      setParts(parsed);
    } else if (!value) {
      setParts((prev) =>
        prev.year && prev.month && prev.day
          ? { year: "", month: "", day: "" }
          : prev,
      );
    }
  }, [value]);

  const currentYear = new Date().getFullYear();
  const maxYear = currentYear - minAge;
  const minYear = currentYear - 110;
  const years = [];
  for (let y = maxYear; y >= minYear; y--) {
    years.push(String(y));
  }
  if (parts.year && !years.includes(parts.year)) {
    years.unshift(parts.year);
  }

  const maxDays = getDaysInMonth(parts.year, parts.month);
  const days = Array.from({ length: maxDays }, (_, idx) =>
    String(idx + 1).padStart(2, "0"),
  );

  function updatePart(field, nextVal) {
    const next = { ...parts, [field]: nextVal };
    const limit = getDaysInMonth(next.year, next.month);
    if (next.day && Number(next.day) > limit) {
      next.day = String(limit).padStart(2, "0");
    }
    setParts(next);

    const formatted =
      next.year && next.month && next.day
        ? `${next.year}-${next.month}-${next.day}`
        : "";
    onChange({ target: { name: "birthday", value: formatted } });
  }

  const selectClass = `h-[52px] w-full rounded-xl border bg-surface px-3 text-sm text-surface-foreground outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/20 ${
    error ? "border-red-500" : "border-border"
  }`;

  return (
    <fieldset className="flex flex-col gap-2 border-0 p-0">
      <legend className={LABEL}>Birthday</legend>

      <input type="hidden" name="birthday" value={value || ""} />

      <div className="grid grid-cols-3 gap-2">
        <select
          id="birthday-day"
          aria-label="Birth day"
          aria-invalid={error ? true : undefined}
          value={parts.day}
          onChange={(e) => updatePart("day", e.target.value)}
          className={selectClass}
        >
          <option value="">Day</option>
          {days.map((d) => (
            <option key={d} value={d}>
              {Number(d)}
            </option>
          ))}
        </select>

        <select
          id="birthday-month"
          aria-label="Birth month"
          aria-invalid={error ? true : undefined}
          value={parts.month}
          onChange={(e) => updatePart("month", e.target.value)}
          className={selectClass}
        >
          <option value="">Month</option>
          {MONTHS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>

        <select
          id="birthday-year"
          aria-label="Birth year"
          aria-invalid={error ? true : undefined}
          value={parts.year}
          onChange={(e) => updatePart("year", e.target.value)}
          className={selectClass}
        >
          <option value="">Year</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
    </fieldset>
  );
}
