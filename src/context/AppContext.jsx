import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MISTAKES, STUDENTS, TESTS } from '../data/index.js';
import { analyseAll, appendAuditEntry, classifyMistake } from '../services/index.js';
import { getSession } from '../services/auth.js';
import {
  deleteMistake as deleteMistakeInStore,
  deleteStudent as deleteStudentInStore,
  emptyTaxonomy,
  isConfigured,
  loadAssignments,
  loadRecords,
  makeConnectedCode,
  saveAssignment,
  saveCustomTopic,
  saveMistake,
  saveStudent,
  saveTest,
  updateMistake as updateMistakeInStore,
  validateCustomSubject,
  validateCustomTopic,
  validateMistakeInput
} from '../services/store.js';
import {
  addStudent,
  createAssignment,
  createTest,
  removeStudent,
  validateStudentInput,
  validateTestInput
} from '../services/teacher.js';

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
 * @property {import('../services/store.js').AssignmentRecord[]} assignments teacher-created
 *   assignments (demo mode: session-only, starting empty; connected mode:
 *   loaded from the `assignments` table on mount)
 * @property {(name: string, grade: string) => import('../services/store.js').StudentRecord | Promise<import('../services/store.js').StudentRecord>} addTeacherStudent
 * @property {(id: string) => string | Promise<string>} removeTeacherStudent also removes
 *   that student's logged mistakes (the database cascades in connected mode)
 * @property {(name: string, date: string, totalMarks: unknown) => import('../services/store.js').TestRecord | Promise<import('../services/store.js').TestRecord>} addTeacherTest
 * @property {(input: { testId: unknown, dueDate: unknown, studentIds: unknown }, teacherId?: string) => import('../services/store.js').AssignmentRecord | Promise<import('../services/store.js').AssignmentRecord>} addTeacherAssignment
 * @property {boolean} connected true when Supabase is configured
 * @property {boolean} loading true while connected-mode records load
 * @property {string | null} loadError
 * @property {string} selectedStudent
 * @property {(id: string) => void} setSelectedStudent
 * @property {string[]} customSubjects the user's own subjects
 * @property {Record<string, string[]>} customTopics the user's own topics per subject
 * @property {(name: string) => string | Promise<string>} addCustomSubject
 * @property {(subject: string, name: string) => string | Promise<string>} addCustomTopic
 * @property {(id: string) => boolean} isOwnMistake true for mistakes this user logged
 * @property {(id: string, form: import('../services/store.js').AddMistakeInput) => { mistake: import('../services/profile.js').ClassifiedMistake, verdict: { type: string, reasons: string[], confidence: string } } | Promise<{ mistake: import('../services/profile.js').ClassifiedMistake, verdict: { type: string, reasons: string[], confidence: string } }>} editMistake
 * @property {(id: string) => string | Promise<string>} deleteMistake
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
 * Audit event for an edited mistake. Edits append a new entry — history
 * is never rewritten.
 * @param {import('../services/profile.js').ClassifiedMistake} updated
 */
function editedMistakeEvent(updated) {
  return {
    actor: 'teacher',
    action: 'MISTAKE_EDITED',
    details: `${updated.id}: ${updated.studentId}, ${updated.subject} / ${updated.topic}, ${updated.marksLost} marks lost — reclassified ${updated.type}.`,
    timestamp: new Date().toISOString()
  };
}

/**
 * Audit event for a deleted mistake. Deletes append a new entry — the
 * removed row stays visible in the chain's history.
 * @param {import('../services/profile.js').ClassifiedMistake} removed
 */
function deletedMistakeEvent(removed) {
  return {
    actor: 'teacher',
    action: 'MISTAKE_DELETED',
    details: `${removed.id}: ${removed.studentId}, ${removed.subject} / ${removed.topic}, ${removed.marksLost} marks lost — removed from the log.`,
    timestamp: new Date().toISOString()
  };
}

/**
 * Audit event for a removed student. Removing a student also removes
 * their logged mistakes — the entry records how many went with them.
 * @param {import('../services/store.js').StudentRecord} student
 * @param {number} mistakeCount
 */
