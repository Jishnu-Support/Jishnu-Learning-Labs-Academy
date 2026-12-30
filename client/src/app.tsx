import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from './auth/auth-context';
import { RouteGuard } from './components/route-guard';
import { Shell } from './components/shell';
import { PageHeader } from './components/page-header';

function NotFoundPage() {
  return (
    <section className="narrow-card card">
      <PageHeader title="Page not found" backTo="/student" breadcrumbs={['Not found']} />
      <p className="muted">The page you requested does not exist or is no longer available.</p>
    </section>
  );
}
import { ApprovalsPage } from './pages/approvals-page';
import { ChangePasswordPage } from './pages/change-password-page';
import { CourseDetailPage } from './pages/course-detail-page';
import { CourseFormPage, CoursesPage } from './pages/courses-page';
import { Dashboard } from './pages/dashboard';
import { TutorApprovalsPage } from './pages/tutor-approvals-page';
import { LoginPage } from './pages/login-page';
import { NotificationsPage } from './pages/notifications-page';
import { MyProfilePage } from './pages/my-profile-page';
import { MyApprovalsPage } from './pages/my-approvals-page';
import { MediaPage } from './pages/media-page';
import { AssessmentReportsPage } from './pages/assessment-reports-page';
import { NotesPage } from './pages/notes-page';
import { OrganizationApprovalsPage } from './pages/organization-approvals-page';
import { CreateOrganizationPage } from './pages/create-organization-page';
import { OrganizationRegistrationPage } from './pages/organization-registration-page';
import { AdminStudentRegistrationPage, RegisterPage, TutorStudentRegistrationPage } from './pages/register-page';
import { StudentRegistrationStatusPage } from './pages/student-registration-status-page';
import { TutorDetailsPage, TutorManagementPage } from './pages/tutor-page';
import { StudentCourseDetailPage } from './pages/student-course-detail-page';
import { StudentCourseCatalogPage, StudentCoursesPage } from './pages/student-courses-page';
import { StudentTutorsPage } from './pages/student-tutors-page';
import { OrganizationTutorRatingsPage } from './pages/tutor-ratings-page';
import { StudentMediaPlayerPage } from './pages/student-media-page';
import { CoursePlayerPage } from './pages/course-player-page';
import { MarketplacePage } from './pages/marketplace-page';
import { CommerceManagementPage } from './pages/commerce-management-page';
import { CodingSandboxPage } from './pages/coding-sandbox-page';
import { DoubtsMentorshipPage } from './pages/doubts-mentorship-page';
import { LearningJourneysPage } from './pages/learning-journeys-page';
import { PlacementCohortsPage } from './pages/placement-cohorts-page';
import { PublicVerifyPage } from './pages/public-verify-page';
import { EnterpriseAnalyticsPage } from './pages/enterprise-analytics-page';
import { ParentPortalPage } from './pages/parent-portal-page';
import { QuestionPaperGeneratorPage } from './pages/question-paper-generator-page';
import { TutorCourseAssessmentPage } from './pages/tutor-course-assessment-page';
import { StudentPaymentsPage } from './pages/student-payments-page';
import { PaymentsManagementPage } from './pages/payments-management-page';
import { StudentsPage } from './pages/students-page';
import { StudentCompletedCoursesPage } from './pages/student-completed-courses-page';
import { OpportunitiesPage } from './pages/opportunities-page';
import { EditCustomizePage } from './pages/edit-customize-page';
import { LearningGamesManagementPage } from './pages/learning-games-management-page';
import { TutorGamesPage } from './pages/tutor-games-page';
import { StudentTutorGamePage } from './components/tutor-games';
import { SuperAdminAuditPage } from './pages/super-admin-audit-page';
import { SuperAdminDirectoriesPage } from './pages/super-admin-directories-page';
import { SuperAdminTutorsPage } from './pages/super-admin-tutors-page';
import { SuperAdminStudentsPage } from './pages/super-admin-students-page';
import { SuperAdminTutorCreatePage } from './pages/super-admin-tutor-create-page';
import { SuperAdminStudentCreatePage } from './pages/super-admin-student-create-page';
import { SuperAdminAdminsPage } from './pages/super-admin-admins-page';
import { OrgAdminAdminsPage } from './pages/org-admin-admins-page';
import { CompanyRegistrationPage } from './pages/company-registration-page';
import { CalendarPage } from './pages/calendar-page';
import { CompanyPartnerPortalPage } from './pages/company-partner-portal-page';
import {
  PracticeQuestionBankPage, StudentAssessmentAttemptPage, StudentAssessmentResultPage,
  TeacherAssessmentsPage,
} from './pages/learning-pages';
import {
  CertificateDetailPage, CertificateVerificationPage, ExpertSessionsPage, LibraryPage,
  MyAttendancePage, MyCertificatesPage, SessionAttendeesPage, SessionHostPage, StudentSessionPreparePage,
  TrackKnowledgePage,
} from './pages/student-portal-pages';

