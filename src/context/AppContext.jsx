import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { MISTAKES } from '../data/index.js';
import { analyseAll, appendAuditEntry, classifyMistake } from '../services/index.js';

/**
 * @typedef {Object} AddMistakeInput
 * @property {string} studentId
 * @property {string} subject
 * @property {string} testId
 * @property {string} date
 * @property {string} topic
 * @property {string} question
 * @property {number} marksLost
 * @property {number} timeTakenSec
 * @property {boolean} rushed
 * @property {boolean} misread
 * @property {boolean} knewConcept
 * @property {boolean} slip
 * @property {string} detail
 */

/**
 * @typedef {Object} AppContextValue
 * @property {import('../services/profile.js').ClassifiedMistake[]} mistakes
 * @property {import('../services/profile.js').ErrorProfile[]} profiles
 * @property {import('../services/profile.js').ErrorProfile} classProfile
 * @property {{ totalStudents: number, totalMistakes: number, totalMarksLost: number, avgMarksLostPerStudent: number, avgMistakesPerStudent: number, topErrorType: string, topErrorTypeMarksLost: number, topTopic: string, topTopicMarksLost: number, repeatTopicCount: number }} kpis
 * @property {{ testId: string, count: number, marksLost: number }[]} trend
 * @property {import('../services/audit.js').AuditEntry[]} auditLog
 * @property {string} selectedStudent
 * @property {(id: string) => void} setSelectedStudent
 * @property {(form: AddMistakeInput) => { mistake: import('../services/profile.js').ClassifiedMistake, verdict: { type: string, reasons: string[], confidence: string } }} addMistake
 */

const AppContext = /** @type {import('react').Context<AppContextValue | null>} */ (
  createContext(null)
);

/**
 * Client state for the demo: the classified mistake log and the audit chain.
 * Adding a mistake classifies it with the engine and appends an audit entry,
 * so the profile and the audit trail update together.
 */
export function AppProvider({ children }) {
  const [rawMistakes, setRawMistakes] = useState(() => MISTAKES);
  const [auditLog, setAuditLog] = useState(() => analyseAll(MISTAKES).auditLog);
  const [selectedStudent, setSelectedStudent] = useState('S01');

  const analysis = useMemo(() => analyseAll(rawMistakes), [rawMistakes]);

  const addMistake = useCallback(
    /** @param {AddMistakeInput} form */
    (form) => {
      const candidate = {
        id: `M-${String(rawMistakes.length + 1).padStart(3, '0')}`,
        studentId: form.studentId,
        subject: form.subject,
        testId: form.testId,
        date: form.date,
        topic: form.topic,
        question: form.question,
        marksLost: form.marksLost,
        timeTakenSec: form.timeTakenSec,
        timeAllocatedSec: 180,
        rushed: form.rushed,
        misread: form.misread,
        knewConcept: form.knewConcept,
        slip: form.slip,
        detail: form.detail,
        type: ''
      };
      const verdict = classifyMistake(candidate);
      const classified = { ...candidate, type: verdict.type };
      setRawMistakes((prev) => [...prev, classified]);
      setAuditLog((prev) =>
        appendAuditEntry(prev, {
          actor: 'teacher',
          action: 'MISTAKE_LOGGED',
          details: `${classified.id}: ${form.studentId}, ${form.subject} / ${form.topic}, ${classified.marksLost} marks lost — classified ${verdict.type}.`,
          timestamp: new Date().toISOString()
        })
      );
      return { mistake: classified, verdict };
    },
    [rawMistakes.length]
  );

  const value = useMemo(
    () => ({
      mistakes: analysis.mistakes,
      profiles: analysis.profiles,
      classProfile: analysis.classProfile,
      kpis: analysis.kpis,
      trend: analysis.trend,
      auditLog,
      selectedStudent,
      setSelectedStudent,
      addMistake
    }),
    [analysis, auditLog, selectedStudent, addMistake]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
