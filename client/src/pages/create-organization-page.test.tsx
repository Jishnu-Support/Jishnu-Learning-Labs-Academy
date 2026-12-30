import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreateOrganizationPage } from './create-organization-page';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'sa-1', role: 'SUPER_ADMIN', name: 'Super Admin', email: 'sa@jishnu.local', organizationId: null },
  }),
}));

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
      <MemoryRouter initialEntries={['/super-admin/organizations/create']}>
        <Routes>
          <Route path="/super-admin/organizations/create" element={<CreateOrganizationPage />} />
          <Route path="/super-admin/organizations" element={<p>Organizations list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => apiMock.mockReset());

describe('CreateOrganizationPage', () => {
  it('shows inline validation errors without sending incomplete data', async () => {
    apiMock.mockResolvedValue({ courses: [] });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByText('Enter the organization name')).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith('/super-admin/organizations', expect.anything());
  });

  it('creates an organization, confirms success, and returns to the list', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/super-admin/courses?status=PUBLISHED') {
        return Promise.resolve({ courses: [{ id: 'catalog-course-1', title: 'Tamil', learnerCategory: 'SCHOOL', plannedHours: 30, description: null }] });
      }
      return Promise.resolve({ organization: { id: 'organization-1' }, message: 'Organization created successfully' });
    });
    renderPage();
    fireEvent.change(screen.getByLabelText('Organization Name'), { target: { value: 'Demo Academy' } });
    fireEvent.change(screen.getByLabelText('Organization ID'), { target: { value: 'demo-academy' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'admin@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'SecurePass123' } });
    fireEvent.change(screen.getByLabelText('Description about the organization'), { target: { value: 'A learning organization' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Tamil/ }));
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Applied Leadership' } });
    fireEvent.change(screen.getByLabelText('Course category'), { target: { value: 'PROFESSIONAL' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add custom course to selection' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('dialog')).toHaveTextContent('Organization created successfully');
    expect(apiMock).toHaveBeenCalledWith('/super-admin/organizations', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        organizationName: 'Demo Academy',
        organizationId: 'DEMO-ACADEMY',
        password: 'SecurePass123',
        email: 'admin@example.test',
        description: 'A learning organization',
        offeredCourses: {
          catalogCourseIds: ['catalog-course-1'],
          customCourses: [{ name: 'Applied Leadership', category: 'PROFESSIONAL' }],
        },
      }),
    }));
    await waitFor(() => expect(screen.getByText('Organizations list')).toBeInTheDocument(), { timeout: 3000 });
  });

  it('shows a clear backend error for duplicate organization IDs', async () => {
    const ApiError = (await import('../lib/api')).ApiError;
    apiMock.mockImplementation((path: string) => {
      if (path === '/super-admin/courses?status=PUBLISHED') {
        return Promise.resolve({ courses: [{ id: 'catalog-course-1', title: 'Tamil', learnerCategory: 'SCHOOL', plannedHours: 30, description: null }] });
      }
      return Promise.reject(new ApiError('Organization ID is already in use', 409));
    });
    renderPage();
    fireEvent.change(screen.getByLabelText('Organization Name'), { target: { value: 'Demo Academy' } });
    fireEvent.change(screen.getByLabelText('Organization ID'), { target: { value: 'demo-academy' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'admin@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'SecurePass123' } });
    fireEvent.change(screen.getByLabelText('Description about the organization'), { target: { value: 'A learning organization' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Tamil/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Organization ID is already in use');
  });
});