const authenticatedRoles = ['STUDENT', 'TUTOR', 'ORG_ADMIN', 'COMPANY_ADMIN', 'COMPANY_PARTNER', 'SUPER_ADMIN'] as const;

function CompanyDashboard() {
  const { user } = useAuth();
  return <Dashboard role={user?.role === 'COMPANY_ADMIN' ? 'COMPANY_ADMIN' : 'SUPER_ADMIN'} />;
}

function CompanyApprovalsPage() {
  const { user } = useAuth();
  return <MyApprovalsPage role={user?.role === 'COMPANY_ADMIN' ? 'COMPANY_ADMIN' : 'SUPER_ADMIN'} />;
}

function TutorDashboard() {
  return <Dashboard role="TUTOR" />;
}

function LegacyTutorAdminRoute() {
  return <Navigate to="/org-admin/tutors" replace />;
}

function SuperAdminOrganizationNotesPage() {
  const { organizationId } = useParams();
  return <NotesPage apiPrefix={`/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}`} />;
}

function SuperAdminOrganizationMediaPage() {
  const { organizationId } = useParams();
  return <MediaPage apiPrefix={`/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}`} />;
}

function SuperAdminOrganizationLibraryPage() {
  const { organizationId } = useParams();
  return <LibraryPage apiPrefix={`/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}`} />;
}

function SuperAdminOrganizationTeachingLibraryPage() {
  const { organizationId } = useParams();
  return <LibraryPage apiPrefix={`/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}`} kind="DOCUMENT" />;
}

function SuperAdminPlatformTeachingLibraryPage() {
  return <LibraryPage apiPrefix="/super-admin/platform-library" kind="DOCUMENT" platformScope />;
}

function SuperAdminOrganizationSessionAttendeesPage() {
  const { organizationId } = useParams();
  return <SessionAttendeesPage apiPrefix={`/super-admin/organizations/${encodeURIComponent(organizationId ?? '')}`} />;
}

export function LegacyStudentLearningRedirect({ tab }: { tab: 'media' | 'sessions' | 'materials' | 'practice' | 'assessments' }) {
  const [searchParams] = useSearchParams();
  const courseId = searchParams.get('courseId');
  const courseTab = tab === 'media' ? 'videos' : tab === 'assessments' ? 'assessment' : tab;
  return <Navigate to={courseId ? `/student/courses/${encodeURIComponent(courseId)}/${courseTab}` : '/student/courses'} replace />;
}

