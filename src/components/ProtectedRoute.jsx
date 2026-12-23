import React, { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { christmasIntroDue, markChristmasIntroShown } from '../utils/christmasSeason';

// Sends each account to the home page once during the season, with the Christmas theme on.
function ChristmasIntro({ uid, children }) {
  const { settings, updateSetting } = useSettings();
  const { pathname, search } = useLocation();
  const due = christmasIntroDue(uid);
  const atHome = pathname === '/' && !search;

  useEffect(() => {
    if (!due || !atHome) return;
    markChristmasIntroShown(uid);
    if (settings.christmas === 'off') updateSetting('christmas', undefined);
  }, [due, atHome, uid, settings.christmas, updateSetting]);

  return due && !atHome ? <Navigate to="/" replace /> : children;
}

export function ProtectedRoute({ children }) {
  const { currentUser, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div className="app-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'var(--bg-base)' }}>
      <div style={{ width: '40px', height: '40px', border: '3px solid rgba(255,255,255,0.1)', borderTopColor: 'var(--accent-primary)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
    </div>;
  }

  if (!currentUser) {
    // Redirect to login but save the attempted URL
    return <Navigate to="/auth" state={{ from: location }} replace />;
  }

  if (
    currentUser.colorCode === 'Red' ||
    !currentUser.colorCode ||
    currentUser.authorizationStatus === 'AUTHORIZATION_UNAVAILABLE'
  ) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <ChristmasIntro uid={currentUser.uid}>{children}</ChristmasIntro>;
}
