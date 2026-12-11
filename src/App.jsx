import { useEffect, useState } from 'react';
import {
  BarChart3,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  Scale,
  ShieldCheck,
  Target,
  Trophy
} from 'lucide-react';
import { AppProvider } from './context/AppContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import Chatbot from './components/Chatbot.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ErrorProfilePage from './pages/ErrorProfile.jsx';
import PatternsPage from './pages/Patterns.jsx';
import FixPlanPage from './pages/FixPlan.jsx';
import ComparePage from './pages/Compare.jsx';
import SimulationPage from './pages/Simulation.jsx';
import AuditTrailPage from './pages/AuditTrail.jsx';

const ROUTES = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, el: <Dashboard /> },
  { id: 'profile', label: 'Error Profile', icon: Target, el: <ErrorProfilePage /> },
  { id: 'patterns', label: 'Patterns & Trends', icon: BarChart3, el: <PatternsPage /> },
  { id: 'fix-plan', label: 'Fix Plan', icon: ListChecks, el: <FixPlanPage /> },
  { id: 'compare', label: 'Compare', icon: Scale, el: <ComparePage /> },
  { id: 'simulation', label: 'Simulation', icon: FlaskConical, el: <SimulationPage /> },
  { id: 'audit', label: 'Audit Trail', icon: ShieldCheck, el: <AuditTrailPage /> }
];

function routeFromHash() {
  const id = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  return ROUTES.some((r) => r.id === id) ? id : 'dashboard';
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
      <AppProvider>
        <div className="app-bg min-h-screen">
          <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 lg:flex-row">
            <aside className="w-full shrink-0 lg:sticky lg:top-5 lg:h-fit lg:w-64">
              <div className="panel p-4">
                <div className="flex items-center gap-3">
                  <span className="logo-glow-sm flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 ring-1 ring-cyan-400/40">
                    <Trophy className="h-5 w-5 text-cyan-300" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-display text-lg font-bold leading-tight text-white">
                      Elite Force
                    </p>
                    <p className="text-xs text-slate-400">Learning from failure</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  Mistake analytics for Class 10. Classify every lost mark, find the repeating
                  error, fix the top one first.
                </p>
                <nav className="mt-4 space-y-1" aria-label="Pages">
                  {ROUTES.map((r) => {
                    const Icon = r.icon;
                    const active = r.id === current.id;
                    return (
                      <a
                        key={r.id}
                        href={`#/${r.id}`}
                        aria-current={active ? 'page' : undefined}
                        className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                          active ? 'nav-active' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {r.label}
                      </a>
                    );
                  })}
                </nav>
                <div className="mt-4 rounded-lg bg-white/5 p-3">
                  <p className="label mb-1">Demo data</p>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Simulated only — 8 students, 165 mistakes, deterministic seed. No real students
                    or marks.
                  </p>
                </div>
                <AuthPanel />
              </div>
            </aside>
            <main className="min-w-0 flex-1">{current.el}</main>
          </div>
          <footer className="mx-auto max-w-7xl px-4 pb-6">
            <p className="text-center font-mono text-xs text-slate-500">
              ELITE FORCE · MISTAKE ANALYTICS · SIMULATED DEMO DATA · SHA-256 AUDIT CHAIN
            </p>
          </footer>
          <Chatbot />
        </div>
      </AppProvider>
    </AuthProvider>
  );
}
