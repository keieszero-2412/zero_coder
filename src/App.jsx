import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { SettingsProvider } from './context/SettingsContext';
import { NotificationProvider } from './context/NotificationContext';
import { ProblemsProvider } from './context/ProblemsContext';
import { TermProvider, useTerm, normalizeCourse, resolveValidTool } from './context/TermContext';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { DatabaseChunkErrorBoundary } from './components/database/DatabaseChunkErrorBoundary';
import { EnvironmentBanner } from './components/EnvironmentBanner';
import './index.css';
import './styles/christmas.css';

const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Workspace = lazy(() => import('./pages/Workspace').then((m) => ({ default: m.Workspace })));
const LearningWorkspace = lazy(() => import('./pages/LearningWorkspace').then((m) => ({ default: m.LearningWorkspace })));
const Auth = lazy(() => import('./pages/Auth').then((m) => ({ default: m.Auth })));
const Unauthorized = lazy(() => import('./pages/Unauthorized').then((m) => ({ default: m.Unauthorized })));
const Learning = lazy(() => import('./pages/Learning').then((m) => ({ default: m.Learning })));

const RouteFallback = (
  <div className="zc-empty-state" role="status" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
    Loading...
  </div>
);

const PdfDevHarnessLazy = import.meta.env.DEV
  ? lazy(() => import('./components/pdf/PdfDevHarness').then((m) => ({ default: m.PdfDevHarness })))
  : null;

function TermRouteRedirect({ term, defaultTool }) {
  const { activeCourse, setActiveCourse, setActiveTerm, activeTool, setActiveTool } = useTerm();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const targetTerm = term === 'last' ? 'final' : term;
    const params = new URLSearchParams(location.search);
    const targetCourse = normalizeCourse(params.get('course')) || activeCourse || 'programming';
    const requestedTool = params.get('tool') || defaultTool || activeTool || 'tests';
    const validTool = resolveValidTool(targetTerm, requestedTool, targetCourse);

    setActiveCourse(targetCourse);
    setActiveTerm(targetTerm);
    setActiveTool(validTool, targetTerm, targetCourse);

    const nextParams = new URLSearchParams();
    nextParams.set('course', targetCourse);
    nextParams.set('term', targetTerm);
    nextParams.set('tool', validTool);

    navigate(`/?${nextParams.toString()}`, { replace: true });
  }, [term, defaultTool, location.search, activeCourse, setActiveCourse, setActiveTerm, setActiveTool, activeTool, navigate]);

  return null;
}

function App() {
  return (
    <AuthProvider>
      <SettingsProvider>
        <NotificationProvider>
          <ProblemsProvider>
            <TermProvider>
              <Router>
                <DatabaseChunkErrorBoundary title="Unable to load page">
                  <Suspense fallback={RouteFallback}>
                    <Routes>
                      <Route path="/auth" element={<Auth />} />
                      <Route path="/login" element={<Navigate to="/auth" replace />} />
                      <Route path="/register" element={<Navigate to="/auth" replace />} />
                      <Route path="/unauthorized" element={<Unauthorized />} />

                      <Route
                        path="*"
                        element={
                          <Layout>
                            <Suspense fallback={RouteFallback}>
                              <Routes>
                                <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                                <Route path="/mid-term/*" element={<TermRouteRedirect term="mid" />} />
                                <Route path="/final-term/learn/:lectureId/:notebookId" element={<ProtectedRoute><LearningWorkspace /></ProtectedRoute>} />
                                <Route path="/last-term/learn/:lectureId/:notebookId" element={<ProtectedRoute><LearningWorkspace /></ProtectedRoute>} />
                                <Route path="/final-term/*" element={<TermRouteRedirect term="final" />} />
                                <Route path="/last-term/*" element={<TermRouteRedirect term="final" />} />
                                <Route path="/workspace/:id" element={<ProtectedRoute><Workspace /></ProtectedRoute>} />
                                <Route path="/learn/:lectureId/:notebookId" element={<ProtectedRoute><LearningWorkspace /></ProtectedRoute>} />
                                <Route path="/learning" element={<ProtectedRoute><Learning /></ProtectedRoute>} />
                                {import.meta.env.DEV && PdfDevHarnessLazy && (
                                  <Route
                                    path="/__dev/pdf-workspace"
                                    element={
                                      <Suspense fallback={null}>
                                        <PdfDevHarnessLazy />
                                      </Suspense>
                                    }
                                  />
                                )}
                                <Route path="/notes" element={<Navigate to="/" replace />} />
                                <Route path="*" element={<Navigate to="/" replace />} />
                              </Routes>
                            </Suspense>
                          </Layout>
                        }
                      />
                    </Routes>
                  </Suspense>
                </DatabaseChunkErrorBoundary>
                <EnvironmentBanner />
              </Router>
            </TermProvider>
          </ProblemsProvider>
        </NotificationProvider>
      </SettingsProvider>
    </AuthProvider>
  );
}

export default App;
