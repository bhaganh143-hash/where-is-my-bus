import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAppStore } from '@/store/useAppStore';
import { AppLayout } from '@/components/AppLayout';
import { HomePage } from '@/pages/HomePage';
import { BusDirectoryPage } from '@/pages/BusDirectoryPage';
import { BusDetailsPage } from '@/pages/BusDetailsPage';
import { SubmitBusPage } from '@/pages/SubmitBusPage';
import { AuthPage } from '@/pages/AuthPage';
import { AdminPortalPage } from '@/pages/AdminPortalPage';
import {
  FavouritesPage,
  MyBusesPage,
  MyContributionsPage,
  MyJourneysPage,
  MyPointsPage,
  NotificationsPage,
  ProfilePage,
  SettingsPage,
  StaticInfoPage,
} from '@/pages/UserHubPages';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: false, // Conserves free-tier API reads
    },
  },
});

export function App() {
  const bootstrapOfflineFirst = useAppStore((s) => s.bootstrapOfflineFirst);
  const setOnlineStatus = useAppStore((s) => s.setOnlineStatus);
  const triggerSyncNow = useAppStore((s) => s.triggerSyncNow);
  const syncIntervalMinutes = useAppStore((s) => s.appSettings.syncIntervalMinutes);

  // 1. Instant offline-first boot from SQLite / Web cache without blocking on network
  useEffect(() => {
    void bootstrapOfflineFirst();
  }, [bootstrapOfflineFirst]);

  // 2. Connectivity listeners & foreground periodic delta sync timer (paired with Android WorkManager)
  useEffect(() => {
    const onOnline = () => setOnlineStatus(true);
    const onOffline = () => setOnlineStatus(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const intervalMs = Math.max(5, syncIntervalMinutes) * 60 * 1000;
    const timer = window.setInterval(() => {
      if (navigator.onLine) {
        void triggerSyncNow();
      }
    }, intervalMs);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(timer);
    };
  }, [setOnlineStatus, triggerSyncNow, syncIntervalMinutes]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppLayout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/buses" element={<BusDirectoryPage />} />
            <Route path="/bus/:busId" element={<BusDetailsPage />} />
            <Route path="/submit-bus" element={<SubmitBusPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/admin" element={<AdminPortalPage />} />
            <Route path="/favourites" element={<FavouritesPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/my-buses" element={<MyBusesPage />} />
            <Route path="/my-submissions" element={<MyBusesPage />} />
            <Route path="/my-contributions" element={<MyContributionsPage />} />
            <Route path="/my-points" element={<MyPointsPage />} />
            <Route path="/my-journeys" element={<MyJourneysPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/about" element={<StaticInfoPage page="about" />} />
            <Route path="/privacy" element={<StaticInfoPage page="privacy" />} />
            <Route path="/terms" element={<StaticInfoPage page="terms" />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppLayout>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
