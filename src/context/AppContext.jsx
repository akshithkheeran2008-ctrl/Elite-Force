import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MISTAKES, STUDENTS, TESTS } from '../data/index.js';
import { analyseAll, appendAuditEntry, classifyMistake } from '../services/index.js';
import { scopedStudentId, visibleStudentIds } from '../services/access.js';
import { getSession } from '../services/auth.js';
import {
  feedbackTeacherName,
  loadDemoFeedback,
  makeFeedbackId,
  saveDemoFeedback,
  validateFeedbackInput
} from '../services/feedback.js';
import {
  deleteMistake as deleteMistakeInStore,
  deleteStudent as deleteStudentInStore,
  emptyTaxonomy,
  isConfigured,
  loadAssignments,
  loadFeedback,
  loadRecords,
  loadTeacherAssignments,
  makeConnectedCode,
  saveAssignment,
  saveCustomTopic,
  saveFeedback,
  saveMistake,
  saveStudent,
  saveTest,
  updateMistake as updateMistakeInStore,
  validateCustomSubject,
  validateCustomTopic,
  validateMistakeInput
} from '../services/store.js';
import { useAuth } from './AuthContext.jsx';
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
 * @property {(id: string) => void} setSelectedStudent guarded: for
 *   student/parent profiles it ignores ids outside their visible set
 *   (clamps to their scoped id); teachers keep the current behaviour
 * @property {import('../services/feedback.js').Feedback[]} feedback teacher-written
 *   feedback (demo mode: seeded demo entries + session additions from
 *   localStorage; connected mode: loaded from the `feedback` table)
 * @property {(studentId: string, body: string) => import('../services/feedback.js').Feedback | Promise<import('../services/feedback.js').Feedback>} addFeedback teacher-only; throws unless the signed-in profile is a teacher
 * @property {string[]} assignedStudentIds ids of students assigned to
 *   the signed-in teacher (demo mode: the whole class; connected
 *   mode: from `teacher_assignments`, [] when none are assigned)
 * @property {string | null} linkedChildId the linked child for a parent
 *   profile (profile.student_id), else null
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
 * Audit event for teacher feedback. Feedback writes append a new
 * entry — history is never rewritten.
 * @param {import('../services/feedback.js').Feedback} entry
 */
