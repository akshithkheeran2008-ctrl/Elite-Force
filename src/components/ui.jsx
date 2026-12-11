import { ERROR_TYPE_LABELS } from '../data/index.js';

export const TYPE_STYLES = {
  conceptual: 'bg-[#B42318]/15 text-[#B42318] ring-[#B42318]/40',
  careless: 'bg-[#B54708]/15 text-[#B54708] ring-[#B54708]/40',
  'time-pressure': 'bg-[#175CD3]/15 text-[#175CD3] ring-[#175CD3]/40',
  misreading: 'bg-[#6941C6]/15 text-[#6941C6] ring-[#6941C6]/40'
};

export const TYPE_BAR = {
  conceptual: 'bg-[#B42318]',
  careless: 'bg-[#B54708]',
  'time-pressure': 'bg-[#175CD3]',
  misreading: 'bg-[#6941C6]'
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
    <section className={`panel p-5 ${className}`}>
      {title ? (
        <header className="mb-4">
          <h2 className="font-display text-base font-bold text-[#211922]">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">{subtitle}</p> : null}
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
export function StatCard({ label, value, sub, icon: Icon, accent = 'text-[rgba(33,25,34,0.6)]' }) {
  return (
    <div className="panel card-hover p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="label">{label}</p>
        {Icon ? <Icon className={`h-4 w-4 ${accent}`} aria-hidden="true" /> : null}
      </div>
      <p className="font-display mt-2 text-2xl font-bold text-[#211922]">{value}</p>
      {sub ? <p className="mt-1 text-xs text-[rgba(33,25,34,0.6)]">{sub}</p> : null}
    </div>
  );
}

/** @param {{ type: string }} props */
export function TypeBadge({ type }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${TYPE_STYLES[type] ?? 'bg-[#EFEFEF] text-[#211922] ring-[#EFEFEF]'}`}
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
export function BarRow({ label, value, max, display, barClass = 'bg-[linear-gradient(135deg,#7C3AED,#2563EB)]' }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm text-[rgba(33,25,34,0.6)]">{label}</span>
        <span className="font-mono text-xs text-[rgba(33,25,34,0.6)]">{display ?? value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#EFEFEF]">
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
    <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="glass-input rounded-lg px-3 py-2 text-sm text-[#211922] outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-white">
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