function Unauthorized() {
  return <section className="narrow-card card"><PageHeader title="Access unavailable" backTo="/student/register" breadcrumbs={['Access', 'Unavailable']} /><p className="muted">This account does not have permission to open this page.</p></section>;
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Navigate to="/student/login" replace />} />
        <Route path="/organizations/register" element={<OrganizationRegistrationPage />} />
        <Route path="/companies/register" element={<CompanyRegistrationPage mode="company" />} />
        <Route path="/recruiters/register" element={<CompanyRegistrationPage mode="recruiter" />} />
        <Route path="/verify/:code?" element={<PublicVerifyPage />} />
        <Route path="/parent-portal" element={<ParentPortalPage />} />
        <Route path="/student/login" element={<LoginPage portal="student" />} />
        <Route path="/student/register" element={<RegisterPage role="STUDENT" />} />
        <Route path="/student/registration-status" element={<StudentRegistrationStatusPage />} />
        <Route path="/certificate-verify/:verificationCode" element={<CertificateVerificationPage />} />
        <Route path="/tutor/login" element={<LoginPage portal="tutor" />} />
        <Route path="/tutor/register" element={<RegisterPage role="TUTOR" />} />
        <Route path="/org-admin/login" element={<LoginPage portal="org-admin" />} />
        <Route path="/company/login" element={<LoginPage portal="company" />} />
        <Route path="/super-admin/login" element={<LoginPage portal="super-admin" />} />
        <Route path="/unauthorized" element={<Unauthorized />} />
        <Route element={<RouteGuard roles={[...authenticatedRoles]} />}>
          <Route path="/change-password" element={<ChangePasswordPage />} />
        </Route>
        <Route element={<RouteGuard roles={['STUDENT']} />}>
          <Route path="/student" element={<Dashboard role="STUDENT" />} />
          <Route path="/student/calendar" element={<CalendarPage />} />
          <Route path="/student/courses" element={<StudentCoursesPage />} />
          <Route path="/student/enroll-courses" element={<StudentCourseCatalogPage />} />
          <Route path="/student/completed-courses" element={<StudentCompletedCoursesPage />} />
          <Route path="/student/opportunities" element={<OpportunitiesPage />} />
          <Route path="/student/courses/reports" element={<Navigate to="/student/courses" replace />} />
          <Route path="/student/course-catalog" element={<StudentCourseCatalogPage />} />
          <Route path="/student/question-paper" element={<QuestionPaperGeneratorPage />} />
          <Route path="/student/tutors" element={<StudentTutorsPage />} />
          <Route path="/student/payments" element={<StudentPaymentsPage />} />
          <Route path="/student/marketplace" element={<MarketplacePage />} />
          <Route path="/student/sandbox" element={<CodingSandboxPage />} />
          <Route path="/student/doubts" element={<DoubtsMentorshipPage />} />
          <Route path="/student/journeys" element={<LearningJourneysPage />} />
          <Route path="/student/placement" element={<PlacementCohortsPage />} />
          <Route path="/student/courses/:courseId/player" element={<CoursePlayerPage />} />
          <Route path="/student/courses/:courseId/:tab?" element={<StudentCourseDetailPage />} />
          <Route path="/student/courses/:courseId/media/:mediaId" element={<StudentMediaPlayerPage />} />
          <Route path="/student/media" element={<LegacyStudentLearningRedirect tab="media" />} />
          <Route path="/student/media/:mediaId" element={<LegacyStudentLearningRedirect tab="media" />} />
          <Route path="/student/notes" element={<LegacyStudentLearningRedirect tab="materials" />} />
          <Route path="/student/assessments" element={<LegacyStudentLearningRedirect tab="assessments" />} />
          <Route path="/student/assessment/:attemptId" element={<StudentAssessmentAttemptPage />} />
          <Route path="/student/assessment/:attemptId/result" element={<StudentAssessmentResultPage />} />
          <Route path="/student/practice" element={<LegacyStudentLearningRedirect tab="practice" />} />
          <Route path="/student/sessions" element={<LegacyStudentLearningRedirect tab="sessions" />} />
          <Route path="/student/sessions/:sessionId/prepare" element={<StudentSessionPreparePage />} />
          <Route path="/student/library" element={<LibraryPage />} />
          <Route path="/student/library/:itemId" element={<LibraryPage />} />
          <Route path="/student/attendance" element={<MyAttendancePage />} />
          <Route path="/student/knowledge" element={<TrackKnowledgePage />} />
          <Route path="/student/tutor-games/:gameId" element={<StudentTutorGamePage />} />
          <Route path="/student/achievement" element={<MyCertificatesPage />} />
          <Route path="/student/certificates" element={<MyCertificatesPage />} />
          <Route path="/student/certificates/:certificateId" element={<CertificateDetailPage />} />
          <Route path="/student/online-classes" element={<LegacyStudentLearningRedirect tab="sessions" />} />
          <Route path="/student/experts-session" element={<LegacyStudentLearningRedirect tab="sessions" />} />
          <Route path="/student/my-attendance" element={<Navigate to="/student/attendance" replace />} />
          <Route path="/student/my-certificates" element={<Navigate to="/student/achievement" replace />} />
          <Route path="/student/track-my-knowledge" element={<TrackKnowledgePage />} />
          <Route path="/student/videos-audios" element={<LegacyStudentLearningRedirect tab="media" />} />
        </Route>
        <Route element={<RouteGuard roles={['TUTOR']} />}>
          <Route path="/tutor" element={<TutorDashboard />} />
          <Route path="/tutor/registrations" element={<ApprovalsPage />} />
          <Route path="/tutor/approvals" element={<Navigate to="/tutor/registrations" replace />} />
          <Route path="/tutor/ratings" element={<Navigate to="/my-profile#ratings" replace />} />
          <Route path="/tutor/payments" element={<PaymentsManagementPage />} />
          <Route path="/tutor/students" element={<StudentsPage />} />
          <Route path="/tutor/students/register" element={<TutorStudentRegistrationPage />} />
          <Route path="/tutor/marketplace" element={<MarketplacePage />} />
          <Route path="/tutor/commerce" element={<CommerceManagementPage />} />
          <Route path="/tutor/sandbox" element={<CodingSandboxPage />} />
          <Route path="/tutor/doubts" element={<DoubtsMentorshipPage />} />
          <Route path="/tutor/journeys" element={<LearningJourneysPage />} />
          <Route path="/tutor/placement" element={<PlacementCohortsPage />} />
          <Route path="/tutor/analytics" element={<EnterpriseAnalyticsPage />} />
          <Route path="/tutor/tutors" element={<Navigate to="/my-profile" replace />} />
          <Route path="/tutor/materials" element={<NotesPage />} />
          <Route path="/tutor/notes" element={<Navigate to="/tutor/materials" replace />} />
          <Route path="/tutor/attendance" element={<Navigate to="/tutor/calendar" replace />} />
          <Route path="/tutor/media" element={<MediaPage />} />
          <Route path="/tutor/library" element={<LibraryPage />} />
          <Route path="/tutor/library/:itemId" element={<LibraryPage />} />
          <Route path="/tutor/teaching-library" element={<LibraryPage kind="DOCUMENT" />} />
          <Route path="/tutor/teaching-library/:itemId" element={<LibraryPage kind="DOCUMENT" />} />
          <Route path="/tutor/sessions" element={<ExpertSessionsPage />} />
          <Route path="/tutor/calendar" element={<CalendarPage />} />
          <Route path="/tutor/opportunities" element={<OpportunitiesPage />} />
          <Route path="/tutor/sessions/:sessionId/attendees" element={<SessionAttendeesPage />} />
          <Route path="/tutor/sessions/:sessionId/host" element={<SessionHostPage />} />
          <Route element={<RouteGuard roles={['TUTOR']} />}>
            <Route path="/tutor/learning/questions" element={<Navigate to="/tutor/courses" replace />} />
            <Route path="/tutor/learning/assessments" element={<Navigate to="/tutor/courses" replace />} />
            <Route path="/tutor/learning/reports" element={<Navigate to="/tutor/courses" replace />} />
            <Route path="/tutor/learning/games" element={<LearningGamesManagementPage />} />
            <Route path="/tutor/courses/:courseId/assessments/new" element={<TutorCourseAssessmentPage />} />
            <Route path="/tutor/courses" element={<CoursesPage />} />
            <Route path="/tutor/games" element={<TutorGamesPage />} />
            <Route path="/tutor/courses/:courseId/edit" element={<CourseFormPage />} />
            <Route path="/tutor/courses/:courseId" element={<CourseDetailPage />} />
          </Route>
        </Route>
        <Route element={<RouteGuard roles={['COMPANY_PARTNER']} />}>
          <Route path="/company" element={<CompanyPartnerPortalPage />} />
          <Route path="/company/calendar" element={<CalendarPage />} />
        </Route>
        <Route element={<RouteGuard roles={['ORG_ADMIN']} />}>
          <Route path="/org-admin" element={<Dashboard role="ORG_ADMIN" />} />
          <Route path="/org-admin/admins" element={<OrgAdminAdminsPage />} />
          <Route path="/org-admin/approvals" element={<MyApprovalsPage role="ORG_ADMIN" />} />
          <Route path="/org-admin/payments" element={<PaymentsManagementPage />} />
          <Route path="/org-admin/tutors/pending" element={<TutorApprovalsPage />} />
          <Route path="/org-admin/students/pending" element={<Navigate to="/org-admin" replace />} />
          <Route path="/org-admin/students/register" element={<AdminStudentRegistrationPage />} />
          <Route path="/org-admin/create-tutor" element={<TutorManagementPage />} />
          <Route path="/org-admin/students" element={<StudentsPage />} />
          <Route path="/org-admin/commerce" element={<CommerceManagementPage />} />
          <Route path="/org-admin/doubts" element={<DoubtsMentorshipPage />} />
          <Route path="/org-admin/journeys" element={<LearningJourneysPage />} />
          <Route path="/org-admin/placement" element={<PlacementCohortsPage />} />
          <Route path="/org-admin/enterprise" element={<EnterpriseAnalyticsPage />} />
          <Route path="/org-admin/tutors" element={<TutorDetailsPage />} />
          <Route path="/org-admin/tutor-ratings" element={<OrganizationTutorRatingsPage />} />
          <Route path="/org-admin/materials" element={<NotesPage />} />
          <Route path="/org-admin/notes" element={<Navigate to="/org-admin/materials" replace />} />
          <Route path="/org-admin/media" element={<MediaPage />} />
          <Route path="/org-admin/library" element={<LibraryPage />} />
          <Route path="/org-admin/library/:itemId" element={<LibraryPage />} />
          <Route path="/org-admin/teaching-library" element={<LibraryPage kind="DOCUMENT" />} />
          <Route path="/org-admin/teaching-library/:itemId" element={<LibraryPage kind="DOCUMENT" />} />
          <Route path="/org-admin/sessions" element={<ExpertSessionsPage />} />
          <Route path="/org-admin/calendar" element={<CalendarPage />} />
          <Route path="/org-admin/sessions/:sessionId/attendees" element={<SessionAttendeesPage />} />
          <Route path="/org-admin/sessions/:sessionId/host" element={<SessionHostPage />} />
          <Route path="/org-admin/learning/questions" element={<PracticeQuestionBankPage />} />
          <Route path="/org-admin/learning/games" element={<LearningGamesManagementPage />} />
          <Route path="/org-admin/learning/assessments" element={<TeacherAssessmentsPage />} />
          <Route path="/org-admin/learning/reports" element={<AssessmentReportsPage />} />
          <Route path="/org-admin/courses" element={<CoursesPage />} />
          <Route path="/org-admin/opportunities" element={<OpportunitiesPage />} />
          <Route path="/org-admin/edit-customize" element={<EditCustomizePage />} />
          <Route path="/org-admin/courses/new" element={<CourseFormPage />} />
          <Route path="/org-admin/courses/:courseId/edit" element={<CourseFormPage />} />
          <Route path="/org-admin/courses/:courseId" element={<CourseDetailPage />} />
        </Route>
        <Route path="/org-admin/staff/*" element={<LegacyTutorAdminRoute />} />
        <Route path="/org-admin/create-staff" element={<LegacyTutorAdminRoute />} />
        <Route element={<RouteGuard roles={[...authenticatedRoles]} />}>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/my-profile" element={<MyProfilePage />} />
        </Route>
        <Route element={<RouteGuard roles={['SUPER_ADMIN']} />}>
          <Route path="/super-admin/admins" element={<SuperAdminAdminsPage />} />
        </Route>
        <Route element={<RouteGuard roles={['SUPER_ADMIN', 'COMPANY_ADMIN']} />}>
          <Route path="/super-admin" element={<Navigate to="/super-admin/dashboard" replace />} />
          <Route path="/super-admin/dashboard" element={<CompanyDashboard />} />
          <Route path="/super-admin/calendar" element={<CalendarPage />} />
          <Route path="/super-admin/approvals" element={<CompanyApprovalsPage />} />
          <Route path="/super-admin/payments" element={<PaymentsManagementPage />} />
          <Route path="/super-admin/organizations/create" element={<CreateOrganizationPage />} />
          <Route path="/super-admin/organizations" element={<OrganizationApprovalsPage />} />
          <Route path="/super-admin/organizations/tutors" element={<SuperAdminTutorsPage />} />
          <Route path="/super-admin/organizations/tutors/create" element={<SuperAdminTutorCreatePage />} />
          <Route path="/super-admin/organizations/students" element={<SuperAdminStudentsPage />} />
          <Route path="/super-admin/organizations/students/create" element={<SuperAdminStudentCreatePage />} />
          <Route path="/super-admin/courses" element={<CoursesPage />} />
          <Route path="/super-admin/opportunities" element={<OpportunitiesPage />} />
          <Route path="/super-admin/edit-customize" element={<EditCustomizePage />} />
          <Route path="/super-admin/audit" element={<SuperAdminAuditPage />} />
          <Route path="/super-admin/learning/games" element={<LearningGamesManagementPage />} />
          <Route path="/super-admin/platform-library" element={<SuperAdminPlatformTeachingLibraryPage />} />
          <Route path="/super-admin/platform-library/:itemId" element={<SuperAdminPlatformTeachingLibraryPage />} />
          <Route path="/super-admin/organizations/:organizationId/directories" element={<SuperAdminDirectoriesPage />} />
          <Route path="/super-admin/organizations/:organizationId/courses" element={<CoursesPage />} />
          <Route path="/super-admin/organizations/:organizationId/courses/new" element={<CourseFormPage />} />
          <Route path="/super-admin/organizations/:organizationId/courses/:courseId/edit" element={<CourseFormPage />} />
          <Route path="/super-admin/organizations/:organizationId/courses/:courseId" element={<CourseDetailPage />} />
          <Route path="/super-admin/organizations/:organizationId/materials" element={<SuperAdminOrganizationNotesPage />} />
          <Route path="/super-admin/organizations/:organizationId/media" element={<SuperAdminOrganizationMediaPage />} />
          <Route path="/super-admin/organizations/:organizationId/library" element={<SuperAdminOrganizationLibraryPage />} />
          <Route path="/super-admin/organizations/:organizationId/teaching-library" element={<SuperAdminOrganizationTeachingLibraryPage />} />
          <Route path="/super-admin/organizations/:organizationId/sessions/:sessionId/attendees" element={<SuperAdminOrganizationSessionAttendeesPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
