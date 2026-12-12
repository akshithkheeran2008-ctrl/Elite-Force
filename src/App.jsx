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
import { SkipLink } from './components/ui.jsx';
// The student dashboard is the default landing page (and the fallback
// for an unknown role), so it stays eager: landing never flashes the
// Suspense fallback. Every other page below is lazy-loaded so it stays
// out of the entry bundle and loads on first visit; the nav preloads a
// page's chunk on hover/focus (see navLink) so the click feels instant.
import StudentDashboard from './pages/StudentDashboard.jsx';

const loadErrorProfile = () => import('./pages/ErrorProfile.jsx');
const loadPatterns = () => import('./pages/Patterns.jsx');
const loadFixPlan = () => import('./pages/FixPlan.jsx');
const loadCompare = () => import('./pages/Compare.jsx');
const loadSimulation = () => import('./pages/Simulation.jsx');
const loadAuditTrail = () => import('./pages/AuditTrail.jsx');
const loadTeacherDashboard = () => import('./pages/TeacherDashboard.jsx');
const loadParentDashboard = () => import('./pages/ParentDashboard.jsx');
const loadAiSolver = () => import('./pages/AiSolver.jsx');
const loadAiTutor = () => import('./pages/AiTutor.jsx');
const loadAiStudyPlanner = () => import('./pages/AiStudyPlanner.jsx');

const ErrorProfilePage = lazy(loadErrorProfile);
const PatternsPage = lazy(loadPatterns);
const FixPlanPage = lazy(loadFixPlan);
const ComparePage = lazy(loadCompare);
const SimulationPage = lazy(loadSimulation);
const AuditTrailPage = lazy(loadAuditTrail);
// Only one role dashboard is ever shown, so the teacher/parent ones are
// lazy too; a teacher/parent landing shows the existing "Loading page…"
// fallback for the moment their chunk takes to arrive.
const TeacherDashboard = lazy(loadTeacherDashboard);
const ParentDashboard = lazy(loadParentDashboard);
const AiSolverPage = lazy(loadAiSolver);
const AiTutorPage = lazy(loadAiTutor);
const AiStudyPlannerPage = lazy(loadAiStudyPlanner);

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
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    tint: 'text-lilac',
    el: <RoleDashboard />
  },
  {
    id: 'profile',
    label: 'Error Profile',
    icon: Target,
    tint: 'text-neon-green',
    el: <ErrorProfilePage />,
    preload: loadErrorProfile
  },
  {
    id: 'patterns',
    label: 'Patterns & Trends',
    icon: BarChart3,
    tint: 'text-ultra-pink',
    el: <PatternsPage />,
    preload: loadPatterns
  },
  {
    id: 'fix-plan',
    label: 'Fix Plan',
    icon: ListChecks,
    tint: 'text-neon-orange',
    el: <FixPlanPage />,
    preload: loadFixPlan
  },
  {
    id: 'compare',
    label: 'Compare',
    icon: Scale,
    tint: 'text-teal-blue',
    el: <ComparePage />,
    preload: loadCompare
  },
  {
    id: 'simulation',
    label: 'Simulation',
    icon: FlaskConical,
    tint: 'text-lemon',
    el: <SimulationPage />,
    preload: loadSimulation
  },
  {
    id: 'audit',
    label: 'Audit Trail',
    icon: ShieldCheck,
    tint: 'text-gold',
    el: <AuditTrailPage />,
    preload: loadAuditTrail
  },
  {
    id: 'ai-solver',
    label: 'AI Solver',
    icon: HelpCircle,
    tint: 'text-lilac',
    el: <AiSolverPage />,
    preload: loadAiSolver
  },
  {
    id: 'ai-tutor',
    label: 'AI Tutor',
    icon: MessagesSquare,
    tint: 'text-neon-green',
    el: <AiTutorPage />,
    preload: loadAiTutor
  },
  {
    id: 'ai-planner',
    label: 'Study Planner',
    icon: CalendarDays,
    tint: 'text-ultra-pink',
    el: <AiStudyPlannerPage />,
    preload: loadAiStudyPlanner
  }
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

// Sidebar nav icons cycle the vibrant palette in order — lilac,
// neon green, ultra-pink, neon orange, teal-blue, lemon, gold —
// repeating down the nav (each route carries its `tint`). The active
// item's icon is neon orange (handled in navLink); the active pill
// itself is the .nav-active style from CSS.
/**
 * One sidebar link. Kept as a helper so the core and teacher groups
 * render identically.
 * @param {{ id: string, label: string, icon: import('react').ComponentType<{ className?: string }>, tint: string, preload?: () => Promise<unknown> }} route
 * @param {string} currentId
 */
function navLink(route, currentId) {
  const Icon = route.icon;
  const active = route.id === currentId;
  // Warm the lazy chunk on hover/focus intent, so navigating to a
  // not-yet-loaded page does not flash the Suspense fallback. The
  // import is cached by the browser/bundler; repeat calls are no-ops.
  const preload = route.preload ? () => void route.preload?.() : undefined;
  return (
    <a
      key={route.id}
      href={`#/${route.id}`}
      onMouseEnter={preload}
      onFocus={preload}
      aria-current={active ? 'page' : undefined}
      className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
        active ? 'nav-active' : 'text-mist/85 hover:bg-mist/10 hover:text-paper'
      }`}
    >
      <Icon className={`h-4 w-4 ${active ? 'text-neon-orange' : route.tint}`} aria-hidden="true" />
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
    <p className="mb-4 rounded-lg bg-mist/10 px-3 py-2 text-sm text-paper ring-1 ring-mist/20">
      Demo mode — teacher view of seeded class. You are signed in as the demo teacher; in connected
      mode, sign in with a teacher account to see your own students.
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
      <SkipLink />
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 lg:flex-row">
        <aside className="w-full shrink-0 lg:sticky lg:top-5 lg:h-fit lg:w-64">
          <div className="panel p-4">
            <div className="flex items-center gap-3">
              <span className="logo-glow-sm flex h-10 w-10 items-center justify-center rounded-xl bg-neon-orange/10 ring-1 ring-neon-orange/40">
                <Trophy className="h-5 w-5 text-neon-orange" aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-lg font-bold leading-tight text-paper">
                  Elite Force
                </p>
                <p className="text-xs text-mist/85">Learning from failure</p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-mist/85">
              Mistake analytics for Class 10. Classify every lost mark, find the repeating error,
              fix the top one first.
            </p>
            <nav className="mt-4 space-y-1" aria-label="Pages">
              {coreRoutes.map((r) => navLink(r, current.id))}
              {showTeacherGroup ? (
                <>
                  <p className="label px-3 pb-1 pt-3">Teacher</p>
                  {TEACHER_NAV_ROUTES.map((r) => navLink(r, current.id))}
                </>
              ) : null}
            </nav>
            <div className="mt-4 rounded-lg bg-mist/10 p-3">
              <p className="label mb-1">Demo data</p>
              <p className="text-xs leading-relaxed text-mist/85">
                Simulated only — 8 students, 165 mistakes, deterministic seed. No real students or
                marks.
              </p>
            </div>
            <AuthPanel />
          </div>
        </aside>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1">
          <TeacherDemoNote routeId={current.id} />
          <Suspense fallback={<p className="p-5 text-sm text-mist/85">Loading page…</p>}>
            {current.el}
          </Suspense>
        </main>
      </div>
      <footer className="mx-auto max-w-7xl px-4 pb-6">
        <p className="text-center font-mono text-xs text-mist/85">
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
