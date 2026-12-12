import { lazy, Suspense, useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  FlaskConical,
  HelpCircle,
  LayoutDashboard,
  ListChecks,
  MessagesSquare,
  Scale,
  ShieldCheck,
  Target,
  Trophy
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { CLASS_ROUTE, TEACHER_ROUTES } from './teacherRoutes.js';
import AuthPanel from './components/AuthPanel.jsx';
import Chatbot from './components/Chatbot.jsx';
import LoginGate from './components/LoginGate.jsx';
import ErrorProfilePage from './pages/ErrorProfile.jsx';
import PatternsPage from './pages/Patterns.jsx';
import FixPlanPage from './pages/FixPlan.jsx';
import ComparePage from './pages/Compare.jsx';
import SimulationPage from './pages/Simulation.jsx';
import AuditTrailPage from './pages/AuditTrail.jsx';
import StudentDashboard from './pages/StudentDashboard.jsx';
import TeacherDashboard from './pages/TeacherDashboard.jsx';
import ParentDashboard from './pages/ParentDashboard.jsx';

// AI pages are lazy-loaded so they stay out of the entry bundle.
const AiSolverPage = lazy(() => import('./pages/AiSolver.jsx'));
const AiTutorPage = lazy(() => import('./pages/AiTutor.jsx'));
const AiStudyPlannerPage = lazy(() => import('./pages/AiStudyPlanner.jsx'));

/**
 * The '#/dashboard' entry point is role-aware: students see their own
 * dashboard, teachers see the teacher dashboard, parents see their
 * linked child's dashboard. The route id stays 'dashboard' so the
 * entry link still works; the page heading says which dashboard it is.
 */
function RoleDashboard() {
  const { profile, role } = useAuth();
  const effectiveRole = role ?? profile?.role ?? null;
  if (effectiveRole === 'teacher') return <TeacherDashboard />;
  if (effectiveRole === 'parent') return <ParentDashboard />;
  return <StudentDashboard />;
}

const CORE_ROUTES = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, tint: 'text-bright', el: <RoleDashboard /> },
  { id: 'profile', label: 'Error Profile', icon: Target, tint: 'text-mint', el: <ErrorProfilePage /> },
  { id: 'patterns', label: 'Patterns & Trends', icon: BarChart3, tint: 'text-emerald', el: <PatternsPage /> },
  { id: 'fix-plan', label: 'Fix Plan', icon: ListChecks, tint: 'text-bright', el: <FixPlanPage /> },
  { id: 'compare', label: 'Compare', icon: Scale, tint: 'text-mint', el: <ComparePage /> },
  { id: 'simulation', label: 'Simulation', icon: FlaskConical, tint: 'text-emerald', el: <SimulationPage /> },
  { id: 'audit', label: 'Audit Trail', icon: ShieldCheck, tint: 'text-bright', el: <AuditTrailPage /> },
  { id: 'ai-solver', label: 'AI Solver', icon: HelpCircle, tint: 'text-mint', el: <AiSolverPage /> },
  { id: 'ai-tutor', label: 'AI Tutor', icon: MessagesSquare, tint: 'text-emerald', el: <AiTutorPage /> },
  { id: 'ai-planner', label: 'Study Planner', icon: CalendarDays, tint: 'text-bright', el: <AiStudyPlannerPage /> }
];

// Parents do not get Compare, Simulation or the Audit Trail: those
// pages are class-wide, and a parent only ever sees their own child.
const PARENT_HIDDEN_IDS = new Set(['compare', 'simulation', 'audit']);
const PARENT_CORE_ROUTES = CORE_ROUTES.filter((r) => !PARENT_HIDDEN_IDS.has(r.id));

// Teacher pages join the same hash router. They are lazy (see
// teacherRoutes.js) and gated: the login gate asks you to sign in
// before anything renders, and TeacherGate shows teacher pages only
// to a signed-in teacher — a signed-in student gets the teacher-only
// message instead. In demo mode the demo teacher preview (username
// `teacher`) opens them against the seeded class; real teacher access
// needs Supabase and an admin grant.
const TEACHER_NAV_ROUTES = [CLASS_ROUTE, ...TEACHER_ROUTES];
const ROUTES = [...CORE_ROUTES, ...TEACHER_ROUTES, CLASS_ROUTE];
const TEACHER_ROUTE_IDS = new Set(TEACHER_NAV_ROUTES.map((r) => r.id));

// Sidebar nav icons stay in the emerald family — bright, mint,
// emerald repeating down the nav (each route carries its `tint`) —
// so the rail reads as one premium identity, not a rainbow. The
// active item's icon is mint (handled in navLink); the active pill
// itself is the .nav-active style from CSS.
/**
 * One sidebar link. Kept as a helper so the core and teacher groups
 * render identically.
 * @param {{ id: string, label: string, icon: import('react').ComponentType<{ className?: string }>, tint: string }} route
 * @param {string} currentId
 */
