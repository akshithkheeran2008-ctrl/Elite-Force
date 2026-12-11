import { useMemo, useState } from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { verifyChain } from '../services/index.js';
import { Panel, StatCard } from '../components/ui.jsx';

function shortHash(hash) {
  return `${hash.slice(0, 12)}…${hash.slice(-6)}`;
}

export default function AuditTrailPage() {
  const { auditLog } = useApp();
  const [result, setResult] = useState(() => verifyChain(auditLog));
  const [tamperNote, setTamperNote] = useState('');

  const verified = useMemo(() => verifyChain(auditLog), [auditLog]);

  function runVerification() {
    const r = verifyChain(auditLog);
    setResult(r);
    setTamperNote('');
  }

  function demonstrateTamper() {
    const tampered = auditLog.map((e) => ({ ...e }));
    if (tampered[2]) tampered[2] = { ...tampered[2], action: 'Tampered action' };
    const r = verifyChain(tampered);
    setResult(r);
    setTamperNote(
      'Demo: entry #3 was edited in a copy of the log (the real log is untouched). The chain caught it.'
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Audit Trail</h1>
        <p className="mt-1 text-sm text-slate-400">
          Every engine run and every logged mistake, hash-chained in the AURA format. Each entry
          hashes its own contents plus the previous entry&apos;s hash — edit any entry and every
          hash after it breaks.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Chain status"
          value={result.intact ? 'INTACT' : 'BROKEN'}
          sub={result.intact ? 'Every hash recomputes and every link matches.' : result.reason}
          icon={result.intact ? ShieldCheck : ShieldAlert}
          accent={result.intact ? 'text-emerald-300' : 'text-rose-300'}
        />
        <StatCard
          label="Entries"
          value={auditLog.length}
          sub={`${result.checked} entries checked`}
          icon={ShieldCheck}
        />
        <StatCard
          label="Latest hash"
          value={auditLog.length > 0 ? shortHash(auditLog[auditLog.length - 1].hash) : '—'}
          sub="SHA-256, truncated for display"
          icon={ShieldCheck}
        />
      </div>

      <Panel title="Verify the chain" subtitle="Recompute every hash from the log itself.">
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={runVerification}
            className="btn-neon rounded-lg px-5 py-2.5 text-sm font-bold text-white"
          >
            Verify chain
          </button>
          <button
            type="button"
            onClick={demonstrateTamper}
            className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-5 py-2.5 text-sm font-bold text-rose-200"
          >
            Demonstrate tamper detection
          </button>
        </div>
        <p className="mt-3 text-sm text-slate-300" role="status">
          {result.intact
            ? `✓ Chain intact — ${result.checked} entries verified.`
            : `✖ Chain broken — ${result.reason}`}
        </p>
        {tamperNote ? <p className="mt-1 text-sm text-amber-300">{tamperNote}</p> : null}
        <p className="mt-1 text-xs text-slate-500">
          Live status (recomputed on every render):{' '}
          {verified.intact ? 'intact' : `broken — ${verified.reason}`}
        </p>
      </Panel>

      <Panel
        title="Entries"
        subtitle="Newest last. Hashes are SHA-256; prevHash links each entry to the one before it."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">#</th>
                <th className="py-2">Timestamp</th>
                <th className="py-2">Actor</th>
                <th className="py-2">Action</th>
                <th className="py-2">Details</th>
                <th className="py-2">Hash</th>
              </tr>
            </thead>
            <tbody>
              {auditLog.map((e) => (
                <tr key={e.seq} className="border-t border-white/5 align-top">
                  <td className="py-2 font-mono text-slate-300">{e.seq}</td>
                  <td className="py-2 font-mono text-xs text-slate-400">{e.timestamp}</td>
                  <td className="py-2 text-slate-300">{e.actor}</td>
                  <td className="py-2">
                    <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-400/40">
                      {e.action}
                    </span>
                  </td>
                  <td className="py-2 text-slate-300">{e.details}</td>
                  <td className="py-2 font-mono text-xs text-slate-400" title={e.hash}>
                    {shortHash(e.hash)}
                    <span className="block text-slate-500">
                      prev: {e.prevHash === 'GENESIS' ? 'GENESIS' : shortHash(e.prevHash)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