function removedStudentEvent(student, mistakeCount) {
  return {
    actor: 'teacher',
    action: 'STUDENT_REMOVED',
    details: `${student.id}: ${student.name} removed — ${mistakeCount} logged mistake(s) removed with the student.`,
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
  // Teacher-created assignments. Demo mode: session-only, starting
  // empty. Connected mode: loaded from the `assignments` table on mount.
  const [assignments, setAssignments] = useState(
    () => /** @type {import('../services/store.js').AssignmentRecord[]} */ ([])
  );
  const [rawMistakes, setRawMistakes] = useState(() => MISTAKES);
  const [auditLog, setAuditLog] = useState(() => analyseAll(MISTAKES).auditLog);
  const [selectedStudent, setSelectedStudent] = useState('S01');
  const [loading, setLoading] = useState(() => isConfigured());
  const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
  // The user's own subjects/topics. Demo mode: session-only, starting
  // empty. Connected mode: loaded from custom_topics on mount.
  const [customTaxonomy, setCustomTaxonomy] = useState(() => emptyTaxonomy());
  // Ids of mistakes this user logged: session-added ids in demo mode,
  // plus (connected mode) the ids loadRecords reported as theirs.
  // Seeded demo rows are never in this set and can never be edited or
  // deleted from the UI.
  const [userAddedIds, setUserAddedIds] = useState(() => /** @type {Set<string>} */ (new Set()));
  // Monotonic demo-mode id counter (M-166 scheme). A counter — not the
  // log length — so a deleted id is never reused and the audit log never
  // references one id for two different mistakes.
  const [demoIdCounter, setDemoIdCounter] = useState(() => MISTAKES.length + 1);

  useEffect(() => {
    if (!connected) return undefined;
    let cancelled = false;
    loadRecords()
      .then((records) => {
        if (cancelled) return;
        setStudents(records.students);
        setTests(records.tests);
        setRawMistakes(records.mistakes);
        setCustomTaxonomy(records.customTaxonomy ?? emptyTaxonomy());
        setUserAddedIds(new Set(records.ownMistakeIds ?? []));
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

  // Assignments are not part of loadRecords: they live in their own
  // table (migration 004) and load alongside the records. A missing
  // table (migration 004 not applied yet) yields an empty list.
  useEffect(() => {
    if (!connected) return undefined;
    let cancelled = false;
    loadAssignments()
      .then((rows) => {
        if (!cancelled) setAssignments(rows);
      })
      .catch(() => {
        if (!cancelled) setAssignments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [connected]);

  const analysis = useMemo(() => analyseAll(rawMistakes, students), [rawMistakes, students]);

  const isOwnMistake = useCallback(
    /** @param {string} id */
    (id) => userAddedIds.has(id),
    [userAddedIds]
  );

  const addMistake = useCallback(
    /** @param {import('../services/store.js').AddMistakeInput} form */
    (form) => {
      const clean = validateMistakeInput(form, students, tests, customTaxonomy);
      if (!connected) {
        const candidate = buildCandidate(clean, `M-${String(demoIdCounter).padStart(3, '0')}`);
        const verdict = classifyMistake(candidate);
        const classified = { ...candidate, type: verdict.type };
        setRawMistakes((prev) => [...prev, classified]);
        setDemoIdCounter((n) => n + 1);
        setUserAddedIds((prev) => new Set(prev).add(classified.id));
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
        setUserAddedIds((prev) => new Set(prev).add(saved.id));
        setAuditLog((prev) => appendAuditEntry(prev, loggedMistakeEvent(saved)));
        return { mistake: saved, verdict };
      })();
    },
    [demoIdCounter, connected, students, tests, customTaxonomy]
  );

  /**
   * Add a custom subject. Demo mode keeps it in session state;
   * connected mode persists a subject-only row first, then updates
   * state — a failed save changes nothing, so there is no fake success.
   * @param {string} name
   */
  const addCustomSubject = useCallback(
    (name) => {
      const clean = validateCustomSubject(name, customTaxonomy);
      if (!connected) {
        setCustomTaxonomy((prev) => ({
          subjects: [...prev.subjects, clean],
          topics: { ...prev.topics, [clean]: prev.topics[clean] ?? [] }
        }));
        return clean;
      }
      return (async () => {
        const sessionUser = await getSession();
        await saveCustomTopic(clean, '', sessionUser);
        setCustomTaxonomy((prev) => ({
          subjects: [...prev.subjects, clean],
          topics: { ...prev.topics, [clean]: prev.topics[clean] ?? [] }
        }));
        return clean;
      })();
    },
    [customTaxonomy, connected]
  );

  /**
   * Add a custom topic under a seeded or custom subject. Same
   * demo/connected split as addCustomSubject.
   * @param {string} subject
   * @param {string} name
   */
  const addCustomTopic = useCallback(
    (subject, name) => {
      const clean = validateCustomTopic(name, subject, customTaxonomy);
      if (!connected) {
        setCustomTaxonomy((prev) => ({
          subjects: prev.subjects.includes(subject) ? prev.subjects : [...prev.subjects, subject],
          topics: {
            ...prev.topics,
            [subject]: [...(prev.topics[subject] ?? []), clean]
          }
        }));
        return clean;
      }
      return (async () => {
        const sessionUser = await getSession();
        await saveCustomTopic(subject, clean, sessionUser);
        setCustomTaxonomy((prev) => ({
          subjects: prev.subjects.includes(subject) ? prev.subjects : [...prev.subjects, subject],
          topics: {
            ...prev.topics,
            [subject]: [...(prev.topics[subject] ?? []), clean]
          }
        }));
        return clean;
      })();
    },
    [customTaxonomy, connected]
  );

  /**
   * Edit one of the user's own mistakes. The form is validated (custom
   * taxonomy included), the engine reclassifies the edited row, and the
   * new verdict is what gets stored — the same classify-first rule as
   * addMistake. Seeded demo rows and other users' rows throw before
   * anything changes, and an audit entry is appended.
   * @param {string} id
   * @param {import('../services/store.js').AddMistakeInput} form
   */
  const editMistake = useCallback(
    (id, form) => {
      const existing = rawMistakes.find((m) => m.id === id);
      if (!existing) throw new Error(`No mistake found with id ${id}.`);
      if (!userAddedIds.has(id)) {
        throw new Error('Only mistakes you logged can be edited.');
      }
      const clean = validateMistakeInput(form, students, tests, customTaxonomy);
      const candidate = buildCandidate(clean, id);
      const verdict = classifyMistake(candidate);
      const updated = { ...candidate, type: verdict.type };
      if (!connected) {
        setRawMistakes((prev) => prev.map((m) => (m.id === id ? updated : m)));
        setAuditLog((prev) => appendAuditEntry(prev, editedMistakeEvent(updated)));
        return { mistake: updated, verdict };
      }
      return (async () => {
        const sessionUser = await getSession();
        const saved = await updateMistakeInStore(id, updated, sessionUser);
        const merged = { ...updated, ...saved };
        setRawMistakes((prev) => prev.map((m) => (m.id === id ? merged : m)));
        setAuditLog((prev) => appendAuditEntry(prev, editedMistakeEvent(merged)));
        return { mistake: merged, verdict };
      })();
    },
    [rawMistakes, userAddedIds, students, tests, customTaxonomy, connected]
  );

  /**
   * Delete one of the user's own mistakes. Seeded demo rows and other
   * users' rows throw; a successful delete appends an audit entry.
   * @param {string} id
   */
  const deleteMistake = useCallback(
    (id) => {
      const existing = rawMistakes.find((m) => m.id === id);
      if (!existing) throw new Error(`No mistake found with id ${id}.`);
      if (!userAddedIds.has(id)) {
        throw new Error('Only mistakes you logged can be deleted.');
      }
      if (!connected) {
        setRawMistakes((prev) => prev.filter((m) => m.id !== id));
        setUserAddedIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setAuditLog((prev) => appendAuditEntry(prev, deletedMistakeEvent(existing)));
        return id;
      }
      return (async () => {
        const sessionUser = await getSession();
        await deleteMistakeInStore(id, sessionUser);
        setRawMistakes((prev) => prev.filter((m) => m.id !== id));
        setUserAddedIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setAuditLog((prev) => appendAuditEntry(prev, deletedMistakeEvent(existing)));
        return id;
      })();
    },
    [rawMistakes, userAddedIds, connected]
  );

  /**
   * Add a student to the teacher's roster. Demo mode keeps the new
   * row in context state, so every page (Dashboard, Compare, teacher
   * pages) sees it in this session; connected mode persists it first
   * with saveStudent and only then appends it — a failed save appends
   * nothing, so there is no fake success.
   * @param {string} name
   * @param {string} grade
   */
  const addTeacherStudent = useCallback(
    (name, grade) => {
      if (!connected) {
        const student = addStudent(students, { name, grade }, '');
        setStudents((prev) => [...prev, student]);
        return student;
      }
      return (async () => {
        const clean = validateStudentInput(name, grade, students);
        const sessionUser = await getSession();
        const saved = await saveStudent(
          { id: '', name: clean.name, grade: clean.grade },
          sessionUser
        );
        setStudents((prev) => [...prev, saved]);
        return saved;
      })();
    },
    [connected, students]
  );

  /**
   * Remove a student from the roster. Their logged mistakes go with
   * them (the database cascades in connected mode; demo mode filters
   * them out of the log), and the removal is written to the audit
   * chain as a STUDENT_REMOVED entry. If the removed student was the
   * selected one, the selection moves to the first remaining student.
   * @param {string} id
   */
  const removeTeacherStudent = useCallback(
    (id) => {
      const target = students.find((s) => s.id === id);
      if (!target) throw new Error(`Unknown student: ${id}.`);
      const removedCount = rawMistakes.filter((m) => m.studentId === id).length;
      const applyLocally = () => {
        setStudents((prev) => prev.filter((s) => s.id !== id));
        setRawMistakes((prev) => prev.filter((m) => m.studentId !== id));
        setAuditLog((prev) => appendAuditEntry(prev, removedStudentEvent(target, removedCount)));
        if (selectedStudent === id) {
          const first = students.find((s) => s.id !== id);
          if (first) setSelectedStudent(first.id);
        }
      };
      if (!connected) {
        // Demo mode validates the removal the same way the teacher
        // service does (unknown id throws); seeded students can be
        // removed here, matching the teacher page's demo behaviour.
        removeStudent(students, id, '');
        applyLocally();
        return id;
      }
      return (async () => {
        const sessionUser = await getSession();
        await deleteStudentInStore(id, sessionUser);
        applyLocally();
        return id;
      })();
    },
    [students, rawMistakes, selectedStudent, connected]
  );

  /**
   * Add a test to the teacher's test list. Same demo/connected split
   * as addTeacherStudent: demo mode appends in context, connected
   * mode persists with saveTest first.
   * @param {string} name
   * @param {string} date
   * @param {unknown} totalMarks
   */
  const addTeacherTest = useCallback(
    (name, date, totalMarks) => {
      if (!connected) {
        const test = createTest({ name, date, totalMarks });
        setTests((prev) => [...prev, test]);
        return test;
      }
      return (async () => {
        const clean = validateTestInput(name, date, totalMarks);
        const sessionUser = await getSession();
        const saved = await saveTest({ id: '', ...clean }, sessionUser);
        setTests((prev) => [...prev, saved]);
        return saved;
      })();
    },
    [connected]
  );

  /**
   * Assign a test to students. Demo mode appends the assignment in
   * context (visible on the Tests page in this session); connected
   * mode persists it with saveAssignment first.
   * @param {{ testId: unknown, dueDate: unknown, studentIds: unknown }} input
   * @param {string} [teacherId] '' in demo mode
   */
  const addTeacherAssignment = useCallback(
    (input, teacherId = '') => {
      if (!connected) {
        const assignment = createAssignment(input, '', tests, students);
        setAssignments((prev) => [...prev, assignment]);
        return assignment;
      }
      return (async () => {
        const sessionUser = await getSession();
        const assignment = createAssignment(
          input,
          sessionUser ? sessionUser.id : teacherId,
          tests,
          students
        );
        const saved = await saveAssignment(assignment, sessionUser);
        setAssignments((prev) => [...prev, saved]);
        return saved;
      })();
    },
    [connected, tests, students]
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
      assignments,
      connected,
      loading,
      loadError,
      selectedStudent,
      setSelectedStudent,
      customSubjects: customTaxonomy.subjects,
      customTopics: customTaxonomy.topics,
      addCustomSubject,
      addCustomTopic,
      isOwnMistake,
      editMistake,
      deleteMistake,
      addMistake,
      addTeacherStudent,
      removeTeacherStudent,
      addTeacherTest,
      addTeacherAssignment
    }),
    [
      analysis,
      auditLog,
      students,
      tests,
      assignments,
      connected,
      loading,
      loadError,
      selectedStudent,
      customTaxonomy,
      addCustomSubject,
      addCustomTopic,
      isOwnMistake,
      editMistake,
      deleteMistake,
      addMistake,
      addTeacherStudent,
      removeTeacherStudent,
      addTeacherTest,
      addTeacherAssignment
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
