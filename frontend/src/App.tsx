import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { ToastStack } from './components/ToastStack';
import { PublicHomePage } from './pages/PublicHomePage';
import { OfflineHelpPage } from './pages/OfflineHelpPage';
import { VolunteerPortalPage } from './pages/VolunteerPortalPage';
import { LoginPage } from './pages/LoginPage';
import { AdminLayout } from './components/AdminLayout';
import { AdminOverviewPage } from './pages/AdminOverviewPage';
import { AdminAlertsPage } from './pages/AdminAlertsPage';
import { AdminPeoplePage } from './pages/AdminPeoplePage';
import { AdminRescuePage } from './pages/AdminRescuePage';
import { AdminSheltersPage } from './pages/AdminSheltersPage';
import { AdminMapPage } from './pages/AdminMapPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Citizen / Village Portal (No Login) */}
          <Route path="/" element={<PublicHomePage />} />
          <Route path="/offline-help" element={<OfflineHelpPage />} />

          {/* Dedicated Local Volunteer Portal (Volunteer ID/Phone + PIN) */}
          <Route path="/volunteer" element={<VolunteerPortalPage />} />

          {/* Official Login (IMD, Weather, Rescue & District Authority Only) */}
          <Route path="/login" element={<LoginPage />} />

          {/* Protected Official Command Desk */}
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminOverviewPage />} />
            <Route path="alerts" element={<AdminAlertsPage />} />
            <Route path="people" element={<AdminPeoplePage />} />
            <Route path="rescue" element={<AdminRescuePage />} />
            <Route path="shelters" element={<AdminSheltersPage />} />
            <Route path="map" element={<AdminMapPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastStack />
      </BrowserRouter>
    </AppProvider>
  );
}

export default App;