function navLink(route, currentId) {
  const Icon = route.icon;
  const active = route.id === currentId;
  return (
    <a
      key={route.id}
      href={`#/${route.id}`}
      aria-current={active ? 'page' : undefined}
      className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
        active ? 'nav-active' : 'text-mist hover:bg-bright/10 hover:text-paper'
      }`}
    >
      <Icon
        className={`h-4 w-4 ${active ? 'text-mint' : route.tint}`}
        aria-hidden="true"
      />
      {route.label}
    </a>
  );
}

/**
 * Banner shown above teacher pages in demo mode when signed in as the
 * demo teacher: the seeded class is the demo teacher's class. A
 * signed-in student never sees it (TeacherGate shows the teacher-only
 * message instead), and in connected mode it is absent (TeacherGate
 * has already confirmed a signed-in teacher).
 * @param {{ routeId: string }} props
 */
function TeacherDemoNote({ routeId }) {
  const { connected } = useApp();
  const { user, role } = useAuth();
  if (connected || role !== 'teacher' || !user || !TEACHER_ROUTE_IDS.has(routeId)) return null;
  return (
    <p className="mb-4 rounded-xl bg-bright/10 px-3 py-2 text-sm text-paper ring-1 ring-bright/20">
      Demo mode — teacher view of seeded class. You are signed in as the demo teacher; in
      connected mode, sign in with a teacher account to see your own students.
    </p>
  );
}

function routeFromHash() {
  const id = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  return ROUTES.some((r) => r.id === id) ? id : 'dashboard';
}

/**
 * The app shell (sidebar + main). Rendered inside the auth and app
 * providers, so the nav can be role-aware: students see the core
 * pages, teachers add the teacher group (Class Overview first), and
 * parents see the core pages minus the class-wide Compare, Simulation
 * and Audit Trail.
 * @param {{ current: { id: string, el: import('react').ReactNode } }} props
 */
function Shell({ current }) {
  const { profile, role } = useAuth();
  const effectiveRole = role ?? profile?.role ?? null;
  const coreRoutes = effectiveRole === 'parent' ? PARENT_CORE_ROUTES : CORE_ROUTES;
  const showTeacherGroup = effectiveRole !== 'student' && effectiveRole !== 'parent';

  return (
    <div className="app-bg min-h-screen">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 lg:flex-row">
        <aside className="w-full shrink-0 lg:sticky lg:top-5 lg:h-fit lg:w-64">
          <div className="panel p-5">
            <div className="flex items-center gap-3">
              <span className="logo-glow-sm flex h-10 w-10 items-center justify-center rounded-xl bg-emerald/15 ring-1 ring-bright/40">
                <Trophy className="h-5 w-5 text-bright" aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-lg font-bold leading-tight text-paper">
                  Elite Force
                </p>
                <p className="text-xs text-mist">Learning from failure</p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-mist">
              Mistake analytics for Class 10. Classify every lost mark, find the repeating
              error, fix the top one first.
            </p>
            <nav className="mt-5 space-y-1" aria-label="Pages">
              <p className="label px-3 pb-1">Overview</p>
              {coreRoutes.map((r) => navLink(r, current.id))}
              {showTeacherGroup ? (
                <>
                  <p className="label px-3 pb-1 pt-3">Teacher</p>
                  {TEACHER_NAV_ROUTES.map((r) => navLink(r, current.id))}
                </>
              ) : null}
            </nav>
            <div className="mt-4 rounded-xl bg-bg-2/70 p-3 ring-1 ring-bright/15">
              <p className="label mb-1">Demo data</p>
              <p className="text-xs leading-relaxed text-mist">
                Simulated only — 8 students, 165 mistakes, deterministic seed. No real students
                or marks.
              </p>
            </div>
            <AuthPanel />
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <TeacherDemoNote routeId={current.id} />
          <Suspense fallback={<p className="p-5 text-sm text-mist">Loading page…</p>}>
            {current.el}
          </Suspense>
        </main>
      </div>
      <footer className="mx-auto max-w-7xl px-4 pb-6">
        <p className="text-center font-mono text-xs text-paper">
          ELITE FORCE · MISTAKE ANALYTICS · SIMULATED DEMO DATA · SHA-256 AUDIT CHAIN
        </p>
      </footer>
      <Chatbot />
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState(routeFromHash);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const current = ROUTES.find((r) => r.id === route) ?? ROUTES[0];

  return (
    <AuthProvider>
      <LoginGate>
        <AppProvider>
          <Shell current={current} />
        </AppProvider>
      </LoginGate>
    </AuthProvider>
  );
}
