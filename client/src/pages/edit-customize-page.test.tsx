import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../auth/auth-context';
import { EditCustomizePage } from './edit-customize-page';

vi.mock('../components/portal-sidebar', () => ({ PortalSidebar: () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const courses = [
  { id: 'course-school', code: 'SCHOOL-1', title: 'School Maths', category: 'Mathematics', status: 'PUBLISHED', learnerCategory: 'SCHOOL', eligibleLearnerCategories: ['SCHOOL'] },
  { id: 'course-college', code: 'COLLEGE-1', title: 'College Java', category: 'Programming', status: 'PUBLISHED', learnerCategory: 'COLLEGE', eligibleLearnerCategories: ['COLLEGE'] },
  { id: 'course-professional', code: 'PRO-1', title: 'Professional Cloud', category: 'Technology', status: 'PUBLISHED', learnerCategory: 'PROFESSIONAL', eligibleLearnerCategories: ['PROFESSIONAL'] },
];

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPage(role: 'ORG_ADMIN' | 'SUPER_ADMIN') {
  const calls: Array<{ url: string; method: string; body: string }> = [];
  vi.stubGlobal('confirm', vi.fn(() => true));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const pathname = new URL(url, 'http://localhost').pathname;
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : '' });

    if (pathname.endsWith('/super-admin/organizations')) {
      return response({ organizations: [{ id: 'org-1', name: 'School Academy', code: 'school-academy' }] });
    }
    if (pathname.endsWith('/courses/faculty')) {
      return response({ instructors: [{ id: 'tutor-1', name: 'Tutor One' }] });
    }
    if (pathname.endsWith('/courses') && method === 'POST') {
      return response({ course: { id: 'course-new', code: 'ALGEBRA', title: 'Algebra', category: 'Mathematics', status: 'DRAFT' } }, 201);
    }
    if (pathname.includes('/customization/course-visibility')) return response({ courses: [] });
    if (pathname.includes('/customization/fields')) return response({ fields: [] });
    if (pathname.includes('/customization/advertisements')) return response({ advertisements: [] });
    if (pathname.endsWith('/courses')) return response({ courses });
    return response({});
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <AuthContext.Provider value={{
      user: {
        id: `${role.toLowerCase()}-1`,
        organizationId: role === 'ORG_ADMIN' ? 'org-1' : null,
        email: `${role.toLowerCase()}@example.test`,
        name: role,
        role,
        organization: role === 'ORG_ADMIN'
          ? { name: 'School Academy', code: 'school-academy', isPlatformOwner: false }
          : null,
      },
      loading: false,
      logout: async () => undefined,
    }}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter><EditCustomizePage /></MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
  return calls;
}

async function openCourseManagement() {
  fireEvent.click(screen.getByRole('button', { name: /Course Dropdown Management/ }));
  await screen.findByRole('button', { name: /School Students/ });
}

async function addSchoolCourse() {
  fireEvent.click(screen.getByRole('button', { name: /Add Course/ }));
  fireEvent.change(await screen.findByLabelText('Course name'), { target: { value: 'Algebra' } });
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Mathematics' } });
  fireEvent.change(screen.getByLabelText('Registration fee'), { target: { value: '125' } });
  await screen.findByRole('option', { name: 'Tutor One' });
  fireEvent.change(screen.getByLabelText('Assigned Tutor'), { target: { value: 'tutor-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add and enable course' }));
}

describe('Edit & Customize course dropdown management', () => {
  it('shows separate category counts and adds an organization-scoped School course', async () => {
    const calls = renderPage('ORG_ADMIN');
    await openCourseManagement();
    await screen.findByText('School Maths');
    expect(screen.getByRole('button', { name: /School Students.*1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /College Students.*1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Professional.*1/ })).toBeTruthy();

    await addSchoolCourse();
    await waitFor(() => expect(calls.some((call) =>
      call.url.endsWith('/courses')
      && call.method === 'POST'
      && JSON.parse(call.body).registrationVisibilityEnabled === true
      && JSON.parse(call.body).eligibleLearnerCategories[0] === 'SCHOOL')).toBe(true));
  }, 15_000);

  it('requires a target organization and adds through the selected Super Admin organization route', async () => {
    const calls = renderPage('SUPER_ADMIN');
    await openCourseManagement();
    expect(screen.getByText('Select a target organization above to manage its registration courses.')).toBeTruthy();
    await screen.findByRole('option', { name: 'School Academy' });
    fireEvent.change(screen.getByLabelText('Target organization'), { target: { value: 'org-1' } });
    await waitFor(() => expect(calls.some((call) => call.url.includes('/organizations/org-1/courses') && call.method === 'GET')).toBe(true));
    await screen.findByText('School Maths');

    await addSchoolCourse();
    await waitFor(() => expect(calls.some((call) =>
      call.url.endsWith('/super-admin/organizations/org-1/courses')
      && call.method === 'POST'
      && JSON.parse(call.body).registrationVisibilityEnabled === true
      && JSON.parse(call.body).eligibleLearnerCategories[0] === 'SCHOOL')).toBe(true));
  }, 15_000);

  it('updates course details and archives instead of deleting the course record', async () => {
    const calls = renderPage('ORG_ADMIN');
    await openCourseManagement();
    await screen.findByText('School Maths');
    fireEvent.click(screen.getByRole('button', { name: 'Edit School Maths' }));
    fireEvent.change(await screen.findByLabelText('Course name'), { target: { value: 'Maths Foundations' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.some((call) =>
      call.url.endsWith('/courses/course-school')
      && call.method === 'PATCH'
      && JSON.parse(call.body).title === 'Maths Foundations')).toBe(true));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete School Maths' }));
    await waitFor(() => expect(calls.some((call) =>
      call.url.endsWith('/courses/course-school/archive') && call.method === 'POST')).toBe(true));
  }, 15_000);
});
