import React, { useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import { ArrowRight, LogIn, RefreshCw, ShieldCheck, UserX } from 'lucide-react';

import type { PublicAppConfig } from './ControlPanelModal';
import { PWAInstallButton } from './PWAInstallButton';

interface WelcomeGateProps {
  authReady: boolean;
  currentUser: FirebaseUser | null;
  appConfig?: PublicAppConfig | null;
  onContinueWithAccount: (user: FirebaseUser) => Promise<void> | void;
  onSignInGoogle: () => Promise<FirebaseUser | null>;
  onContinueWithoutAccount: () => void;
  onOpenControlPanel?: () => void;
}

export const WelcomeGate: React.FC<WelcomeGateProps> = ({
  authReady,
  currentUser,
  appConfig,
  onContinueWithAccount,
  onSignInGoogle,
  onContinueWithoutAccount,
  onOpenControlPanel,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const appName = appConfig?.appName?.trim() || 'ShaftAI';
  const developerName = appConfig?.developerName?.trim() || 'Saksham Creations';
  const welcomeHeadline =
    appConfig?.welcomeHeadline?.trim() || 'Think, search, code, and create in one workspace.';
  const welcomeSubtitle =
    appConfig?.welcomeSubtitle?.trim() ||
    'Real-time search, interactive Google Maps, 3D worlds, 2D games, editable vector layers, voice translation, semantic matching, and document intelligence.';
  const allowGuestMode = appConfig?.allowGuestMode !== false;

  const handleGoogleClick = async () => {
    setError(null);
    setSigningIn(true);
    try {
      const user = await onSignInGoogle();
      if (user) {
        await onContinueWithAccount(user);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleContinueExisting = async () => {
    if (!currentUser) return;
    setError(null);
    setSigningIn(true);
    try {
      await onContinueWithAccount(currentUser);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open workspace.';
      setError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const firstName =
    currentUser?.displayName?.split(' ')[0] ||
    currentUser?.email?.split('@')[0] ||
    'there';

  return (
    <div className="min-h-[100dvh] w-full bg-[#f8fafc] text-slate-900 flex flex-col justify-between p-6 md:p-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            'radial-gradient(circle at 50% 24%, rgba(37, 99, 235, 0.08), transparent 55%)',
        }}
      />

      {appConfig?.announcementBanner?.trim() && (
        <div className="relative z-10 max-w-4xl w-full mx-auto mb-4 bg-blue-50 border border-blue-200 text-blue-900 text-xs font-medium rounded-xl px-4 py-2 text-center">
          {appConfig.announcementBanner.trim()}
        </div>
      )}

      <header className="relative z-10 flex items-center justify-between max-w-6xl w-full mx-auto gap-3">
        <button
          type="button"
          onClick={() => onOpenControlPanel?.()}
          className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 bg-transparent border-0 p-0 cursor-default select-none focus:outline-none"
        >
          {appName}
        </button>
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Full-Spectrum Assistant
          </span>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center py-8">
        <div className="max-w-xl w-full text-center space-y-8">
          <div className="flex justify-center">
            <div className="w-20 h-20 rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-md flex items-center justify-center">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/nova_orb_mark_1796893968621.jpg"
                  alt={`${appName} mark`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-blue-600 to-sky-400" />
              )}
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-slate-900 [text-wrap:balance]">
              {welcomeHeadline}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 max-w-lg mx-auto leading-relaxed">
              {welcomeSubtitle}
            </p>
          </div>

          {!authReady ? (
            <div className="py-6 text-sm text-slate-500">Checking device account...</div>
          ) : (
            <div className="max-w-md mx-auto space-y-3">
              {currentUser ? (
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-left shadow-sm">
                  <div className="flex items-center gap-3.5">
                    {currentUser.photoURL ? (
                      <img
                        src={currentUser.photoURL}
                        alt={currentUser.displayName || 'Google Account'}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 font-semibold shrink-0">
                        {firstName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-slate-500 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Signed in on this device</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {currentUser.displayName || 'Google User'}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {currentUser.email}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={handleContinueExisting}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <span>{signingIn ? 'Opening...' : `Continue as ${firstName}`}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={handleGoogleClick}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Switch Account</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={handleGoogleClick}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-5 py-3.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 shadow-sm"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              )}

              {allowGuestMode && (
                <button
                  type="button"
                  onClick={onContinueWithoutAccount}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-white hover:bg-slate-100 text-slate-800 text-sm font-medium rounded-xl border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserX className="w-4 h-4 text-slate-500" />
                  <span>Continue without account</span>
                </button>
              )}

              <p className="text-xs text-slate-500 pt-1">
                Sign in with Google to save chats, places, and knowledge notes. Guest sessions do not save history.
              </p>

              {error && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-left">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500">
        <span>Real-Time Search</span>
        <span aria-hidden="true">·</span>
        <span>Google Maps &amp; Routes</span>
        <span aria-hidden="true">·</span>
        <span>3D Worlds &amp; 2D Games</span>
        <span aria-hidden="true">·</span>
        <span>Live Voice &amp; Translate</span>
        <span aria-hidden="true">·</span>
        <span>Developed and created by {developerName}</span>
      </footer>
    </div>
  );
};
