import { ERROR_TYPE_LABELS } from '../data/index.js';

// Four error types, four distinct hues — never emerald, so an error
// badge/bar can never be mistaken for the brand or a healthy state:
// conceptual rose, careless amber, time-pressure teal, misreading
// violet. Badge text uses the -soft variant; bars use the solid token.
export const TYPE_STYLES = {
  conceptual: 'bg-error-conceptual/15 text-error-conceptual-soft ring-error-conceptual/40',
  careless: 'bg-error-careless/15 text-error-careless-soft ring-error-careless/40',
  'time-pressure': 'bg-error-time/15 text-error-time-soft ring-error-time/40',
  misreading: 'bg-error-misreading/15 text-error-misreading-soft ring-error-misreading/40'
};

export const TYPE_BAR = {
  conceptual: 'bg-error-conceptual',
  careless: 'bg-error-careless',
  'time-pressure': 'bg-error-time',
  misreading: 'bg-error-misreading'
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
    <section className={`panel p-5 sm:p-6 ${className}`}>
      {title ? (
        <header className="mb-4">
          <h2 className="font-display text-lg font-bold tracking-tight text-paper">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-mist">{subtitle}</p> : null}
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
export function StatCard({ label, value, sub, icon: Icon, accent = 'text-mist' }) {
  return (
    <div className="panel card-hover p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="label">{label}</p>
        {Icon ? (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bright/10 ring-1 ring-bright/20">
            <Icon className={`h-4 w-4 ${accent}`} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <p className="font-display mt-2 text-3xl font-bold tracking-tight text-paper">{value}</p>
      {sub ? <p className="mt-1 text-xs text-mist">{sub}</p> : null}
    </div>
  );
}

/** @param {{ type: string }} props */
export function TypeBadge({ type }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${TYPE_STYLES[type] ?? 'bg-bright/10 text-paper ring-bright/20'}`}
    >
      {ERROR_TYPE_LABELS[type] ?? type}
    </span>
  );
}

/** Horizontal bar: value out of max, with a mono label on the right. */
/**
 * @param {Object} props
 * @param {string} props.label
 * @param {number} props.value
 * @param {number} props.max
 * @param {string | number} [props.display]
 * @param {string} [props.barClass]
 */
export function BarRow({ label, value, max, display, barClass = 'bg-bright' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-paper">{label}</span>
        <span className="font-mono text-xs text-paper">{display ?? value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-bright/10">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${pct}%` }} />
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
    <label className="flex flex-col gap-1 text-xs font-medium text-mist">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="glass-input rounded-xl px-3.5 py-2.5 text-sm text-paper outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-bg-2 text-paper">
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
