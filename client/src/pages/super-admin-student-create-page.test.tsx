import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../auth/auth-context';
import { SuperAdminStudentCreatePage } from './super-admin-student-create-page';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('../lib/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  api: apiMock,
}));

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{
        user: {
          id: 'sa-1',
          name: 'Super Admin',
          role: 'SUPER_ADMIN',
          email: 'sa@test.local',
          mustChangePassword: false,
          organizationId: null,
          organization: null,
        },
        loading: false,
        logout: vi.fn(),
      }}>
        <MemoryRouter initialEntries={['/super-admin/organizations/students/create']}>
          <Routes>
            <Route path="/super-admin/organizations/students/create" element={<SuperAdminStudentCreatePage />} />
            <Route path="/super-admin/organizations/students" element={<p>Students list</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => apiMock.mockReset());

describe('SuperAdminStudentCreatePage dependent course options', () => {
  it('loads organization courses by category, then loads Tutors for the selected course', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/super-admin/people/options') {
        return Promise.resolve({
          organizations: [{ id: 'organization-1', name: 'Course Academy', code: 'COURSE-ACADEMY' }],
          selfOrganizationId: 'self-organization',
          courses: [],
          tutors: [],
        });
      }
      const params = new URLSearchParams(path.split('?')[1]);
      if (params.get('courseId')) {
        return Promise.resolve({
          organizations: [],
          selfOrganizationId: 'self-organization',
          courses: [{ id: 'course-1', title: 'College Biology', code: 'BIO-1' }],
          tutors: [{ id: 'tutor-1', name: 'Asha Tutor', subjects: ['Biology'], education: 'M.Sc.' }],
        });
      }
      return Promise.resolve({
        organizations: [],
        selfOrganizationId: 'self-organization',
        courses: [{ id: 'course-1', title: 'College Biology', code: 'BIO-1' }],
        tutors: [],
      });
    });

    renderPage();
    await waitFor(() => expect(document.querySelector('#student-organizations option[value="Course Academy"]')).toBeInTheDocument());
    const courseSelect = screen.getByRole('combobox', { name: /Select Course/ });
    const tutorSelect = screen.getByRole('combobox', { name: /Select My Tutor/ });
    expect(courseSelect).toBeDisabled();
    expect(tutorSelect).toBeDisabled();
    expect(screen.getByText('Select category first.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search organizations'), { target: { value: 'Course Academy' } });
    fireEvent.change(screen.getByLabelText('Student Category'), { target: { value: 'COLLEGE' } });

    expect(await screen.findByRole('option', { name: 'College Biology · BIO-1' })).toBeInTheDocument();
    expect(courseSelect).toBeEnabled();
    fireEvent.change(courseSelect, { target: { value: 'course-1' } });

    expect(await screen.findByRole('option', { name: 'Asha Tutor · Biology' })).toBeInTheDocument();
    expect(tutorSelect).toBeEnabled();
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining('organizationId=organization-1'));
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining('category=COLLEGE'));
      expect(apiMock).toHaveBeenCalledWith(expect.stringContaining('courseId=course-1'));
    });
  });

  it('shows a clear empty state when the selected organization has no matching courses', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/super-admin/people/options') {
        return Promise.resolve({
          organizations: [{ id: 'organization-1', name: 'Course Academy', code: 'COURSE-ACADEMY' }],
          selfOrganizationId: 'self-organization',
          courses: [],
          tutors: [],
        });
      }
      return Promise.resolve({
        organizations: [],
        selfOrganizationId: 'self-organization',
        courses: [],
        tutors: [],
      });
    });

    renderPage();
    await waitFor(() => expect(document.querySelector('#student-organizations option[value="Course Academy"]')).toBeInTheDocument());
    fireEvent.change(await screen.findByPlaceholderText('Search organizations'), { target: { value: 'Course Academy' } });
    fireEvent.change(screen.getByLabelText('Student Category'), { target: { value: 'COLLEGE' } });

    expect(await screen.findByText('No courses available for this organization and category. Add courses to the organization first.')).toBeInTheDocument();
    expect(screen.getByText('Select course first.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Select My Tutor/ })).toBeDisabled();
  });
});
