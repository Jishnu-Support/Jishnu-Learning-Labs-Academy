import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../auth/auth-context';
import { AdminStudentRegistrationPage, RegisterPage } from './register-page';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderRegistration(role: 'STUDENT' | 'TUTOR') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><RegisterPage role={role} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderAdminRegistration() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <AuthContext.Provider value={{
      user: {
        id: 'admin-1',
        organizationId: 'org-1',
        email: 'admin@example.test',
        name: 'Organization Admin',
        role: 'ORG_ADMIN',
        organization: { name: 'Example Academy', code: 'example-academy', isPlatformOwner: false },
      },
      loading: false,
      logout: async () => undefined,
    }}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter><AdminStudentRegistrationPage /></MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
}

function uploadRequiredDocuments(category: 'SCHOOL' | 'COLLEGE' | 'PROFESSIONAL') {
  const labels = category === 'SCHOOL'
    ? ['Aadhaar Card *', 'Student ID Card *']
    : category === 'COLLEGE'
      ? ['Aadhaar Card *', '10th Marksheet *', '12th Marksheet *', 'College ID Card *']
      : ['Aadhaar Card *', '10th Marksheet *', '12th Marksheet *', 'Degree Certificate *'];
  for (const [index, label] of labels.entries()) {
    fireEvent.change(screen.getByLabelText(label), {
      target: { files: [new File([`%PDF-1.4 test-${index}`], `${index}-document.pdf`, { type: 'application/pdf' })] },
    });
  }
}

function mockRegistrationApi(
  registerResponse: unknown = {
    data: {
      registrationAccessToken: 'registration-token',
      registration: {
        reference: 'registration-ref-1',
        studentId: 'STU-GENERATED-1',
        course: { id: 'course-html101', code: 'HTML101', title: 'HTML' },
        organization: { name: 'Jishnu Demo Academy', code: 'jll-demo' },
        paymentMethod: 'UPI',
        paymentStatus: 'PENDING',
        demoPaymentCompleted: true,
        transactionReference: 'DEMO-SIM-123',
        amount: 250,
        currency: 'INR',
        createdAt: '2026-11-23T00:00:00.000Z',
      },
    },
  },
  registrationOptions: { identityCollectionEnabled?: boolean; aadhaarEnabled?: boolean } = {},
  registrationStatus = 201,
) {
  const registerRequest = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/organizations/public')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { organizations: [], defaultOrganization: null } }),
      };
    }
    if (String(input).includes('/auth/registration-options') || String(input).includes('/auth/registration-courses')) {
      const requestedCategory = new URL(String(input), 'http://localhost').searchParams.get('category');
      const courses = [
        { id: 'course-html101', code: 'HTML101', title: 'HTML', category: 'Web Development', learnerCategory: 'PROFESSIONAL', registrationMonthlyFee: 250 },
        { id: 'course-math101', code: 'MATH101', title: 'Mathematics', category: 'Mathematics', learnerCategory: 'SCHOOL', registrationMonthlyFee: null },
        { id: 'course-python101', code: 'PY101', title: 'Python', category: 'Programming', learnerCategory: 'COLLEGE', registrationMonthlyFee: 500 },
      ].filter((course) => course.learnerCategory === requestedCategory);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            courses,
            currency: 'INR',
            identityCollectionEnabled: registrationOptions.identityCollectionEnabled ?? true,
            aadhaarEnabled: registrationOptions.aadhaarEnabled ?? true,
          },
        }),
      };
    }
    registerRequest(input, init);
    return { ok: registrationStatus < 400, status: registrationStatus, json: async () => registerResponse };
  }));
  return registerRequest;
}