function feedbackAddedEvent(entry) {
  return {
    actor: 'teacher',
    action: 'FEEDBACK_ADDED',
    details: `${entry.studentId}: feedback from ${entry.teacherName} — ${entry.body.slice(0, 80)}.`,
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
  const [selectedStudent, setSelectedStudentRaw] = useState('S01');
  // Teacher feedback. Demo mode loads synchronously from localStorage
  // (seeded demo entries when nothing is stored); connected mode starts
  // empty and loads from the `feedback` table in the effect below.
  const [feedback, setFeedback] = useState(() => (connected ? [] : loadDemoFeedback()));
  // Student ids assigned to the signed-in teacher, loaded from
  // `teacher_assignments` in connected mode only. Demo mode treats the
  // whole class as assigned — see assignedStudentIds below.
  const [teacherAssignmentIds, setTeacherAssignmentIds] = useState(
    () => /** @type {string[]} */ ([])
  );
  // The signed-in profile, read defensively: AppProvider renders
  // inside AuthProvider in App.jsx, but unit tests render it
  // standalone and useAuth() throws without a provider. No
  // AuthProvider means no signed-in profile — the app then behaves
  // exactly as before (addFeedback throws: only a teacher can write
  // feedback; the selection is unscoped).
  /** @type {import('../services/auth.js').Profile | null} */
  let profile = null;
  try {
    // useAuth() is called unconditionally on every render — this try
    // block always runs, in the same hook order — so the hook order
    // never changes. Only the profile read can throw (when there is
    // no AuthProvider), and that throw is caught here. The rule flags
    // the try block anyway, so it is disabled for the next line only.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    profile = useAuth().profile;
  } catch {
    profile = null;
  }
  const profileId = profile?.id ?? null;
  // A parent's linked child is their profile's student_id; everyone
  // else has no linked child. (Demo parent linking is fixed — demo
  // parent ↔ S01 — and handled in the auth layer; this just reads it.)
  const linkedChildId =
    profile && profile.role === 'parent'
      ? typeof profile.student_id === 'string' && profile.student_id !== ''
        ? profile.student_id
        : null
      : null;
  // The students the signed-in teacher is assigned to. Demo mode: the
  // whole class. Connected mode: the loaded assignment list, [] when
  // the teacher has no assignments (the dashboards treat that as "no
  // assigned students", not "all students").
  const assignedStudentIds = useMemo(
    () => (connected ? teacherAssignmentIds : students.map((s) => s.id)),
    [connected, teacherAssignmentIds, students]
  );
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
        if (first) setSelectedStudentRaw(first.id);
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

  // Feedback and teacher assignments load alongside the records in
  // connected mode. A missing table (migration 006 not applied yet)
  // yields an empty list. Demo mode never runs these effects: feedback
  // is seeded synchronously above and the whole class is assigned.
  useEffect(() => {
    if (!connected) return undefined;
    let cancelled = false;
    loadFeedback()
      .then((rows) => {
        if (!cancelled) setFeedback(rows);
      })
      .catch(() => {
        if (!cancelled) setFeedback([]);
      });
    return () => {
      cancelled = true;
    };
  }, [connected]);

  useEffect(() => {
    if (!connected) return undefined;
    let cancelled = false;
    loadTeacherAssignments()
      .then((rows) => {
        if (cancelled) return;
        // RLS already returns only the teacher's own rows; filter by
        // the signed-in teacher as well when the profile is known.
        const mine = profileId
          ? rows.filter((r) => r.teacherId === profileId).map((r) => r.studentId)
          : rows.map((r) => r.studentId);
        setTeacherAssignmentIds(mine);
      })
      .catch(() => {
        if (!cancelled) setTeacherAssignmentIds([]);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, profileId]);

  // When the signed-in profile becomes available (or changes), scope
  // the selection: students and parents are locked to their own id /
  // linked child; teachers keep the current selection. A profile with
  // no scoped id (e.g. the demo student, whose student_id is null)
  // changes nothing.
  useEffect(() => {
    if (!profile) return;
    if (profile.role !== 'student' && profile.role !== 'parent') return;
    const scoped = scopedStudentId(profile);
    if (scoped) setSelectedStudentRaw(scoped);
  }, [profile]);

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
          if (first) setSelectedStudentRaw(first.id);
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

  /**
   * Guarded student selection. Teachers (and no profile — the
   * standalone / pre-sign-in case) select freely, exactly as before.
   * Students and parents may only select inside their visible set;
   * an id outside it clamps back to their scoped id, and with no
   * scoped id (e.g. the demo student, whose student_id is null) the
   * selection is left unchanged rather than inventing one.
   * @param {string} id
   */
  const setSelectedStudent = useCallback(
    (id) => {
      if (!profile || profile.role === 'teacher') {
        setSelectedStudentRaw(id);
        return;
      }
      if (profile.role === 'student' || profile.role === 'parent') {
        const visible = visibleStudentIds(profile, students, assignedStudentIds);
        if (visible.includes(id)) {
          setSelectedStudentRaw(id);
          return;
        }
        const scoped = scopedStudentId(profile);
        if (scoped) setSelectedStudentRaw(scoped);
        return;
      }
      setSelectedStudentRaw(id);
    },
    [profile, students, assignedStudentIds]
  );

  /**
   * Write teacher feedback for a student. Teacher-only: the signed-in
   * profile must have role 'teacher' — in the app the demo teacher
   * preview qualifies; a standalone AppProvider has no profile and
   * throws. Demo mode validates and writes to localStorage
   * synchronously (the same demo path saveFeedback uses) and returns
   * the row; connected mode persists with saveFeedback first and
   * returns a Promise — a failed save appends nothing. Both paths
   * append a FEEDBACK_ADDED audit entry.
   * @param {string} studentId
   * @param {string} body
   */
  const addFeedback = useCallback(
    (studentId, body) => {
      if (!profile || profile.role !== 'teacher') {
        throw new Error('Only a teacher can write feedback.');
      }
      if (!connected) {
        const clean = validateFeedbackInput({ studentId, body }, students);
        const entry = {
          id: makeFeedbackId(),
          studentId: clean.studentId,
          teacherId: profile.id,
          teacherName: feedbackTeacherName(profile) || 'Demo Teacher',
          body: clean.body,
          createdAt: new Date().toISOString()
        };
        const saved = saveDemoFeedback(entry);
        setFeedback((prev) => [saved, ...prev]);
        setAuditLog((prev) => appendAuditEntry(prev, feedbackAddedEvent(saved)));
        return saved;
      }
      return (async () => {
        const saved = await saveFeedback(
          { studentId, body },
          { id: profile.id, display_name: profile.display_name, email: profile.email }
        );
        setFeedback((prev) => [saved, ...prev]);
        setAuditLog((prev) => appendAuditEntry(prev, feedbackAddedEvent(saved)));
        return saved;
      })();
    },
    [profile, connected, students]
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
      feedback,
      addFeedback,
      assignedStudentIds,
      linkedChildId,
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
      setSelectedStudent,
      feedback,
      addFeedback,
      assignedStudentIds,
      linkedChildId,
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
