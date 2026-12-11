/**
 * @file Teacher routes (Phase 3).
 *
 * The coordinator merges TEACHER_ROUTES into App.jsx's ROUTES — this
 * file never touches App.jsx itself. Each route element is wrapped in
 * TeacherGate, which is the single place the teacher-only rule lives:
 *
 * - Demo mode (no Supabase configured): the login gate asks you to
 *   sign in first. The demo teacher preview (username `teacher`) sees
 *   the pages against the seeded class; a demo student (local account
 *   or demo login) gets the teacher-only message. Real teacher access
 *   needs Supabase + an admin grant.
 * - Connected mode: only a signed-in user whose profile role is
 *   'teacher' sees the page. Anyone else (a student, or nobody signed
 *   in) gets a clear "teacher-only" message, never a blank page.
 *
 * The pages themselves assume a teacher is viewing them; TeacherGate
 * is what enforces it.
 *
 * Note: this file is `.js`, so it uses React.createElement instead of
 * JSX (Vite only parses JSX in `.jsx` files here).
 */
import { createElement, lazy, Suspense } from 'react';
import { BarChart3, ClipboardList, FileText, LayoutDashboard, Users } from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';

// Lazy: importing TEACHER_ROUTES (from App.jsx) must not pull the
// teacher pages into the entry bundle — they load on first visit.
const TeacherStudentsPage = lazy(() => import('./pages/TeacherStudents.jsx'));
const TeacherTestsPage = lazy(() => import('./pages/TeacherTests.jsx'));
const TeacherAnalyticsPage = lazy(() => import('./pages/TeacherAnalytics.jsx'));
const TeacherStudentReportPage = lazy(() => import('./pages/TeacherStudentReport.jsx'));
// The class-wide dashboard (the old '#/dashboard') is teacher-only
// too: it shows every student's rows, so students and parents get
// the teacher-only message instead. Lazy for the same reason.
const ClassDashboardPage = lazy(() => import('./pages/Dashboard.jsx'));

/** Shown when a signed-in non-teacher (or nobody) opens a teacher page. */
export function TeacherOnlyMessage() {
  return createElement(
    'div',
    { className: 'panel space-y-2 p-5' },
    createElement(
      'h1',
      { className: 'font-display text-xl font-bold text-paper' },
      'Teacher-only page'
    ),
    createElement(
      'p',
      { className: 'text-sm text-mist/70' },
      'This page is for teachers. Sign in with a teacher account to see your students, tests and class analytics.'
    ),
    createElement(
      'p',
      { className: 'text-sm text-mist/70' },
      'New accounts are created as students — teacher access is granted by a school admin.'
    )
  );
}

/**
 * Render `children` only for teachers (connected mode) or for the demo
 * teacher (demo mode). Students get the teacher-only message.
 *
 * This applies the same rule as RequireRole (AuthContext.jsx) instead
 * of calling it: this file is `.js`, so the gate is built with
 * React.createElement — and RequireRole's children prop is required,
 * which makes tsc demand children in the props object while eslint
 * forbids passing children as a prop. The check below is exactly
 * RequireRole's: still loading → nothing yet; no user or wrong role →
 * the teacher-only message.
 * @param {Object} props
 * @param {import('react').ReactNode} props.children
 */
export function TeacherGate({ children }) {
  const { configured, profile, loading, user } = useAuth();
  if (!configured) {
    // Demo mode: the login gate already required a sign-in. A demo
    // teacher (preview) sees the pages; a demo student gets the
    // teacher-only message. (Unsigned visitors never reach this gate.)
    if (profile?.role === 'teacher') return children;
    if (user) return createElement(TeacherOnlyMessage);
    return children;
  }
  if (loading) return null;
  if (!user || profile?.role !== 'teacher') return createElement(TeacherOnlyMessage);
  return children;
}

/**
 * Wrap a teacher page in the gate. The page itself is lazy, so a
 * Suspense fallback covers the load (App.jsx also wraps the main area
 * in Suspense; this one covers standalone use of the route element).
 * @param {import('react').ComponentType} Page
 */
function gated(Page) {
  return createElement(
    TeacherGate,
    null,
    createElement(
      Suspense,
      {
        fallback: createElement('p', { className: 'p-5 text-sm text-mist/70' }, 'Loading page…')
      },
      createElement(Page)
    )
  );
}

export const TEACHER_ROUTES = [
  { id: 'teacher-students', label: 'My Students', icon: Users, tint: 'text-teal-blue', el: gated(TeacherStudentsPage) },
  {
    id: 'teacher-tests',
    label: 'Tests & Assignments',
    icon: ClipboardList,
    tint: 'text-lemon',
    el: gated(TeacherTestsPage)
  },
  {
    id: 'teacher-analytics',
    label: 'Class Analytics',
    icon: BarChart3,
    tint: 'text-gold',
    el: gated(TeacherAnalyticsPage)
  },
  {
    id: 'teacher-report',
    label: 'Student Report',
    icon: FileText,
    tint: 'text-lilac',
    el: gated(TeacherStudentReportPage)
  }
];

/**
 * The class-wide dashboard, moved off '#/dashboard' (which is now the
 * role-aware dashboard) to '#/class'. Gated like the other teacher
 * routes: it lists every student, so it is teacher-only.
 */
export const CLASS_ROUTE = {
  id: 'class',
  label: 'Class Overview',
  icon: LayoutDashboard,
  tint: 'text-neon-orange',
  el: gated(ClassDashboardPage)
};

export default TEACHER_ROUTES;