async function fillValidStudentRegistration(completePayment = true, acceptTerms = true) {
  fireEvent.change(screen.getByLabelText('Student Name'), { target: { value: 'Sample Student' } });
  fireEvent.change(screen.getByLabelText('Contact'), { target: { value: '9876543210' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sample.registration@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'SamplePass!2026' } });
  fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'PROFESSIONAL' } });
  fireEvent.change(screen.getByLabelText('Passed Out Year'), { target: { value: '2021' } });
  fireEvent.change(screen.getByLabelText('Current Role'), { target: { value: 'EMPLOYEE' } });
  fireEvent.change(screen.getByLabelText('Organization Name'), { target: { value: 'Example Organization' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Male' }));
  uploadRequiredDocuments('PROFESSIONAL');
  await screen.findByRole('option', { name: /HTML/ });
  fireEvent.click(screen.getByRole('checkbox', { name: /consent to secure storage/i }));
  fireEvent.change(screen.getByLabelText('Select Course'), { target: { value: 'course-html101' } });
  if (completePayment) {
    fireEvent.click(screen.getByRole('button', { name: 'Complete Demo Payment' }));
    await screen.findByText('Payment completed successfully! (Demo simulation only.)');
  }
  if (acceptTerms) fireEvent.click(screen.getByRole('checkbox', { name: /agree to the terms/i }));
}

async function fillValidTutorRegistration() {
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Sample Tutor' } });
  fireEvent.change(screen.getByLabelText('Contact'), { target: { value: '9876543210' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sample.tutor@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'SamplePass!2026' } });
  fireEvent.change(screen.getByLabelText('Mother’s Name'), { target: { value: 'Sample Mother' } });
  fireEvent.change(screen.getByLabelText('Father’s Name'), { target: { value: 'Sample Father' } });
  fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'PROFESSIONAL' } });
  await screen.findByRole('option', { name: /HTML/ });
  fireEvent.change(screen.getByLabelText('Select Course'), { target: { value: 'course-html101' } });
  fireEvent.change(screen.getByLabelText('Transaction / Reference number'), { target: { value: 'TX-TUTOR-REG' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /submitted payment details for verification/i }));
  fireEvent.click(screen.getByRole('checkbox', { name: /agree to the terms/i }));
}

