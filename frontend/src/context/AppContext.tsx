import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, getAuthToken, setAuthToken, OfficialUser } from '../api/client';
import {
  OfflinePacket,
  loadOutbox,
  isEffectivelyOnline,
  isSimulatedOffline,
  setSimulatedOffline,
  syncPendingPackets,
} from '../lib/offlineQueue';
import { Lang } from '../lib/i18n';

export interface ToastMsg {
  id: number;
  type: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

interface AppContextValue {
  // Official auth
  official: OfficialUser | null;
  authLoading: boolean;
  loginOfficial: (email: string, password: string) => Promise<OfficialUser>;
  logoutOfficial: () => Promise<void>;

  // Public language
  lang: Lang;
  setLang: (l: Lang) => void;

  // Connectivity & offline queue
  online: boolean;
  simOffline: boolean;
  toggleSimOffline: () => void;
  outbox: OfflinePacket[];
  pendingCount: number;
  syncNow: () => Promise<{ synced: number; failed: boolean; remaining: number }>;

  // Shared refresh & toasts
  refreshTick: number;
  triggerRefresh: () => void;
  toasts: ToastMsg[];
  notify: (type: ToastMsg['type'], text: string) => void;
  dismissToast: (id: number) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [official, setOfficial] = useState<OfficialUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('suraksha_lang');
      if (saved === 'Telugu' || saved === 'Hindi' || saved === 'English') return saved;
    } catch {
      // ignore
    }
    return 'English';
  });
  const [online, setOnline] = useState<boolean>(() => isEffectivelyOnline());
  const [simOffline, setSimOfflineState] = useState<boolean>(() => isSimulatedOffline());
  const [outbox, setOutbox] = useState<OfflinePacket[]>(() => loadOutbox());
  const [refreshTick, setRefreshTick] = useState(0);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const notify = useCallback((type: ToastMsg['type'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const triggerRefresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem('suraksha_lang', l);
    } catch {
      // ignore
    }
  }, []);

  // Validate stored official session on boot
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }
    api
      .me()
      .then((res) => setOfficial(res.official))
      .catch(() => {
        setAuthToken(null);
        setOfficial(null);
      })
      .finally(() => setAuthLoading(false));
  }, []);

  // Handle 401 expiry cleanly
  useEffect(() => {
    const onExpired = () => {
      setAuthToken(null);
      setOfficial(null);
    };
    window.addEventListener('suraksha-auth-expired', onExpired);
    return () => window.removeEventListener('suraksha-auth-expired', onExpired);
  }, []);

  const syncNow = useCallback(async () => {
    const res = await syncPendingPackets();
    setOutbox(loadOutbox());
    if (res.synced > 0) {
      notify('success', `Synced ${res.synced} queued SOS packet(s) to the Authority Desk.`);
      triggerRefresh();
    }
    return res;
  }, [notify, triggerRefresh]);

  // Listen for connectivity changes & outbox updates, auto-syncing when signal returns
  useEffect(() => {
    const updateConn = () => {
      const sim = isSimulatedOffline();
      const eff = navigator.onLine && !sim;
      setSimOfflineState(sim);
      setOnline(eff);
      if (eff) {
        syncPendingPackets().then((res) => {
          setOutbox(loadOutbox());
          if (res.synced > 0) {
            notify('success', `Signal restored — ${res.synced} offline alert(s) delivered!`);
            triggerRefresh();
          }
        });
      }
    };
    const updateOutbox = () => setOutbox(loadOutbox());

    window.addEventListener('online', updateConn);
    window.addEventListener('offline', updateConn);
    window.addEventListener('suraksha-connectivity-changed', updateConn);
    window.addEventListener('suraksha-outbox-updated', updateOutbox);

    const interval = window.setInterval(() => {
      if (isEffectivelyOnline() && loadOutbox().some((p) => p.sync_state === 'pending')) {
        syncNow();
      }
    }, 15000);

    return () => {
      window.removeEventListener('online', updateConn);
      window.removeEventListener('offline', updateConn);
      window.removeEventListener('suraksha-connectivity-changed', updateConn);
      window.removeEventListener('suraksha-outbox-updated', updateOutbox);
      window.clearInterval(interval);
    };
  }, [notify, syncNow, triggerRefresh]);

  const toggleSimOffline = useCallback(() => {
    const next = !isSimulatedOffline();
    setSimulatedOffline(next);
    if (next) {
      notify('warning', 'Simulated No-Signal Mode ON — alerts will queue offline.');
    }
  }, [notify]);

  const loginOfficial = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    setAuthToken(res.token);
    setOfficial(res.official);
    return res.official;
  }, []);

  const logoutOfficial = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore network errors on logout
    }
    setAuthToken(null);
    setOfficial(null);
  }, []);

  const pendingCount = outbox.filter((p) => p.sync_state === 'pending').length;

  return (
    <AppContext.Provider
      value={{
        official,
        authLoading,
        loginOfficial,
        logoutOfficial,
        lang,
        setLang,
        online,
        simOffline,
        toggleSimOffline,
        outbox,
        pendingCount,
        syncNow,
        refreshTick,
        triggerRefresh,
        toasts,
        notify,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
