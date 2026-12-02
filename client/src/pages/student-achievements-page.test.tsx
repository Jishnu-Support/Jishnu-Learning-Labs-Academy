import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { downloadCertificatePdf } from './certificate-pdf';
import { CertificateDetailPage, MyCertificatesPage } from './student-portal-pages';

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({ user: { id: 'student-1', role: 'STUDENT', name: 'Demo Student', studentId: 'STU-1' } }),
}));

vi.mock('./certificate-pdf', () => ({
  downloadCertificatePdf: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./certificate-artwork', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./certificate-artwork')>();
  return { ...actual, certificateArtworkDataUrl: vi.fn().mockResolvedValue('data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E') };
});

const sampleCertificate = {
  id: 'sample-certificate-1',
  certificateNo: 'SAMPLE-COURSE-1',
  verificationCode: 'not-for-verification',
  issuedAt: '2026-06-15T00:00:00.000Z',
  isSample: true,
  student: { name: 'Demo Student', studentProfile: { studentId: 'STU-1' } },
  course: { id: 'course-1', code: 'WEB101', title: 'Web Development Fundamentals' },
  organization: { name: 'Jishnu Learning Labs' },
  score: null,
};

function response(data: unknown) {
  return { ok: true, status: 200, json: async () => ({ data }) } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('My Achievement sample certificates', () => {
  it('lists a marked sample, opens its view, and exposes the sample download action without verification', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/student/achievements')) {
        return response({ certificateCount: 0, completedCourses: 1, passedAssessments: 0, certificates: [sampleCertificate] });
      }
      return response({ certificates: [sampleCertificate] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student/certificates']}>
          <Routes>
            <Route path="/student/certificates" element={<MyCertificatesPage />} />
            <Route path="/student/certificates/:certificateId" element={<CertificateDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('SAMPLE · NOT ISSUED')).toBeInTheDocument();
    expect(screen.getByText('Total Certificates').parentElement).toHaveTextContent('0');
    expect(screen.queryByRole('link', { name: 'Verify certificate' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download Sample Certificate' }));
    await waitFor(() => expect(downloadCertificatePdf).toHaveBeenCalledWith(sampleCertificate));

    fireEvent.click(screen.getByRole('link', { name: 'View' }));
    expect(await screen.findByRole('button', { name: 'Download Sample Certificate' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /sample course completion certificate/i })).toBeInTheDocument();
  });
});
