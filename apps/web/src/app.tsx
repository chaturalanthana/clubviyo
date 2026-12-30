import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { LoadingState, PageActionsProvider } from '@cluberp/ui';
import { AuthProvider, useAuth } from './auth.js';
import { PlatformAuthProvider, usePlatformAuth } from './platform-auth.js';
import { LoginPage } from './pages/login.js';
import { SignupPage } from './pages/signup.js';
import { VerifyEmailPage } from './pages/verify-email.js';
import { ResetPasswordPage } from './pages/reset-password.js';
import { Shell } from './pages/shell.js';
import { DashboardPage } from './pages/dashboard.js';
import { UsersPage } from './pages/users.js';
import { UserFormPage } from './pages/user-form.js';
import { RoleFormPage, RolesPage } from './pages/roles.js';
import {
  ClubSettingsPage,
  PlansPage,
  RegistryRoutePage,
  SeasonsPage,
} from './pages/config.js';
import {
  FixturesPage,
  InjuriesPage,
  PlayerProfilePage,
  PlayersPage,
  SquadsPage,
  StaffPage,
  TrainingPage,
} from './pages/rugby.js';
import { MemberProfilePage, MembersPage } from './pages/members.js';
import { PlayerFormPage } from './pages/player-form.js';
import {
  MeasurementUnitsPage,
  OptionSetDetailPage,
  OptionSetsPage,
  ParameterFormPage,
  ParametersPage,
  PerformanceTargetsPage,
  SportsPage,
  TemplateBuilderPage,
  TemplatesPage,
} from './pages/performance-config.js';
import { StaffFormPage } from './pages/staff-form.js';
import { SquadRosterPage } from './pages/squad-roster.js';
import { ExpensesPage, IncomePage } from './pages/finance.js';
import { DocumentDesignerPage } from './pages/document-designer.js';
import { ReportsIndexRedirect, ReportsPage } from './pages/reports.js';
import { AdminLoginPage, AdminOverviewPage, AdminShell, AdminTenantsPage } from './pages/admin.js';
import { useParams } from 'react-router-dom';

function Private({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (!auth.ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--color-bg)]">
        <LoadingState label="Loading your club…" />
      </div>
    );
  }
  if (!auth.accessToken) return <Navigate to="/login" replace />;
  return children;
}

function PlatformPrivate({ children }: { children: ReactNode }) {
  const auth = usePlatformAuth();
  if (!auth.accessToken) return <Navigate to="/admin/login" replace />;
  return children;
}

function RegistryPage() {
  const { key } = useParams();
  return <RegistryRoutePage registryKey={key ?? ''} />;
}

export function App() {
  return (
    <AuthProvider>
      <PlatformAuthProvider>
        <PageActionsProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route
              path="/admin"
              element={
                <PlatformPrivate>
                  <AdminShell />
                </PlatformPrivate>
              }
            >
              <Route index element={<AdminOverviewPage />} />
              <Route path="tenants" element={<AdminTenantsPage />} />
            </Route>
            <Route
              path="/"
              element={
                <Private>
                  <Shell />
                </Private>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="rugby/players" element={<PlayersPage />} />
              <Route path="rugby/players/new" element={<PlayerFormPage />} />
              <Route path="rugby/players/:id/edit" element={<PlayerFormPage />} />
              <Route path="rugby/players/:id" element={<PlayerProfilePage />} />
              <Route path="rugby/squads" element={<SquadsPage />} />
              <Route path="rugby/squads/:id" element={<SquadRosterPage />} />
              <Route path="rugby/staff" element={<StaffPage />} />
              <Route path="rugby/staff/new" element={<StaffFormPage />} />
              <Route path="rugby/staff/:id/edit" element={<StaffFormPage />} />
              <Route path="rugby/fixtures" element={<FixturesPage />} />
              <Route path="rugby/training" element={<TrainingPage />} />
              <Route path="rugby/injuries" element={<InjuriesPage />} />
              <Route path="members" element={<MembersPage />} />
              <Route path="members/:id" element={<MemberProfilePage />} />
              <Route path="income" element={<IncomePage />} />
              <Route path="expenses" element={<ExpensesPage />} />
              <Route path="reports" element={<ReportsIndexRedirect />} />
              <Route path="reports/:kind" element={<ReportsPage />} />
              <Route path="users" element={<UsersPage />} />
              <Route path="users/new" element={<UserFormPage />} />
              <Route path="users/:id/edit" element={<UserFormPage />} />
              <Route path="users/roles" element={<RolesPage />} />
              <Route path="users/roles/new" element={<RoleFormPage />} />
              <Route path="users/roles/:id/edit" element={<RoleFormPage />} />
              <Route path="config" element={<Navigate to="/config/age-groups" replace />} />
              <Route path="config/club" element={<ClubSettingsPage />} />
              <Route path="config/document-designer" element={<DocumentDesignerPage />} />
              <Route path="config/plans" element={<PlansPage />} />
              <Route path="config/seasons" element={<SeasonsPage />} />
              <Route path="config/sports" element={<SportsPage />} />
              <Route path="config/measurement-units" element={<MeasurementUnitsPage />} />
              <Route path="config/option-sets" element={<OptionSetsPage />} />
              <Route path="config/option-sets/:id" element={<OptionSetDetailPage />} />
              <Route path="config/parameters" element={<ParametersPage />} />
              <Route path="config/parameters/:id" element={<ParameterFormPage />} />
              <Route path="config/templates" element={<TemplatesPage />} />
              <Route path="config/templates/:id" element={<TemplateBuilderPage />} />
              <Route path="config/performance-targets" element={<PerformanceTargetsPage />} />
              <Route path="config/providers" element={<Navigate to="/config/club" replace />} />
              <Route path="config/:key" element={<RegistryPage />} />
            </Route>
          </Routes>
        </PageActionsProvider>
      </PlatformAuthProvider>
    </AuthProvider>
  );
}
