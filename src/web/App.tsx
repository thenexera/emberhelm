import React, { useState, useEffect, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, matchPath, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Layout from "./components/layout/Layout";
import { SettingsProvider, useSettings } from "./context/SettingsContext";
import { UploadProvider } from "./context/UploadContext";
import { GlobalBackground } from "./components/layout/GlobalBackground";
import { SystemUpdateListener } from "./components/layout/SystemUpdateListener";
import { TutorialOverlay } from "./components/layout/TutorialOverlay";
import { Feedback, Loading, NotLoaded } from "./components/ui";
import { LogoMark } from "./components/brand/Logo";
import { guardHistory } from "./lib/leaving";
import { page } from "./lib/page";
import { updatedSince } from "./lib/updated";
import Login from "./pages/Login";
import Register from "./pages/Register";

guardHistory();

/** Every page of a signed-in person has a script of its own. Signing in is part of the main one, so nobody waits for it. */
const PAGES = [
  { path: "/", Page: page(() => import("./pages/Dashboard")) },
  { path: "/machine", Page: page(() => import("./pages/Machine")) },
  { path: "/servers", Page: page(() => import("./pages/ServerList")) },
  { path: "/servers/create", Page: page(() => import("./pages/CreateServer")) },
  { path: "/servers/:id/*", Page: page(() => import("./pages/ServerView")) },
  { path: "/account", Page: page(() => import("./pages/AccountPage")) },
  { path: "/admin/settings", Page: page(() => import("./pages/PanelSettings")) },
  { path: "/api-keys", Page: page(() => import("./pages/ApiKeysPage")) },
  { path: "/admin/servers", Page: page(() => import("./pages/AdminServers")) },
];
// The page that is being opened is fetched while the panel finds out who is asking, not after that.
PAGES.find(({ path }) => matchPath(path, window.location.pathname))?.Page.get().catch(() => {});

/** Shown for the moment it takes to find out who is signed in. index.html paints the same until this script is here. */
function Starting() {
  const { silent } = useAuth();
  return (
    <div className="starting">
      <span role="status" aria-label="Loading"><LogoMark size={56} /></span>
      {silent && <p role="alert">The panel is not answering. It may be restarting, so this page keeps trying.</p>}
    </div>
  );
}

/** In place of a page that broke, or whose script did not arrive. Without it the whole window would be empty. */
class Broken extends React.Component<{ children: React.ReactNode }, { broken: boolean; checked: boolean }> {
  state = { broken: false, checked: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  async componentDidCatch() {
    const script = document.querySelector('script[type="module"][src]')?.getAttribute("src");
    if (script && (await updatedSince(script))) window.location.reload();
    else this.setState({ checked: true });
  }
  render() {
    if (!this.state.broken) return this.props.children;
    if (!this.state.checked) return <Starting />;
    return (
      <div className="starting">
        <NotLoaded title="This page did not load" text="Load it again. If that does not help, the panel may be restarting: wait a minute." onRetry={() => window.location.reload()} />
      </div>
    );
  }
}

/** Signing in and creating an account wait for the owner's own name, colours and picture, so nothing changes under the reader's eyes. */
function SignedOut() {
  const { user, loading } = useAuth();
  const { settingsKnown } = useSettings();
  // The first page behind the door is fetched while the person is still typing.
  useEffect(() => { PAGES[0].Page.get().catch(() => {}); }, []);
  if (loading || !settingsKnown) return <Starting />;
  return user ? <Navigate to="/" replace /> : <Outlet />;
}

/** Every signed-in page: the menu and top bar stay put while the page inside changes. */
function SignedIn() {
  const { user, loading } = useAuth();
  // Once the first page is up the others follow, so moving between them needs no waiting screen.
  useEffect(() => {
    if (!user) return;
    const later = setTimeout(() => PAGES.forEach(({ Page }) => Page.get().catch(() => {})), 2000);
    return () => clearTimeout(later);
  }, [!user]);
  if (loading) return <Starting />;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <Layout>
      <Suspense fallback={<Loading className="h-full" />}>
        <Outlet />
      </Suspense>
    </Layout>
  );
}

const TutorialManager = () => {
  const { panelName, enableTutorial } = useSettings();
  const [showTutorial, setShowTutorial] = useState(false);
  const { user, loading } = useAuth();
  const location = useLocation();

  useEffect(() => {
    // If the feature is globally disabled, do not show tutorial
    if (enableTutorial === false) {
      setShowTutorial(false);
      return;
    }

    if (loading || !user || location.pathname === '/login') return;

    const isDev = process.env.NODE_ENV === 'development';
    const tutorialKey = isDev ? `tutorialShown_dev_${user.id}` : `tutorialShown_prod_${user.id}`;

    const tutorialShown = isDev
      ? sessionStorage.getItem(tutorialKey)
      : localStorage.getItem(tutorialKey);

    if (!tutorialShown) {
      setShowTutorial(true);
    }
  }, [user, loading, location.pathname, enableTutorial]);

  const handleTutorialComplete = () => {
    if (!user) return;
    const isDev = process.env.NODE_ENV === 'development';
    const tutorialKey = isDev ? `tutorialShown_dev_${user.id}` : `tutorialShown_prod_${user.id}`;

    if (isDev) {
      sessionStorage.setItem(tutorialKey, 'true');
    } else {
      localStorage.setItem(tutorialKey, 'true');
    }

    setShowTutorial(false);
  };

  if (!showTutorial) return null;

  return <TutorialOverlay onComplete={handleTutorialComplete} panelName={panelName} />;
};

export default function App() {
  return (
    <SettingsProvider>
      <AuthProvider>
        <SystemUpdateListener />
        <UploadProvider>
          <GlobalBackground />
          <Router>
            <Broken>
              <Routes>
                <Route element={<SignedOut />}>
                  <Route path="/login" element={<Login />} />
                  <Route path="/register" element={<Register />} />
                </Route>
                <Route element={<SignedIn />}>
                  {PAGES.map(({ path, Page }) => <Route key={path} path={path} element={<Page />} />)}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Broken>
            <TutorialManager />
          </Router>
          <Feedback />
        </UploadProvider>
      </AuthProvider>
    </SettingsProvider>
  );
}
