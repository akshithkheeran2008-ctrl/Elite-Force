import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MISTAKES, STUDENTS, TESTS } from '../data/index.js';
import { analyseAll, appendAuditEntry, classifyMistake } from '../services/index.js';
import { getSession } from '../services/auth.js';
import {
  isConfigured,
  loadRecords,
  makeConnectedCode,
  saveMistake,
  validateMistakeInput
} from '../services/store.js';

/**
 * @typedef {Object} AppContextValue
 * @property {import('../services/profile.js').ClassifiedMistake[]} mistakes
 * @property {import('../services/profile.js').ErrorProfile[]} profiles
 * @property {import('../services/profile.js').ErrorProfile} classProfile
 * @property {{ totalStudents: number, totalMistakes: number, totalMarksLost: number, avgMarksLostPerStudent: number, avgMistakesPerStudent: number, topErrorType: string, topErrorTypeMarksLost: number, topTopic: string, topTopicMarksLost: number, repeatTopicCount: number }} kpis
 * @property {{ testId: string, count: number, marksLost: number }[]} trend
 * @property {import('../services/audit.js').AuditEntry[]} auditLog
 * @property {import('../services/store.js').StudentRecord[]} students
 * @property {import('../services/store.js').TestRecord[]} tests
 * @property {boolean} connected true when Supabase is configured
 * @property {boolean} loading true while connected-mode records load
 * @property {string | null} loadError
 * @property {string} selectedStudent
 * @property {(id: string) => void} setSelectedStudent
 * @property {(form: import('../services/store.js').AddMistakeInput) => { mistake: import('../services/profile.js').ClassifiedMistake, verdict: { type: string, reasons: string[], confidence: string } } | Promise<{ mistake: import('../services/profile.js').ClassifiedMistake, verdict: { type: string, reasons: string[], confidence: string } }>} addMistake
 */

const AppContext = /** @type {import('react').Context<AppContextValue | null>} */ (
  createContext(null)
);

/**
 * Build the unclassified candidate mistake from a validated form.
 * @param {import('../services/store.js').AddMistakeInput} clean
 * @param {string} id
 */
function buildCandidate(clean, id) {
  return {
    id,
    studentId: clean.studentId,
    subject: clean.subject,
    testId: clean.testId,
    date: clean.date,
    topic: clean.topic,
    question: clean.question,
    marksLost: clean.marksLost,
    timeTakenSec: clean.timeTakenSec,
    timeAllocatedSec: 180,
    rushed: clean.rushed,
    misread: clean.misread,
    knewConcept: clean.knewConcept,
    slip: clean.slip,
    detail: clean.detail,
    type: ''
  };
}

/**
 * Audit event for a logged mistake.
 * @param {import('../services/profile.js').ClassifiedMistake} classified
 */
function loggedMistakeEvent(classified) {
  return {
    actor: 'teacher',
    action: 'MISTAKE_LOGGED',
    details: `${classified.id}: ${classified.studentId}, ${classified.subject} / ${classified.topic}, ${classified.marksLost} marks lost — classified ${classified.type}.`,
    timestamp: new Date().toISOString()
  };
}

/**
 * Client state for the demo: the classified mistake log and the audit chain.
 * Adding a mistake classifies it with the engine and appends an audit entry,
 * so the profile and the audit trail update together.
 *
 * Demo mode (no Supabase config) behaves exactly as before: seeded state,
 * in-memory appends. Connected mode loads records from Supabase on mount
 * and persists each new mistake before appending it locally — a failed
 * save shows an error and appends nothing, so there is no fake success.
 * The audit hash chain stays client-side in both modes (server-side audit
 * anchoring is a later phase; see docs/upgrade-audit-and-plan.md).
 */
export function AppProvider({ children }) {
  const [connected] = useState(() => isConfigured());
  const [students, setStudents] = useState(() => STUDENTS);
  const [tests, setTests] = useState(() => TESTS);
  const [rawMistakes, setRawMistakes] = useState(() => MISTAKES);
  const [auditLog, setAuditLog] = useState(() => analyseAll(MISTAKES).auditLog);
  const [selectedStudent, setSelectedStudent] = useState('S01');
  const [loading, setLoading] = useState(() => isConfigured());
  const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

  useEffect(() => {
    if (!connected) return undefined;
    let cancelled = false;
    loadRecords()
      .then((records) => {
        if (cancelled) return;
        setStudents(records.students);
        setTests(records.tests);
        setRawMistakes(records.mistakes);
        setAuditLog(analyseAll(records.mistakes, records.students).auditLog);
        const first = records.students[0];
        if (first) setSelectedStudent(first.id);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not load records from Supabase.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connected]);

  const analysis = useMemo(() => analyseAll(rawMistakes, students), [rawMistakes, students]);

  const addMistake = useCallback(
    /** @param {import('../services/store.js').AddMistakeInput} form */
    (form) => {
      const clean = validateMistakeInput(form, students, tests);
      if (!connected) {
        const candidate = buildCandidate(
          clean,
          `M-${String(rawMistakes.length + 1).padStart(3, '0')}`
        );
        const verdict = classifyMistake(candidate);
        const classified = { ...candidate, type: verdict.type };
        setRawMistakes((prev) => [...prev, classified]);
        setAuditLog((prev) => appendAuditEntry(prev, loggedMistakeEvent(classified)));
        return { mistake: classified, verdict };
      }
      // Connected mode: classify first (the engine is the single source of
      // truth), persist the verdict, and only then append locally.
      return (async () => {
        const candidate = buildCandidate(clean, makeConnectedCode());
        const verdict = classifyMistake(candidate);
        const classified = { ...candidate, type: verdict.type };
        const sessionUser = await getSession();
        const saved = await saveMistake(classified, sessionUser);
        setRawMistakes((prev) => [...prev, saved]);
        setAuditLog((prev) => appendAuditEntry(prev, loggedMistakeEvent(saved)));
        return { mistake: saved, verdict };
      })();
    },
    [rawMistakes.length, connected, students, tests]
  );

  const value = useMemo(
    () => ({
      mistakes: analysis.mistakes,
      profiles: analysis.profiles,
      classProfile: analysis.classProfile,
      kpis: analysis.kpis,
      trend: analysis.trend,
      auditLog,
      students,
      tests,
      connected,
      loading,
      loadError,
      selectedStudent,
      setSelectedStudent,
      addMistake
    }),
    [
      analysis,
      auditLog,
      students,
      tests,
      connected,
      loading,
      loadError,
      selectedStudent,
      addMistake
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
