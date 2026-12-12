import { useEffect, useState } from 'react';
import { ERROR_TYPE_LABELS } from '../data/index.js';

/**
 * Skip link: the first focusable element on the login gate and in the
 * app shell. Off-screen until focused, then a neon-orange pill in the
 * top-left (prussian text on neon orange, the primary-button pairing).
 * Activation is intercepted: a plain href="#main-content" would change
 * the location hash and the hash router would treat it as a route, so
 * focus is moved to <main id="main-content" tabIndex={-1}> directly
 * and the hash is left untouched.
 */
export function SkipLink() {
  return (
    <a
      href="#main-content"
      onClick={(e) => {
        e.preventDefault();
        const main = document.getElementById('main-content');
        if (main) {
          main.focus();
          main.scrollIntoView();
        }
      }}
      className="absolute -left-[9999px] top-4 z-[100] flex min-h-10 items-center rounded-lg bg-neon-orange px-4 py-2 text-sm font-semibold text-prussian focus:left-4"
    >
      Skip to main content
    </a>
  );
}

export const TYPE_STYLES = {
  conceptual: 'bg-ultra-pink/15 text-ultra-pink-soft ring-ultra-pink/40',
  careless: 'bg-neon-orange/15 text-neon-orange-soft ring-neon-orange/40',
  'time-pressure': 'bg-teal-blue/15 text-teal-blue-soft ring-teal-blue/40',
  misreading: 'bg-lilac/15 text-lilac-soft ring-lilac/40'
};

export const TYPE_BAR = {
  conceptual: 'bg-ultra-pink',
  careless: 'bg-neon-orange',
  'time-pressure': 'bg-teal-blue',
  misreading: 'bg-lilac'
};

/**
 * @param {Object} props
 * @param {string} [props.title]
 * @param {string} [props.subtitle]
 * @param {import('react').ReactNode} props.children
 * @param {string} [props.className]
 */
export function Panel({ title, subtitle, children, className = '' }) {
  return (
    <section className={`panel min-w-0 p-4 sm:p-5 ${className}`}>
      {title ? (
        <header className="mb-4">
          <h2 className="font-display text-base font-bold break-words text-paper">{title}</h2>
          {subtitle ? (
            <p className="mt-1 text-sm leading-relaxed break-words text-mist/85">{subtitle}</p>
          ) : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

/**
 * @param {Object} props
 * @param {string} props.label
 * @param {string | number} props.value
 * @param {string} [props.sub]
 * @param {import('react').ComponentType<{ className?: string }>} [props.icon]
 * @param {string} [props.accent]
 */
export function StatCard({ label, value, sub, icon: Icon, accent = 'text-mist/85' }) {
  return (
    <div className="panel card-hover min-w-0 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="label min-w-0 break-words">{label}</p>
        {Icon ? <Icon className={`h-4 w-4 shrink-0 ${accent}`} aria-hidden="true" /> : null}
      </div>
      <p className="font-display mt-2 text-2xl font-bold break-words text-paper">{value}</p>
      {sub ? <p className="mt-1 text-xs leading-relaxed break-words text-mist/85">{sub}</p> : null}
    </div>
  );
}

/** @param {{ type: string }} props */
export function TypeBadge({ type }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ${TYPE_STYLES[type] ?? 'bg-mist/10 text-paper ring-mist/20'}`}
    >
      {ERROR_TYPE_LABELS[type] ?? type}
    </span>
  );
}

/**
 * Bar width as a percentage, clamped to 0–100. A non-positive or
 * non-finite max (or a non-finite value) renders an empty bar rather
 * than an invalid width.
 * @param {number} value
 * @param {number} max
 * @returns {number}
 */
export function barPercent(value, max) {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
}

/** Horizontal bar: value out of max, with a mono label on the right. */
/**
 * The fill starts at 0 and is set to its real width on the next
 * frame, so the CSS width transition (.bar-fill in index.css)
 * animates it in on mount and again whenever the value changes.
 * prefers-reduced-motion removes that transition in index.css.
 * @param {Object} props
 * @param {string} props.label
 * @param {number} props.value
 * @param {number} props.max
 * @param {string | number} [props.display]
 * @param {string} [props.barClass]
 */
export function BarRow({ label, value, max, display, barClass = 'bg-teal-blue' }) {
  const pct = barPercent(value, max);
  const [shownPct, setShownPct] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShownPct(pct));
    return () => cancelAnimationFrame(frame);
  }, [pct]);
  return (
    <div className="mb-3 min-w-0">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="min-w-0 text-sm break-words text-mist/85">{label}</span>
        <span className="shrink-0 font-mono text-xs text-mist/85">{display ?? value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-prussian-deep" aria-hidden="true">
        <div
          className={`bar-fill h-full rounded-full ${barClass}`}
          style={{ width: `${shownPct}%` }}
        />
      </div>
    </div>
  );
}

/**
 * @param {Object} props
 * @param {string} props.label
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {{ value: string, label: string }[]} props.options
 */
export function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-mist/85">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="glass-input min-h-10 w-full min-w-0 rounded-lg px-3 py-2 text-sm text-paper outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-prussian-deep text-paper">
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * @param {Object} props
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {{ id: string, name: string }[]} props.students
 */
export function StudentSelect({ value, onChange, students }) {
  return (
    <FilterSelect
      label="Student"
      value={value}
      onChange={onChange}
      options={students.map((s) => ({ value: s.id, label: `${s.name} (${s.id})` }))}
    />
  );
}