describe('registration forms', () => {
  it.each([
    'STUDENT',
    'TUTOR',
  ] as const)('shows the shared applicant fields for %s', (role) => {
    renderRegistration(role);
    expect(screen.getByLabelText(role === 'STUDENT' ? 'Student Name' : 'Full name')).toBeInTheDocument();
    expect(screen.getByLabelText('Contact')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    if (role === 'TUTOR') {
      expect(screen.getByLabelText('Mother’s Name')).toBeInTheDocument();
      expect(screen.getByLabelText('Father’s Name')).toBeInTheDocument();
    } else {
      expect(screen.queryByLabelText('Mother’s Name')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Father’s Name')).not.toBeInTheDocument();
    }
    expect(screen.getByLabelText('Aadhaar Number (optional)')).toBeInTheDocument();
    expect(screen.getByLabelText('APAAR Card (ABC ID) (optional)')).toBeInTheDocument();
    expect(screen.getByLabelText('Aadhaar Number (optional)')).toHaveAttribute('type', 'password');
    if (role === 'STUDENT') {
      expect(screen.queryByLabelText('Organization Code')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Student ID')).not.toBeInTheDocument();
    } else {
      expect(screen.queryByLabelText('Organization Code')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Tutor ID')).not.toBeInTheDocument();
    }
    if (role === 'STUDENT') expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByLabelText('I am a')).toBeInTheDocument();
    expect(screen.getByLabelText('Select Course')).toBeInTheDocument();
    expect(screen.getByLabelText('Select Course')).toBeDisabled();
  });

  it('does not ask students for organization or student IDs and makes government IDs optional', () => {
    renderRegistration('STUDENT');

    expect(screen.queryByLabelText('Organization Code')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Student ID')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Aadhaar Number (optional)')).toBeInTheDocument();
    expect(screen.getByLabelText('APAAR Card (ABC ID) (optional)')).toBeInTheDocument();
  });

  it('shows inline errors for malformed Aadhaar and APAAR values', async () => {
    renderRegistration('STUDENT');
    fireEvent.change(screen.getByLabelText('Aadhaar Number (optional)'), { target: { value: '12345678901' } });
    fireEvent.change(screen.getByLabelText('APAAR Card (ABC ID) (optional)'), { target: { value: '12345abc9012' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /agree to the terms/i }));
    const form = screen.getByRole('button', { name: 'Submit registration' }).closest('form');
    expect(form).toBeInTheDocument();
    if (form) fireEvent.submit(form);

    expect(await screen.findByText('Enter a valid 12-digit Aadhaar number')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid 12-digit APAAR ID')).toBeInTheDocument();
  });

  it('loads real course options and submits normalized identity and selected-course values', async () => {
    const registerRequest = mockRegistrationApi();
    renderRegistration('STUDENT');
    fireEvent.change(screen.getByLabelText('Student Name'), { target: { value: 'Sample Student' } });
    fireEvent.change(screen.getByLabelText('Contact'), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sample.registration@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'SamplePass!2026' } });
    fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'PROFESSIONAL' } });
    fireEvent.change(screen.getByLabelText('Passed Out Year'), { target: { value: '2021' } });
    fireEvent.change(screen.getByLabelText('Current Role'), { target: { value: 'EMPLOYEE' } });
    fireEvent.change(screen.getByLabelText('Organization Name'), { target: { value: 'Example Organization' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Male' }));
    uploadRequiredDocuments('PROFESSIONAL');
    await screen.findByRole('option', { name: /HTML/ });
    expect(screen.queryByRole('option', { name: /Mathematics/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Aadhaar Number (optional)'), { target: { value: '2000-0000-0009' } });
    fireEvent.change(screen.getByLabelText('APAAR Card (ABC ID) (optional)'), { target: { value: '9876 5432 1098' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /consent to secure storage/i }));
    fireEvent.change(screen.getByLabelText('Select Course'), { target: { value: 'course-html101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Complete Demo Payment' }));
    await screen.findByText('Payment completed successfully! (Demo simulation only.)');
    fireEvent.click(screen.getByRole('checkbox', { name: /agree to the terms/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit registration' }));

    await waitFor(() => expect(registerRequest).toHaveBeenCalledOnce());
    const submittedForm = registerRequest.mock.calls[0]?.[1]?.body as FormData;
    expect(submittedForm.get('aadhaarNumber')).toBe('200000000009');
    expect(submittedForm.get('apaarId')).toBe('987654321098');
    expect(submittedForm.get('interestedCourseId')).toBe('course-html101');
    expect(submittedForm.get('learnerCategory')).toBe('PROFESSIONAL');
    expect(submittedForm.get('organizationCode')).toBeNull();
    expect(submittedForm.get('studentId')).toBeNull();
    expect(submittedForm.get('transactionReference')).toMatch(/^DEMO-SIM-/);
    expect(submittedForm.get('reportedPaid')).toBe('true');
    expect(await screen.findByText('Registration Submitted Successfully!')).toBeInTheDocument();
    expect(screen.getByText('STU-GENERATED-1')).toBeInTheDocument();
  });

  it('lets applicants select published courses and explains when a course fee is missing', async () => {
    mockRegistrationApi();
    renderRegistration('TUTOR');
    fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'SCHOOL' } });
    await screen.findByRole('option', { name: /Mathematics/ });
    fireEvent.change(screen.getByLabelText('Select Course'), { target: { value: 'course-math101' } });

    expect(screen.getByLabelText('Select Course')).toHaveValue('course-math101');
    expect(screen.getByLabelText('Course fee')).toHaveValue('Not configured');
    expect(screen.getByText(/no registration fee configured/i)).toBeInTheDocument();
  });

  it('filters courses by category and clears the old course when category changes', async () => {
    mockRegistrationApi();
    renderRegistration('STUDENT');
    const category = screen.getByLabelText('I am a');
    const course = screen.getByLabelText('Select Course');
    expect(course).toBeDisabled();

    fireEvent.change(category, { target: { value: 'SCHOOL' } });
    await screen.findByRole('option', { name: /Mathematics/ });
    expect(screen.queryByRole('option', { name: /HTML/ })).not.toBeInTheDocument();
    fireEvent.change(course, { target: { value: 'course-math101' } });
    expect(course).toHaveValue('course-math101');

    fireEvent.change(category, { target: { value: 'PROFESSIONAL' } });
    await screen.findByRole('option', { name: /HTML/ });
    expect(course).toHaveValue('');
    expect(screen.queryByRole('option', { name: /Mathematics/ })).not.toBeInTheDocument();
  });

  it('shows only category-specific fields and clears uploaded files when the category changes', async () => {
    mockRegistrationApi();
    renderRegistration('STUDENT');
    fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'SCHOOL' } });
    expect(await screen.findByLabelText('Student ID Card *')).toBeInTheDocument();
    expect(screen.queryByLabelText('10th Marksheet *')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Successfully Completed Course Certificate (optional)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('College Name')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Male' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Aadhaar Card *'), {
      target: { files: [new File(['%PDF-1.4'], 'aadhaar.pdf', { type: 'application/pdf' })] },
    });
    expect(screen.getByText('aadhaar.pdf')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'COLLEGE' } });
    expect(await screen.findByLabelText('College Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Register Number')).toBeInTheDocument();
    expect(screen.getByLabelText('Pursuing Year')).toBeInTheDocument();
    expect(screen.queryByLabelText('Student ID Card *')).not.toBeInTheDocument();
    expect(screen.queryByText('aadhaar.pdf')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'PROFESSIONAL' } });
    expect(await screen.findByLabelText('Passed Out Year')).toBeInTheDocument();
    expect(screen.getByLabelText('Current Role')).toBeInTheDocument();
    expect(screen.queryByLabelText('Organization Name')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Current Role'), { target: { value: 'EMPLOYEE' } });
    expect(screen.getByLabelText('Organization Name')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Current Role'), { target: { value: 'HOMEMAKER' } });
    expect(screen.queryByLabelText('Organization Name')).not.toBeInTheDocument();
  });

  it('registers a student from the Org Admin portal and displays the generated one-time password', async () => {
    const registerRequest = mockRegistrationApi({
      data: {
        student: { id: 'student-1', name: 'Admin Registered Student', email: 'admin.student@example.test', status: 'PENDING', studentId: 'STU-1' },
        temporaryPassword: 'one-time-temp-password',
        registration: { reference: 'reg-1', paymentStatus: 'PENDING', amount: 250, currency: 'INR' },
      },
    });
    renderAdminRegistration();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Student Name'), { target: { value: 'Admin Registered Student' } });
    fireEvent.change(screen.getByLabelText('Contact'), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'admin.student@example.test' } });
    fireEvent.change(screen.getByLabelText('Mother’s Name'), { target: { value: 'Sample Mother' } });
    fireEvent.change(screen.getByLabelText('Father’s Name'), { target: { value: 'Sample Father' } });
    fireEvent.change(screen.getByLabelText('I am a'), { target: { value: 'COLLEGE' } });
    await screen.findByRole('option', { name: /Python/ });
    fireEvent.change(screen.getByLabelText('College Name'), { target: { value: 'Example College' } });
    fireEvent.change(screen.getByLabelText('Register Number'), { target: { value: 'REG-1001' } });
    fireEvent.change(screen.getByLabelText('Pursuing Year'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Female' }));
    fireEvent.change(screen.getByLabelText('Select Course'), { target: { value: 'course-python101' } });
    uploadRequiredDocuments('COLLEGE');
    fireEvent.click(screen.getByRole('checkbox', { name: /consent to secure storage/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete Demo Payment' }));
    await screen.findByText('Payment completed successfully! (Demo simulation only.)');
    fireEvent.click(screen.getByRole('checkbox', { name: /agree to the terms/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Register Student' }));

    expect(await screen.findByText('one-time-temp-password')).toBeInTheDocument();
    expect(screen.getByText('STU-1')).toBeInTheDocument();
    const [path, init] = registerRequest.mock.calls[0] ?? [];
    expect(String(path)).toContain('/students/register');
    const submittedForm = init?.body as FormData;
    expect(submittedForm.get('organizationCode')).toBeNull();
    expect(submittedForm.get('password')).toBeNull();
    expect(submittedForm.get('collegeName')).toBe('Example College');
    expect(submittedForm.get('registerNumber')).toBe('REG-1001');
    expect(submittedForm.get('collegeTenthMarksheet')).toBeInstanceOf(File);
    expect(submittedForm.get('collegeTwelfthMarksheet')).toBeInstanceOf(File);
    expect(screen.getByText(/must change it at first login/i)).toBeInTheDocument();
  });

  it('submits Tutor registration when optional identity collection is disabled and confirms success', async () => {
    const registerRequest = mockRegistrationApi(
      { data: { user: { id: 'tutor-user-1' }, message: 'Tutor registration submitted.' } },
      { identityCollectionEnabled: false, aadhaarEnabled: false },
    );
    renderRegistration('TUTOR');
    await fillValidTutorRegistration();

    const submit = screen.getByRole('button', { name: 'Submit registration' });
    expect(submit).toBeEnabled();
    const form = submit.closest('form');
    expect(form).toBeInTheDocument();
    if (form) {
      fireEvent.submit(form);
      fireEvent.submit(form);
    }

    expect(await screen.findByText('Registration form submitted successfully! Your tutor registration has been received.')).toBeInTheDocument();
    expect(registerRequest).toHaveBeenCalledOnce();
    const submittedForm = registerRequest.mock.calls[0]?.[1]?.body as FormData;
    expect(submittedForm.get('tutorId')).toBeNull();
    expect(submittedForm.get('interestedCourseId')).toBe('course-html101');
  });

  it('shows Tutor registration errors and preserves entered values when the server rejects submission', async () => {
    mockRegistrationApi(
      { error: { message: 'Email or Tutor ID is already registered in this organization' } },
      {},
      409,
    );
    renderRegistration('TUTOR');
    await fillValidTutorRegistration();
    fireEvent.click(screen.getByRole('button', { name: 'Submit registration' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or Tutor ID is already registered in this organization');
    expect(screen.getByLabelText('Full name')).toHaveValue('Sample Tutor');
    expect(screen.getByRole('button', { name: 'Submit registration' })).toBeEnabled();
  });

  it('requires a completed demo payment and Terms & Conditions before submission', async () => {
    mockRegistrationApi();
    renderRegistration('STUDENT');
    await fillValidStudentRegistration(false, false);
    const submit = screen.getByRole('button', { name: 'Submit registration' });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Complete Demo Payment' }));
    await screen.findByText('Payment completed successfully! (Demo simulation only.)');
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /agree to the terms/i }));
    expect(submit).toBeEnabled();
    expect(screen.getByLabelText('Payment method')).toHaveValue('UPI');
    expect(screen.getByText(/^Demo transaction\/reference:/)).toBeInTheDocument();
  });

  it('shows a clearly marked nonfunctional UPI sample QR and avoids collecting card details', () => {
    renderRegistration('TUTOR');
    expect(screen.getByRole('img', { name: 'Sample UPI QR code demo only' })).toHaveAttribute('src', '/registration/sample-upi-qr.svg');
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'CREDIT_CARD' } });
    expect(screen.getByText(/never enter a full card number, expiry, or CVV/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/card number/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'NET_BANKING' } });
    expect(screen.getByText(/no bank gateway or supported-bank list is configured/i)).toBeInTheDocument();
  });

  it('shows an uploaded receipt filename and allows removing the optional receipt', () => {
    renderRegistration('STUDENT');
    const receiptInput = screen.getByLabelText('Receipt upload (optional)');
    const receipt = new File(['sample receipt'], 'receipt.pdf', { type: 'application/pdf' });

    fireEvent.change(receiptInput, { target: { files: [receipt] } });

    expect(screen.getByText('receipt.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove receipt' }));
    expect(screen.queryByText('receipt.pdf')).not.toBeInTheDocument();
  });
});
