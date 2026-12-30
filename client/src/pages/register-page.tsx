import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';
import type { Role } from '../types';

function isValidAadhaar(value: string) {
  const multiplication = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
    [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
    [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
  ];
  const permutation = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
    [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
    [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
  ];
  let checksum = 0;
  for (let index = 0; index < value.length; index += 1) {
    const digit = Number(value[value.length - 1 - index]);
    const permutedDigit = permutation[index % 8]?.[digit];
    if (permutedDigit === undefined) return false;
    const transformedDigit = multiplication[checksum]?.[permutedDigit];
    if (transformedDigit === undefined) return false;
    checksum = transformedDigit;
  }
  return checksum === 0;
}

const aadhaarSchema = z.string()
  .regex(/^[2-9]\d{11}$/, 'Enter a valid 12-digit Aadhaar number')
  .refine(isValidAadhaar, 'Aadhaar checksum is invalid');

const schema = z.object({
  organizationId: z.string().trim().optional(),
  organizationCode: z.string().trim().optional(),
  referralCode: z.string().trim().optional(),
  inviteToken: z.string().trim().optional(),
  studentId: z.string().trim().optional(),
  tutorId: z.string().trim().optional(),
  name: z.string().trim().min(2, 'Enter your full name').max(120),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
  email: z.string().trim().email('Enter a valid email address').max(254),
  fatherName: z.string().trim().max(120).optional(),
  motherName: z.string().trim().max(120).optional(),
  aadhaarNumber: z.union([z.literal(''), aadhaarSchema]).optional(),
  apaarId: z.union([z.literal(''), z.string().regex(/^\d{12}$/, 'Enter a valid 12-digit APAAR ID')]).optional(),
  learnerCategory: z.enum(['SCHOOL', 'COLLEGE', 'PROFESSIONAL'], { message: 'Choose your learner category' }),
  gender: z.enum(['MALE', 'FEMALE']).optional(),
  registerNumber: z.string().trim().optional(),
  collegeName: z.string().trim().optional(),
  pursuingYear: z.enum(['1', '2', '3', '4', '5', '6']).optional(),
  passedOutYear: z.string().optional(),
  professionalRole: z.enum(['EMPLOYEE', 'ENTREPRENEUR', 'HOMEMAKER']).optional(),
  organizationName: z.string().trim().optional(),
  interestedCourseId: z.string().min(1, 'Choose an interested course'),
  paymentMethod: z.enum(['UPI', 'CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'NET_BANKING'], { message: 'Choose a payment method' }),
  transactionReference: z.string().trim().min(1, 'Enter the transaction or reference number').max(120, 'Use 120 characters or fewer'),
  reportedPaid: z.boolean().refine((value) => value, 'Confirm that you submitted payment details for verification'),
  piiConsent: z.boolean(),
  termsAccepted: z.boolean().refine((value) => value, 'Accept the Terms & Conditions to continue'),
  password: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;
const learnerCategories = ['SCHOOL', 'COLLEGE', 'PROFESSIONAL'] as const;
type LearnerCategory = typeof learnerCategories[number];
const learnerCategoryLabels: Record<LearnerCategory, string> = {
  SCHOOL: 'School Student',
  COLLEGE: 'College Student',
  PROFESSIONAL: 'Professional',
};
type Props = {
  role: Extract<Role, 'STUDENT' | 'TUTOR'>;
  mode?: 'public' | 'admin' | 'tutor';
  organizationCode?: string | null;
};
type RegistrationDocumentField =
  | 'aadhaarCard'
  | 'schoolTenthMarksheet'
  | 'schoolCourseCertificate'
  | 'schoolStudentIdCard'
  | 'collegeTenthMarksheet'
  | 'collegeTwelfthMarksheet'
  | 'collegeIdCard'
  | 'professionalTenthCertificate'
  | 'professionalTwelfthCertificate'
  | 'professionalDegreeCertificate';
type RegistrationDocument = { field: RegistrationDocumentField; label: string; required: boolean };
type AdminRegistrationConfirmation = {
  student: { id: string; name: string; email: string; status: string; studentId: string };
  temporaryPassword: string;
  registration: { reference: string; paymentStatus: string; amount: number; currency: string };
};
type RegistrationOptions = {
  courses: Array<{
    id: string;
    code: string;
    title: string;
    category: string;
    learnerCategory: LearnerCategory;
    registrationMonthlyFee: number | null;
    organizationName?: string;
    currency?: string;
  }>;
  currency?: string;
  identityCollectionEnabled: boolean;
  aadhaarEnabled: boolean;
  customFields?: Array<{
    id: string;
    key: string;
    label: string;
    description: string;
    placeholder: string;
    type: 'SHORT_TEXT' | 'LONG_TEXT' | 'EMAIL' | 'PHONE' | 'NUMBER' | 'DROPDOWN' | 'RADIO' | 'CHECKBOX' | 'DATE' | 'FILE_UPLOAD';
    options: string[];
    required: boolean;
    enabled: boolean;
  }>;
};
type RegistrationConfirmation = {
  reference: string;
  studentId: string;
  course: { id: string; code: string; title: string };
  organization: { name: string; code: string | null };
  paymentMethod: FormValues['paymentMethod'];
  paymentStatus: 'PENDING' | 'PAID' | 'REFUNDED';
  demoPaymentCompleted: boolean;
  transactionReference: string | null;
  amount: number;
  currency: string;
  createdAt: string;
};

const roleDetails = {
  STUDENT: { title: 'Student', endpoint: '/auth/students/register', login: '/student/login' },
  TUTOR: { title: 'Tutor', endpoint: '/auth/tutors/register', login: '/tutor/login' },
} as const;

const registrationDocumentsByCategory: Record<LearnerCategory, RegistrationDocument[]> = {
  SCHOOL: [
    { field: 'aadhaarCard', label: 'Aadhaar Card', required: true },
    { field: 'schoolStudentIdCard', label: 'Student ID Card', required: true },
  ],
  COLLEGE: [
    { field: 'aadhaarCard', label: 'Aadhaar Card', required: true },
    { field: 'collegeTenthMarksheet', label: '10th Marksheet', required: true },
    { field: 'collegeTwelfthMarksheet', label: '12th Marksheet', required: true },
    { field: 'collegeIdCard', label: 'College ID Card', required: true },
  ],
  PROFESSIONAL: [
    { field: 'aadhaarCard', label: 'Aadhaar Card', required: true },
    { field: 'professionalTenthCertificate', label: '10th Marksheet', required: true },
    { field: 'professionalTwelfthCertificate', label: '12th Marksheet', required: true },
    { field: 'professionalDegreeCertificate', label: 'Degree Certificate', required: true },
  ],
};

const professionalRoleLabels = {
  EMPLOYEE: 'Working as an Employee',
  ENTREPRENEUR: 'Entrepreneur',
  HOMEMAKER: 'Homemaker',
} as const;

export function RegisterPage({ role, mode = 'public', organizationCode }: Props) {
  const details = roleDetails[role];
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteTokenParam = searchParams.get('invite') ?? '';
  const referralParam = searchParams.get('ref') ?? '';
  const isStudentRegistration = role === 'STUDENT';
  const isAdminRegistration = isStudentRegistration && (mode === 'admin' || mode === 'tutor');
  const isTutorAssistedStudent = isStudentRegistration && mode === 'tutor';
  const backTo = isTutorAssistedStudent ? '/tutor/students' : isAdminRegistration ? '/org-admin/students' : details.login;
  const goBack = () => navigate(backTo, { replace: true });
  const [tutorSignupMode, setTutorSignupMode] = useState<'individual' | 'course'>(
    role === 'TUTOR' && mode === 'public' && searchParams.get('mode') === 'individual' ? 'individual' : 'course',
  );
  const [individualTutorDone, setIndividualTutorDone] = useState<{ email: string; linkedOrgName?: string; linkStatus?: string } | null>(null);
  const [individualTutorDraft, setIndividualTutorDraft] = useState({
    name: '',
    phone: '',
    email: '',
    password: '',
    qualification: '',
    subjects: '',
    organizationId: '',
    organizationCode: '',
  });
  const [individualTutorDocs, setIndividualTutorDocs] = useState<{ aadhaar?: File; marksheet?: File }>({});
  const [individualTutorError, setIndividualTutorError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [registrationConfirmation, setRegistrationConfirmation] = useState<RegistrationConfirmation | null>(null);
  const [adminConfirmation, setAdminConfirmation] = useState<AdminRegistrationConfirmation | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const submissionLock = useRef(false);
  const paymentLock = useRef(false);
  const paymentTimer = useRef<number | null>(null);
  const [demoPaymentState, setDemoPaymentState] = useState<'idle' | 'processing' | 'completed'>('idle');
  const form = useForm<FormValues>({
    resolver: zodResolver(schema.superRefine((values, context) => {
      if (!isAdminRegistration && (!values.password || values.password.length < 8 || values.password.length > 128)) {
        context.addIssue({ code: 'custom', path: ['password'], message: 'Use a password between 8 and 128 characters' });
      }
      if ((values.aadhaarNumber || values.apaarId) && !values.piiConsent) {
        context.addIssue({ code: 'custom', path: ['piiConsent'], message: 'Consent is required before saving identification numbers' });
      }
      if (!isStudentRegistration || mode !== 'public') {
        if (!values.fatherName?.trim() || values.fatherName.trim().length < 2) {
          context.addIssue({ code: 'custom', path: ['fatherName'], message: 'Enter your father’s name' });
        }
        if (!values.motherName?.trim() || values.motherName.trim().length < 2) {
          context.addIssue({ code: 'custom', path: ['motherName'], message: 'Enter your mother’s name' });
        }
      }
      if (isStudentRegistration) {
        if (!values.gender) context.addIssue({ code: 'custom', path: ['gender'], message: 'Choose your gender' });
        if (values.learnerCategory === 'COLLEGE') {
          if (!values.registerNumber?.trim()) context.addIssue({ code: 'custom', path: ['registerNumber'], message: 'Enter your college register number' });
          if (!values.collegeName?.trim()) context.addIssue({ code: 'custom', path: ['collegeName'], message: 'Enter your college name' });
          if (!values.pursuingYear) context.addIssue({ code: 'custom', path: ['pursuingYear'], message: 'Choose your pursuing year' });
        }
        if (values.learnerCategory === 'PROFESSIONAL') {
          if (!values.passedOutYear || !/^\d{4}$/.test(values.passedOutYear) ||
            Number(values.passedOutYear) < 1950 || Number(values.passedOutYear) > new Date().getFullYear() + 1) {
            context.addIssue({ code: 'custom', path: ['passedOutYear'], message: 'Enter a valid passed out year' });
          }
          if (!values.professionalRole) context.addIssue({ code: 'custom', path: ['professionalRole'], message: 'Choose your current role' });
          if ((values.professionalRole === 'EMPLOYEE' || values.professionalRole === 'ENTREPRENEUR') && !values.organizationName?.trim()) {
            context.addIssue({ code: 'custom', path: ['organizationName'], message: 'Enter your organization name' });
          }
        }
        if (!values.piiConsent) {
          context.addIssue({ code: 'custom', path: ['piiConsent'], message: 'Consent is required to store registration documents securely' });
        }
      }
    })),
    defaultValues: {
      organizationId: '',
      organizationCode: '',
      referralCode: referralParam,
      inviteToken: inviteTokenParam,
      studentId: '',
      tutorId: '',
      name: '',
      phone: '',
      email: '',
      fatherName: '',
      motherName: '',
      aadhaarNumber: '',
      apaarId: '',
      learnerCategory: undefined,
      gender: undefined,
      registerNumber: '',
      collegeName: '',
      pursuingYear: undefined,
      passedOutYear: '',
      professionalRole: undefined,
      organizationName: '',
      interestedCourseId: '',
      paymentMethod: 'UPI',
      transactionReference: '',
      reportedPaid: false,
      piiConsent: false,
      termsAccepted: false,
      password: '',
    },
  });
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState('');
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const [resume, setResume] = useState<File | null>(null);
  const [resumeError, setResumeError] = useState('');
  const resumeInputRef = useRef<HTMLInputElement>(null);
  const [registrationDocuments, setRegistrationDocuments] = useState<Partial<Record<RegistrationDocumentField, File>>>({});
  const [documentError, setDocumentError] = useState('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, unknown>>({});
  const customFieldFiles = useRef<Record<string, File>>({});
  const documentInputRefs = useRef<Partial<Record<RegistrationDocumentField, HTMLInputElement | null>>>({});
  const publicOrganizations = useQuery({
    queryKey: ['public-organizations'],
    queryFn: () => api<{
      organizations: Array<{ id: string; name: string; code: string | null; isDefault: boolean }>;
      defaultOrganization: { id: string; name: string; code: string | null } | null;
    }>('/organizations/public'),
    enabled: mode === 'public',
    retry: false,
  });
  const inviteDetails = useQuery({
    queryKey: ['registration-invite', inviteTokenParam],
    queryFn: () => api<{
      invite: {
        targetRole: 'STUDENT' | 'TUTOR';
        organization: { id: string; name: string; code: string | null };
        tutor: { id: string; tutorId: string; name: string; referralCode: string | null } | null;
      };
    }>(`/auth/invites/${encodeURIComponent(inviteTokenParam)}`),
    enabled: mode === 'public' && Boolean(inviteTokenParam),
    retry: false,
  });
  const individualTutorMutation = useMutation({
    mutationFn: () => api<{
      user: { id: string; email: string; name: string };
      link: { status: string; organization: { name: string } } | null;
    }>('/auth/tutors/individual', {
      method: 'POST',
      body: JSON.stringify({
        name: individualTutorDraft.name,
        phone: individualTutorDraft.phone,
        email: individualTutorDraft.email,
        password: individualTutorDraft.password,
        qualification: individualTutorDraft.qualification || undefined,
        ...(inviteTokenParam
          ? { inviteToken: inviteTokenParam }
          : individualTutorDraft.organizationCode
            ? { organizationCode: individualTutorDraft.organizationCode }
            : individualTutorDraft.organizationId
              ? { organizationId: individualTutorDraft.organizationId }
              : {}),
      }),
    }),
    onSuccess: (data) => {
      setIndividualTutorError('');
      setIndividualTutorDone({
        email: data.user.email,
        linkedOrgName: data.link?.organization.name,
        linkStatus: data.link?.status,
      });
    },
    onError: (error) => {
      setIndividualTutorError(error instanceof ApiError ? error.message : 'Individual tutor registration failed.');
    },
  });
  const learnerCategory = form.watch('learnerCategory');
  const selectedCourseId = form.watch('interestedCourseId');
  const paymentMethod = form.watch('paymentMethod');
  const options = useQuery({
    queryKey: ['registration-options', role, mode, organizationCode, learnerCategory],
    queryFn: () => {
      const query = isAdminRegistration
        ? new URLSearchParams({ organizationCode: organizationCode ?? '', category: learnerCategory ?? '' })
        : new URLSearchParams({ category: learnerCategory ?? '' });
      return api<RegistrationOptions>(`${isAdminRegistration ? '/auth/registration-options' : '/auth/registration-courses'}?${query}`);
    },
    enabled: Boolean(learnerCategory) && (!isAdminRegistration || Boolean(organizationCode)),
    retry: false,
  });
  const selectedCourse = options.data?.courses.find(({ id }) => id === selectedCourseId);
  const selectedCourseHasRegistrationFee = Boolean(
    selectedCourse && selectedCourse.registrationMonthlyFee !== null && selectedCourse.registrationMonthlyFee > 0,
  );
  const identityUnavailable = isStudentRegistration && Boolean(options.data
    && (!options.data.identityCollectionEnabled || !options.data.aadhaarEnabled));
  const categoryDocuments = isStudentRegistration && learnerCategory ? registrationDocumentsByCategory[learnerCategory] : [];
  const studentNameLabel = learnerCategory === 'PROFESSIONAL' ? 'Full Name' : 'Student Name';
  const selectedCourseUnavailable = Boolean(selectedCourse
    && !selectedCourseHasRegistrationFee
    && !(isStudentRegistration && import.meta.env.MODE !== 'production'));
  const previousCourseId = useRef('');
  function changeLearnerCategory(value: string) {
    const category = learnerCategories.find((item) => item === value);
    if (!category) return;
    form.setValue('learnerCategory', category, { shouldDirty: true, shouldValidate: true });
    form.setValue('interestedCourseId', '', { shouldDirty: true, shouldValidate: true });
    form.setValue('paymentMethod', 'UPI');
    form.setValue('transactionReference', '');
    form.setValue('reportedPaid', false);
    if (isStudentRegistration) {
      form.setValue('gender', undefined);
      form.setValue('registerNumber', '');
      form.setValue('collegeName', '');
      form.setValue('pursuingYear', undefined);
      form.setValue('passedOutYear', '');
      form.setValue('professionalRole', undefined);
      form.setValue('organizationName', '');
      setRegistrationDocuments({});
      setDocumentError('');
      setCustomFieldValues({});
      customFieldFiles.current = {};
      Object.values(documentInputRefs.current).forEach((input) => {
        if (input) input.value = '';
      });
    }
    setReceipt(null);
    setReceiptPreviewUrl(null);
    setReceiptError('');
    setDemoPaymentState('idle');
    if (receiptInputRef.current) receiptInputRef.current.value = '';
  }
  useEffect(() => {
    if (previousCourseId.current !== selectedCourseId) {
      form.setValue('paymentMethod', 'UPI');
      form.setValue('transactionReference', '');
      form.setValue('reportedPaid', false);
      setReceipt(null);
      setReceiptPreviewUrl(null);
      setReceiptError('');
      setDemoPaymentState('idle');
      if (receiptInputRef.current) receiptInputRef.current.value = '';
    }
    previousCourseId.current = selectedCourseId;
  }, [selectedCourseId, form]);
  const previousPaymentMethod = useRef(paymentMethod);
  useEffect(() => {
    if (previousPaymentMethod.current !== paymentMethod) {
      form.setValue('transactionReference', '');
      form.setValue('reportedPaid', false);
      setDemoPaymentState('idle');
    }
    previousPaymentMethod.current = paymentMethod;
  }, [paymentMethod, form]);
  useEffect(() => () => {
    if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
  }, [receiptPreviewUrl]);
  useEffect(() => () => {
    if (paymentTimer.current) window.clearTimeout(paymentTimer.current);
  }, []);

  function completeDemoPayment() {
    if (!selectedCourse || paymentLock.current || selectedCourseUnavailable) return;
    paymentLock.current = true;
    setDemoPaymentState('processing');
    paymentTimer.current = window.setTimeout(() => {
      const transactionReference = `DEMO-SIM-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      form.setValue('transactionReference', transactionReference, { shouldDirty: true, shouldValidate: true });
      form.setValue('reportedPaid', true, { shouldDirty: true, shouldValidate: true });
      setDemoPaymentState('completed');
      paymentLock.current = false;
      paymentTimer.current = null;
    }, 650);
  }

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const body = new FormData();
      const fields = {
        name: values.name,
        email: values.email,
        phone: values.phone,
        ...(!isAdminRegistration ? { password: values.password } : {}),
        fatherName: values.fatherName,
        motherName: values.motherName,
        aadhaarNumber: values.aadhaarNumber || undefined,
        apaarId: values.apaarId || undefined,
        learnerCategory: values.learnerCategory,
        ...(isStudentRegistration ? {
          organizationId: values.organizationId || undefined,
          organizationCode: values.organizationCode || undefined,
          referralCode: values.referralCode || undefined,
          inviteToken: values.inviteToken || inviteTokenParam || undefined,
          gender: values.gender,
          registerNumber: values.registerNumber,
          collegeName: values.collegeName,
          pursuingYear: values.pursuingYear,
          passedOutYear: values.passedOutYear || undefined,
          professionalRole: values.professionalRole,
          organizationName: values.professionalRole === 'EMPLOYEE' ? values.organizationName : undefined,
        } : {}),
        interestedCourseId: values.interestedCourseId,
        piiConsent: values.piiConsent,
        termsAccepted: values.termsAccepted,
        paymentMethod: values.paymentMethod,
        transactionReference: values.transactionReference,
        reportedPaid: values.reportedPaid,
      };
      for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined) body.append(key, String(value));
      }
      if (Object.keys(customFieldValues).length) {
        body.append('customFieldValues', JSON.stringify(customFieldValues));
      }
      for (const [key, file] of Object.entries(customFieldFiles.current)) {
        body.append(`custom_${key}`, file);
      }
      if (receipt) body.append('receipt', receipt);
      if (resume) body.append('resume', resume);
      if (isStudentRegistration) {
        for (const [field, file] of Object.entries(registrationDocuments)) {
          if (file) body.append(field, file);
        }
      }
      const endpoint = isTutorAssistedStudent ? '/auth/tutors/students/register' : isAdminRegistration ? '/students/register' : details.endpoint;
      const result = await api<{
        registrationAccessToken?: string;
        registration?: RegistrationConfirmation;
        student?: AdminRegistrationConfirmation['student'];
        temporaryPassword?: string;
      }>(endpoint, { method: 'POST', body });
      if (isStudentRegistration && !isAdminRegistration && !result.registrationAccessToken) {
        throw new Error('Registration status access could not be created. Please contact your organization.');
      }
      return result;
    },
    onSuccess: (result) => {
      if (isAdminRegistration && result.student && result.temporaryPassword && result.registration) {
        setAdminConfirmation({
          student: result.student,
          temporaryPassword: result.temporaryPassword,
          registration: result.registration,
        });
      } else if (role === 'STUDENT' && result.registrationAccessToken) {
        sessionStorage.setItem('student-registration-access-token', result.registrationAccessToken);
        setRegistrationConfirmation(result.registration ?? null);
      }
      setSubmitted(true);
    },
    onSettled: () => {
      submissionLock.current = false;
    },
  });
  if (submitted) {
    return (
      <section className="narrow-card card registration-card">
        <p className="eyebrow">{details.title.toUpperCase()} REGISTRATION</p>
        <PageHeader title={isStudentRegistration ? 'Registration submitted' : 'Registration received'} backTo={backTo} onBack={goBack} breadcrumbs={['Register', 'Confirmation']} />
        {isAdminRegistration ? (
          <>
            <p className="notice notice-success" role="status">You have successfully registered the student.</p>
            <p className="notice notice-info" role="note">The account is pending the existing student approval workflow. Payment details remain pending administrator verification.</p>
            {adminConfirmation && (
              <>
                <dl className="registration-status-details">
                  <div><dt>Student name</dt><dd>{adminConfirmation.student.name}</dd></div>
                  <div><dt>Student ID</dt><dd>{adminConfirmation.student.studentId}</dd></div>
                  <div><dt>Email</dt><dd>{adminConfirmation.student.email}</dd></div>
                  <div><dt>Account status</dt><dd>{adminConfirmation.student.status}</dd></div>
                  <div><dt>Registration reference</dt><dd>{adminConfirmation.registration.reference}</dd></div>
                  <div><dt>Payment status</dt><dd>{adminConfirmation.registration.paymentStatus}</dd></div>
                </dl>
                <section className="notice notice-warning" aria-label="One-time temporary password">
                  <strong>One-time temporary password</strong>
                  <p>{adminConfirmation.temporaryPassword}</p>
                  <p>Provide this password to the student securely. It will not be shown again, and the student must change it at first login after approval.</p>
                </section>
              </>
            )}
            <Button onClick={goBack}>Return to Student Details</Button>
          </>
        ) : isStudentRegistration ? (
          <>
            <p className="notice notice-success" role="status">Registration Submitted Successfully!</p>
            <p>Your registration has been completed successfully. Your application has been received.</p>
            <p className="notice notice-info" role="note">Payment completed successfully! This was a simulated demo payment only—no real payment was processed. An administrator must still verify the registration before your account can be approved.</p>
            {registrationConfirmation && (
              <dl className="registration-status-details">
                <div><dt>Student name</dt><dd>{form.getValues('name')}</dd></div>
                <div><dt>Course</dt><dd>{registrationConfirmation.course.title}</dd></div>
                <div><dt>Student ID (generated)</dt><dd>{registrationConfirmation.studentId}</dd></div>
                <div><dt>Organization</dt><dd>{registrationConfirmation.organization.name}</dd></div>
                {registrationConfirmation.organization.code && <div><dt>Organization code for sign-in</dt><dd>{registrationConfirmation.organization.code}</dd></div>}
                <div><dt>Registration reference</dt><dd>{registrationConfirmation.reference}</dd></div>
                <div><dt>Payment status</dt><dd>{registrationConfirmation.demoPaymentCompleted ? 'Paid (Demo) — awaiting administrator verification' : 'Pending verification'}</dd></div>
                <div><dt>Payment method</dt><dd>{registrationConfirmation.paymentMethod.replaceAll('_', ' ')}</dd></div>
                <div><dt>Transaction / reference</dt><dd>{registrationConfirmation.transactionReference}</dd></div>
                <div><dt>Registration date</dt><dd>{new Date(registrationConfirmation.createdAt).toLocaleString()}</dd></div>
              </dl>
            )}
            <div className="button-row">
              <Link className="button button-primary" to="/student/registration-status">Track registration</Link>
              <Link className="button button-secondary" to={details.login}>Go to Login</Link>
            </div>
          </>
        ) : (
          <>
            <p className="notice notice-success" role="status">Registration form submitted successfully! Your tutor registration has been received.</p>
            <p className="muted">Your Tutor registration is pending Super Admin or Organization Admin approval. You cannot sign in until it is approved.</p>
            <Link className="text-link" to={details.login}>Return to Tutor sign in</Link>
          </>
        )}
      </section>
    );
  }

  if (individualTutorDone) {
    return (
      <section className="narrow-card card registration-card">
        <p className="eyebrow">INDIVIDUAL TUTOR REGISTRATION</p>
        <PageHeader title="Registration completed successfully" backTo={details.login} onBack={goBack} breadcrumbs={['Tutor', 'Register']} />
        <p className="notice notice-success" role="status">Your individual Tutor registration has been completed successfully. Account ({individualTutorDone.email}) is active.</p>
        {individualTutorDone.linkedOrgName && (
          <p className="notice notice-info" role="note">
            Organization link to <strong>{individualTutorDone.linkedOrgName}</strong> is currently <strong>{individualTutorDone.linkStatus}</strong>.
          </p>
        )}
        <p className="muted">You can sign in now and link to organizations anytime using your dashboard.</p>
        <Link className="button button-primary" to={details.login}>Go to Tutor Sign In</Link>
      </section>
    );
  }

  return (
    <section className="narrow-card card registration-card">
      <p className="eyebrow">{details.title.toUpperCase()} PORTAL</p>
      <PageHeader title="Create your account" backTo={backTo} onBack={goBack} breadcrumbs={[details.title, 'Register']} hasUnsavedChanges={form.formState.isDirty} />
      {role === 'TUTOR' && mode === 'public' && (
        <div className="row-actions" style={{ marginBottom: '16px' }}>
          <Button
            type="button"
            variant={tutorSignupMode === 'individual' ? 'primary' : 'secondary'}
            onClick={() => setTutorSignupMode('individual')}
          >
            Individual Tutor Signup
          </Button>
          <Button
            type="button"
            variant={tutorSignupMode === 'course' ? 'primary' : 'secondary'}
            onClick={() => setTutorSignupMode('course')}
          >
            Course-linked Application
          </Button>
        </div>
      )}
      {inviteTokenParam && inviteDetails.data?.invite && (
        <p className="notice notice-info" role="status">
          Invitation link active for <strong>{inviteDetails.data.invite.organization.name}</strong>
          {inviteDetails.data.invite.tutor ? ` (referred by ${inviteDetails.data.invite.tutor.name})` : ''}.
        </p>
      )}
      {inviteTokenParam && inviteDetails.error && (
        <p className="notice notice-error" role="alert">
          {inviteDetails.error instanceof ApiError ? inviteDetails.error.message : 'Invitation link is invalid or expired.'}
        </p>
      )}
      {role === 'TUTOR' && mode === 'public' && tutorSignupMode === 'individual' ? (
        <form
          className="form-stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (
              !individualTutorDraft.name.trim() ||
              !/^\d{10}$/.test(individualTutorDraft.phone.trim()) ||
              !individualTutorDraft.email.trim() ||
              individualTutorDraft.password.length < 8 ||
              !individualTutorDraft.qualification.trim() ||
              !individualTutorDraft.subjects.trim() ||
              !individualTutorDocs.aadhaar ||
              !individualTutorDocs.marksheet
            ) {
              setIndividualTutorError('Please fill in all required fields (Full name, 10-digit mobile, Email, Password, Qualification, Subjects Willing to Teach) and upload Aadhaar Card and Mark Sheets.');
              return;
            }
            setIndividualTutorError('');
            individualTutorMutation.mutate();
          }}
        >
          <p className="muted">Register as an individual Tutor first, then link to any organization via dropdown, organization code, or invitation link.</p>
          <div className="form-grid">
            <Field label="Full name *" value={individualTutorDraft.name} onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, name: e.target.value }))} required />
            <Field label="Contact (10-digit mobile) *" type="tel" maxLength={10} value={individualTutorDraft.phone} onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, phone: e.target.value }))} required />
            <Field label="Email *" type="email" value={individualTutorDraft.email} onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, email: e.target.value }))} required />
            <Field label="Password *" type="password" value={individualTutorDraft.password} onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, password: e.target.value }))} required />
            <Field label="Qualification *" placeholder="e.g. M.Sc., B.Tech., Ph.D." value={individualTutorDraft.qualification} onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, qualification: e.target.value }))} required />
            <Field label="Subjects Willing to Teach *" placeholder="e.g. Python, AI, Mathematics" value={individualTutorDraft.subjects} onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, subjects: e.target.value }))} required />
            <label className="field">
              <span>Aadhaar Card (Proof Document) *</span>
              <input
                className="input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setIndividualTutorDocs((d) => ({ ...d, aadhaar: e.target.files?.[0] }))}
                required
              />
            </label>
            <label className="field">
              <span>Mark Sheets / Qualification Proof *</span>
              <input
                className="input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setIndividualTutorDocs((d) => ({ ...d, marksheet: e.target.files?.[0] }))}
                required
              />
            </label>
            {!inviteTokenParam && (
              <>
                <label className="field">
                  <span>Link to organization (optional dropdown)</span>
                  <select
                    className="input"
                    value={individualTutorDraft.organizationId}
                    onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, organizationId: e.target.value }))}
                  >
                    <option value="">Skip for now (link later)</option>
                    {(publicOrganizations.data?.organizations ?? []).map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}{org.isDefault ? ' (Default)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  label="Or enter organization code (optional)"
                  value={individualTutorDraft.organizationCode}
                  onChange={(e) => setIndividualTutorDraft((v) => ({ ...v, organizationCode: e.target.value }))}
                />
              </>
            )}
          </div>
          {individualTutorError && <p className="notice notice-error" role="alert">{individualTutorError}</p>}
          <Button type="submit" disabled={individualTutorMutation.isPending}>
            {individualTutorMutation.isPending ? 'Creating account…' : 'Register as Individual Tutor'}
          </Button>
          <p className="form-foot">Already registered? <Link to={details.login}>Tutor sign in</Link></p>
        </form>
      ) : (
      <>
      <p className="muted">{isAdminRegistration
        ? 'Register a student for your organization. The account will follow the existing approval and payment-verification workflow.'
        : role === 'STUDENT'
          ? 'Complete the demo payment simulation to submit. No real payment is processed, and an administrator must verify your registration before approval.'
        : 'Payment verification comes first; an Org Admin must still approve your Tutor registration before you can sign in.'}</p>
      <form className="form-stack registration-form" aria-busy={mutation.isPending} onSubmit={form.handleSubmit((values) => {
        if (submissionLock.current || mutation.isPending || receiptError || resumeError || documentError) return;
        if (isStudentRegistration && learnerCategory) {
          const missing = categoryDocuments.filter((document) => document.required && !registrationDocuments[document.field]);
          if (missing.length) {
            setDocumentError(`Upload the required documents: ${missing.map(({ label }) => label).join(', ')}`);
            return;
          }
        }
        setDocumentError('');
        submissionLock.current = true;
        mutation.mutate(values);
      })} noValidate>
        <div className="registration-applicant-grid">
          <Field label={isStudentRegistration ? studentNameLabel : 'Full name'} autoComplete="name" {...form.register('name')} error={form.formState.errors.name?.message} />
          <Field label="Contact" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit mobile number" autoComplete="tel-national" {...form.register('phone')} error={form.formState.errors.phone?.message} />
          <Field label="Email" type="email" autoComplete="email" {...form.register('email')} error={form.formState.errors.email?.message} />
          {!isAdminRegistration && <Field label="Password" type="password" autoComplete="new-password" {...form.register('password')} error={form.formState.errors.password?.message} />}
          {(!isStudentRegistration || mode !== 'public') && (
            <>
              <Field label="Mother’s Name" autoComplete="off" {...form.register('motherName')} error={form.formState.errors.motherName?.message} />
              <Field label="Father’s Name" autoComplete="off" {...form.register('fatherName')} error={form.formState.errors.fatherName?.message} />
            </>
          )}
        </div>
        <section className="registration-id-section" aria-labelledby="registration-id-title">
          <h2 id="registration-id-title">{isStudentRegistration ? 'Identity details' : 'Optional identity details'}</h2>
          <div className="registration-identity-grid">
            <Field
              label="Aadhaar Number (optional)"
              type="password"
              inputMode="numeric"
              maxLength={14}
              autoComplete="off"
              disabled={Boolean(options.data && !options.data.aadhaarEnabled)}
              {...form.register('aadhaarNumber')}
              onChange={(event) => form.setValue('aadhaarNumber', event.currentTarget.value.replace(/[\s-]/g, '').slice(0, 12), {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              })}
              error={form.formState.errors.aadhaarNumber?.message}
            />
            <Field
              label="APAAR Card (ABC ID) (optional)"
              inputMode="numeric"
              maxLength={14}
              autoComplete="off"
              disabled={Boolean(options.data && !options.data.identityCollectionEnabled)}
              {...form.register('apaarId')}
              onChange={(event) => form.setValue('apaarId', event.currentTarget.value.replace(/[\s-]/g, '').slice(0, 12), {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              })}
              error={form.formState.errors.apaarId?.message}
            />
          </div>
          {options.isLoading
            ? <p className="muted">Checking identity-number settings…</p>
            : identityUnavailable
              ? <p className="notice notice-error" role="alert">Student registration is unavailable because private Aadhaar document storage is not enabled. Contact your administrator.</p>
              : <p className="muted">Aadhaar and APAAR numbers are optional and encrypted when provided. Registration documents are private and available only to authorized administrators.</p>}
          {options.data?.identityCollectionEnabled && (
            <label className="field registration-consent">
              <span className="registration-checkbox">
                <input type="checkbox" {...form.register('piiConsent')} />
                I consent to secure storage and authorized review of the government ID and registration documents I provide.
              </span>
              {form.formState.errors.piiConsent?.message && <small className="field-error">{form.formState.errors.piiConsent.message}</small>}
            </label>
          )}
        </section>
        <div className="field registration-course-field">
          <label htmlFor="learner-category">I am a</label>
          <select
            id="learner-category"
            className="input"
            value={learnerCategory ?? ''}
            onChange={(event) => changeLearnerCategory(event.currentTarget.value)}
          >
            <option value="">Select your category</option>
            {learnerCategories.map((category) => <option key={category} value={category}>{learnerCategoryLabels[category]}</option>)}
          </select>
          {form.formState.errors.learnerCategory?.message && <small className="field-error">{form.formState.errors.learnerCategory.message}</small>}
          {isAdminRegistration && !organizationCode && <small className="field-error">Your organization could not be identified. Sign in again before registering a student.</small>}
          {isStudentRegistration && learnerCategory && (
            <section className="registration-category-fields" aria-label={`${learnerCategoryLabels[learnerCategory]} details`}>
              {learnerCategory === 'COLLEGE' && (
                <div className="registration-category-grid">
                  <Field label="College Name" autoComplete="organization" {...form.register('collegeName')} error={form.formState.errors.collegeName?.message} />
                  <Field label="Register Number" autoComplete="off" {...form.register('registerNumber')} error={form.formState.errors.registerNumber?.message} />
                  <label className="field"><span>Pursuing Year</span>
                    <select className="input" {...form.register('pursuingYear')}>
                      <option value="">Select year</option>
                      {['1', '2', '3', '4', '5', '6'].map((year) => <option key={year} value={year}>{year}{year === '1' ? 'st' : year === '2' ? 'nd' : year === '3' ? 'rd' : 'th'} Year</option>)}
                    </select>
                    {form.formState.errors.pursuingYear?.message && <small className="field-error">{form.formState.errors.pursuingYear.message}</small>}
                  </label>
                </div>
              )}
              {learnerCategory === 'PROFESSIONAL' && (
                <div className="registration-category-grid">
                  <Field label="Passed Out Year" type="number" inputMode="numeric" min={1950} max={new Date().getFullYear() + 1} {...form.register('passedOutYear')} error={form.formState.errors.passedOutYear?.message} />
                  <label className="field"><span>Current Role</span>
                    <select className="input" {...form.register('professionalRole')}>
                      <option value="">Select your current role</option>
                      {Object.entries(professionalRoleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    {form.formState.errors.professionalRole?.message && <small className="field-error">{form.formState.errors.professionalRole.message}</small>}
                  </label>
                  {(form.watch('professionalRole') === 'EMPLOYEE' || form.watch('professionalRole') === 'ENTREPRENEUR') && (
                    <Field label="Organization Name" autoComplete="organization" {...form.register('organizationName')} error={form.formState.errors.organizationName?.message} />
                  )}
                </div>
              )}
              {options.data?.customFields?.length ? (
                <section className="registration-custom-fields" aria-label="Additional registration fields">
                  <h2>Additional Information</h2>
                  <div className="registration-category-grid">
                    {options.data.customFields.map((field) => {
                      const value = customFieldValues[field.key];
                      const setValue = (next: unknown) => setCustomFieldValues((current) => ({ ...current, [field.key]: next }));
                      const required = field.required ? ' *' : '';
                      if (field.type === 'LONG_TEXT') {
                        return <label className="field" key={field.id}><span>{field.label}{required}</span><textarea className="input" placeholder={field.placeholder} value={typeof value === 'string' ? value : ''} onChange={(event) => setValue(event.target.value)} required={field.required} /><small className="muted">{field.description}</small></label>;
                      }
                      if (field.type === 'DROPDOWN') {
                        return <label className="field" key={field.id}><span>{field.label}{required}</span><select className="input" value={typeof value === 'string' ? value : ''} onChange={(event) => setValue(event.target.value)} required={field.required}><option value="">Select</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select><small className="muted">{field.description}</small></label>;
                      }
                      if (field.type === 'RADIO') {
                        return <fieldset className="registration-gender" key={field.id}><legend>{field.label}{required}</legend>{field.options.map((option) => <label key={option}><input type="radio" name={`custom-${field.key}`} checked={value === option} onChange={() => setValue(option)} required={field.required} /> {option}</label>)}</fieldset>;
                      }
                      if (field.type === 'CHECKBOX') {
                        return <fieldset className="registration-gender" key={field.id}><legend>{field.label}{required}</legend>{field.options.map((option) => <label key={option}><input type="checkbox" checked={Array.isArray(value) && value.includes(option)} onChange={(event) => setCustomFieldValues((current) => {
                          const selected = Array.isArray(current[field.key]) ? [...current[field.key] as unknown[]] : [];
                          return { ...current, [field.key]: event.target.checked ? [...selected, option] : selected.filter((item) => item !== option) };
                        })} /> {option}</label>)}</fieldset>;
                      }
                      if (field.type === 'DATE') {
                        return <label className="field" key={field.id}><span>{field.label}{required}</span><input className="input" type="date" value={typeof value === 'string' ? value : ''} onChange={(event) => setValue(event.target.value)} required={field.required} /><small className="muted">{field.description}</small></label>;
                      }
                      if (field.type === 'FILE_UPLOAD') {
                        return <label className="field" key={field.id}><span>{field.label}{required}</span><input className="input" type="file" required={field.required} onChange={(event) => {
                          const file = event.target.files?.[0];
                          setValue(file?.name ?? '');
                          if (file) customFieldFiles.current[field.key] = file;
                          else delete customFieldFiles.current[field.key];
                        }} /><small className="muted">{field.description}</small></label>;
                      }
                      const inputType = field.type === 'EMAIL' ? 'email' : field.type === 'PHONE' ? 'tel' : field.type === 'NUMBER' ? 'number' : 'text';
                      return <label className="field" key={field.id}><span>{field.label}{required}</span><input className="input" type={inputType} placeholder={field.placeholder} value={typeof value === 'string' ? value : value == null ? '' : String(value)} onChange={(event) => setValue(event.target.value)} required={field.required} /><small className="muted">{field.description}</small></label>;
                    })}
                  </div>
                </section>
              ) : null}
              <fieldset className="registration-gender">
                <legend>Gender</legend>
                <label><input type="radio" value="MALE" {...form.register('gender')} /> Male</label>
                <label><input type="radio" value="FEMALE" {...form.register('gender')} /> Female</label>
                {form.formState.errors.gender?.message && <small className="field-error">{form.formState.errors.gender.message}</small>}
              </fieldset>
              <section className="registration-documents" aria-labelledby="registration-documents-title">
                <h2 id="registration-documents-title">Required Documents</h2>
                <p className="muted">Upload PDF, JPG, or PNG files up to 5 MB each.</p>
                <div className="registration-documents-grid">
                  {categoryDocuments.map((document) => (
                    <div className="field" key={document.field}>
                    <label htmlFor={`registration-document-${document.field}`}>{document.label}{document.required ? ' *' : ' (optional)'}</label>
                      <input
                      id={`registration-document-${document.field}`}
                        ref={(element) => { documentInputRefs.current[document.field] = element; }}
                        className="input"
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        required={document.required}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0] ?? null;
                          if (!file) return;
                          const extension = file.name.split('.').pop()?.toLowerCase();
                          const expectedTypes: Record<string, string> = {
                            pdf: 'application/pdf',
                            jpg: 'image/jpeg',
                            jpeg: 'image/jpeg',
                            png: 'image/png',
                          };
                          if (!extension || file.type !== expectedTypes[extension] || file.size > 5 * 1024 * 1024) {
                            setDocumentError('Choose a matching PDF, JPG, or PNG file up to 5 MB.');
                            setRegistrationDocuments((current) => ({ ...current, [document.field]: undefined }));
                            event.currentTarget.value = '';
                            return;
                          }
                          setDocumentError('');
                          setRegistrationDocuments((current) => ({ ...current, [document.field]: file }));
                        }}
                      />
                      {registrationDocuments[document.field] && (
                        <span className="registration-receipt-name">{registrationDocuments[document.field]?.name}</span>
                      )}
                      {registrationDocuments[document.field] && (
                        <Button type="button" variant="secondary" onClick={() => {
                          setRegistrationDocuments((current) => ({ ...current, [document.field]: undefined }));
                          const input = documentInputRefs.current[document.field];
                          if (input) input.value = '';
                        }}>Remove {document.label}</Button>
                      )}
                    </div>
                  ))}
                </div>
                {documentError && <p className="field-error" role="alert">{documentError}</p>}
              </section>
            </section>
          )}
          <label htmlFor="interested-course">Select Course</label>
          <select
            id="interested-course"
            className="input"
            disabled={!learnerCategory || options.isLoading || !options.data?.courses.length}
            {...form.register('interestedCourseId')}
          >
            <option value="">{options.isLoading
              ? 'Loading published courses…'
              : !learnerCategory
                ? 'Select your category first'
              : options.data && options.data.courses.length === 0
                ? 'No published courses available'
                : 'Select a course'}</option>
            {options.data?.courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title} ({course.code}){course.organizationName ? ` · ${course.organizationName}` : ''}{course.registrationMonthlyFee !== null && course.registrationMonthlyFee > 0
                  ? ` · ${new Intl.NumberFormat(undefined, { style: 'currency', currency: course.currency ?? options.data.currency ?? 'INR' }).format(course.registrationMonthlyFee)}`
                  : ' · Registration fee not configured'}
              </option>
            ))}
          </select>
          {form.formState.errors.interestedCourseId?.message && <small className="field-error">{form.formState.errors.interestedCourseId.message}</small>}
          {options.isLoading && <small className="muted">Loading courses…</small>}
          {options.data && options.data.courses.length === 0 && <small className="muted">No published courses are available yet. Ask an administrator to publish a course to accept registrations.</small>}
          {options.error && <small className="field-error">{options.error instanceof ApiError ? options.error.message : 'Could not load published courses.'}</small>}
          {selectedCourseUnavailable && <small className="field-error">This course has no registration fee configured. Contact your organization before submitting.</small>}
          {isStudentRegistration && selectedCourse && !selectedCourseHasRegistrationFee && !selectedCourseUnavailable && <small className="muted">Demo registration fee: 0.00. An administrator must still review this application.</small>}
        </div>
        <section className="registration-payment-section" aria-labelledby="registration-payment-title">
          <h2 id="registration-payment-title">{isStudentRegistration ? 'Demo Payment' : 'Payment'}</h2>
          <p className="muted">{isStudentRegistration
            ? 'Simulated payment only. No real payment gateway, card details, bank credentials, or UPI PINs are used.'
            : 'Manual demo flow only. No payment is processed by this form; submitted payment details remain pending until an administrator verifies them.'}</p>
          <div className="registration-payment-grid">
            <label className="field">Course fee
              <input
                className="input"
                readOnly
                value={!selectedCourse
                  ? ''
                  : selectedCourse.registrationMonthlyFee !== null && selectedCourse.registrationMonthlyFee > 0
                    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: selectedCourse.currency ?? options.data?.currency ?? 'INR' }).format(selectedCourse.registrationMonthlyFee)
                    : isStudentRegistration && import.meta.env.MODE !== 'production'
                      ? `${new Intl.NumberFormat(undefined, { style: 'currency', currency: selectedCourse.currency ?? 'INR' }).format(0)} (Demo — no fee configured)`
                      : 'Not configured'}
                placeholder="Select a course to view its fee"
              />
            </label>
            <label className="field">Payment method
              <select className="input" {...form.register('paymentMethod')} disabled={isStudentRegistration && demoPaymentState === 'processing'}>
                <option value="UPI">UPI (Demo)</option>
                {isStudentRegistration && <option value="CASH">Cash (Demo)</option>}
                <option value="CREDIT_CARD">{isStudentRegistration ? 'Credit Card (Demo)' : 'Credit Card'}</option>
                {!isStudentRegistration && <option value="DEBIT_CARD">Debit Card</option>}
                <option value="NET_BANKING">{isStudentRegistration ? 'Net Banking (Demo)' : 'Net Banking'}</option>
              </select>
              {form.formState.errors.paymentMethod?.message && <small className="field-error">{form.formState.errors.paymentMethod.message}</small>}
            </label>
            {isStudentRegistration ? (
              <>
                {paymentMethod === 'UPI' && (
                  <figure className="registration-sample-qr registration-payment-full">
                    <img src="/registration/sample-upi-qr.svg" alt="Sample UPI QR code demo only" />
                    <figcaption>Sample UPI QR - demo only. Scan or click Complete Demo Payment to simulate payment.</figcaption>
                  </figure>
                )}
                {paymentMethod === 'CREDIT_CARD' && (
                  <div className="form-grid registration-payment-full">
                    <Field label="Cardholder Name (Demo)" placeholder="Demo Learner" autoComplete="off" />
                    <Field label="Card Number (Demo)" placeholder="4242 •••• •••• 4242" maxLength={19} autoComplete="off" />
                    <Field label="Expiry Date (MM/YY)" placeholder="12/28" maxLength={5} autoComplete="off" />
                  </div>
                )}
                <div className="notice notice-info registration-payment-full">
                  <strong>Demo / Simulated Payment</strong>
                  <p>This only simulates a successful payment for testing. No money moves and no real payment credentials are collected. Registrations remain pending until an administrator verifies them.</p>
                </div>
                <div className="registration-demo-payment registration-payment-full">
                  <Button
                    type="button"
                    disabled={!selectedCourse || selectedCourseUnavailable || demoPaymentState === 'processing' || demoPaymentState === 'completed'}
                    onClick={completeDemoPayment}
                  >
                    {demoPaymentState === 'processing'
                      ? 'Processing demo payment…'
                      : demoPaymentState === 'completed'
                        ? 'Demo Payment Complete'
                        : 'Complete Demo Payment'}
                  </Button>
                  {demoPaymentState === 'completed' && (
                    <>
                      <p className="notice notice-success" role="status">Payment completed successfully! (Demo simulation only.)</p>
                      <p className="muted">Demo transaction/reference: {form.watch('transactionReference')}</p>
                      <p className="muted">Payment status: Paid (Demo) — awaiting administrator verification.</p>
                    </>
                  )}
                  {!selectedCourse && <p className="muted">Select a published course to continue.</p>}
                </div>
              </>
            ) : (
              <>
                {paymentMethod === 'UPI'
                  ? <figure className="registration-sample-qr registration-payment-full">
                    <img src="/registration/sample-upi-qr.svg" alt="Sample UPI QR code demo only" />
                    <figcaption>Sample QR - demo only. It does not accept, process, or verify payments.</figcaption>
                  </figure>
                  : paymentMethod === 'NET_BANKING'
                    ? <div className="notice notice-info registration-payment-full">
                      <strong>Net Banking · manual demo only</strong>
                      <p>No bank gateway or supported-bank list is configured for registration. Use your bank’s secure app or website outside this form; do not enter bank credentials here. Submit the transfer reference for administrator verification.</p>
                    </div>
                    : <div className="notice notice-info registration-payment-full">
                      <strong>{paymentMethod === 'CREDIT_CARD' ? 'Credit Card' : 'Debit Card'} · manual demo only</strong>
                      <p>No card gateway is configured for registration, and this form does not process card payments. Never enter a full card number, expiry, or CVV here. Submit an externally obtained transaction reference for administrator verification.</p>
                    </div>}
                <Field label="Transaction / Reference number" autoComplete="off" maxLength={120} {...form.register('transactionReference')} error={form.formState.errors.transactionReference?.message} />
              </>
            )}
          <label className="field">Receipt upload (optional)
            <input
              ref={receiptInputRef}
              className="input"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null;
                if (!file) return;
                const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.type)
                  && /\.(pdf|png|jpe?g|webp)$/i.test(file.name)
                  && file.size <= 5 * 1024 * 1024;
                if (!allowed) {
                  setReceiptError('Choose a PDF, PNG, JPG, or WEBP receipt up to 5 MB.');
                  setReceipt(null);
                  setReceiptPreviewUrl(null);
                  event.currentTarget.value = '';
                  return;
                }
                setReceiptError('');
                setReceipt(file);
                setReceiptPreviewUrl(file.type.startsWith('image/') ? URL.createObjectURL(file) : null);
              }}
            />
            {receiptError && <small className="field-error">{receiptError}</small>}
            {receipt && <span className="registration-receipt-name">{receipt.name}</span>}
            {receiptPreviewUrl && <img className="registration-receipt-preview" src={receiptPreviewUrl} alt="Selected receipt preview" />}
            {receipt && <Button type="button" variant="secondary" onClick={() => {
              setReceipt(null);
              setReceiptPreviewUrl(null);
              setReceiptError('');
              if (receiptInputRef.current) receiptInputRef.current.value = '';
            }}>Remove receipt</Button>}
          </label>
          {role === 'TUTOR' && <label className="field registration-consent registration-payment-full">
            <span className="registration-checkbox">
              <input type="checkbox" {...form.register('reportedPaid')} />
              I submitted payment details for verification. The payment remains pending until an administrator confirms it.
            </span>
            {form.formState.errors.reportedPaid?.message && <small className="field-error">{form.formState.errors.reportedPaid.message}</small>}
          </label>}
          </div>
        </section>
        {role === 'TUTOR' && <section className="registration-id-section" aria-labelledby="registration-resume-title">
          <h2 id="registration-resume-title">Resume</h2>
          <label className="field">Upload Resume (optional)
            <input
              ref={resumeInputRef}
              className="input"
              type="file"
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null;
                if (!file) return;
                const extension = file.name.split('.').pop()?.toLowerCase();
                const expectedTypes: Record<string, string> = {
                  pdf: 'application/pdf',
                  doc: 'application/msword',
                  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                };
                if (!extension || file.type !== expectedTypes[extension] || file.size > 5 * 1024 * 1024) {
                  setResumeError('Choose a PDF, DOC, or DOCX resume up to 5 MB.');
                  setResume(null);
                  event.currentTarget.value = '';
                  return;
                }
                setResumeError('');
                setResume(file);
              }}
            />
            {resumeError && <small className="field-error">{resumeError}</small>}
            {resume && <span className="registration-receipt-name">{resume.name}</span>}
            {resume && <Button type="button" variant="secondary" onClick={() => {
              setResume(null);
              setResumeError('');
              if (resumeInputRef.current) resumeInputRef.current.value = '';
            }}>Remove resume</Button>}
          </label>
        </section>}
        <details id="registration-terms" className="registration-terms" open={termsOpen} onToggle={(event) => setTermsOpen(event.currentTarget.open)}>
          <summary>Terms &amp; Conditions</summary>
          <div className="registration-terms-content">
            <h3>Registration and review</h3>
            <p>Submit accurate information. Your application is shared with authorized reviewers for your organization and role. Student registrations remain pending until an administrator verifies the registration; a Tutor registration also requires the existing Org Admin review.</p>
            <h3>Payment information</h3>
            <p>The Student payment step is simulated for demo purposes only. No money moves and no card numbers, bank credentials, or UPI PINs are collected. A demo reference is not proof of real payment; an administrator must verify the registration. Tutor payment reporting remains manual.</p>
            <h3>Privacy and account security</h3>
            <p>Student Aadhaar and APAAR IDs are optional; Tutor IDs are optional. Any supplied government IDs require your consent, are encrypted, and are displayed masked. Keep your password private; do not enter card numbers, CVV, bank passwords, or payment PINs on this page.</p>
          </div>
        </details>
        <label className="field registration-consent">
          <span className="registration-checkbox">
            <input type="checkbox" {...form.register('termsAccepted')} />
            I agree to the <a href="#registration-terms" onClick={() => setTermsOpen(true)}>Terms &amp; Conditions</a>.
          </span>
          {form.formState.errors.termsAccepted?.message && <small className="field-error">{form.formState.errors.termsAccepted.message}</small>}
        </label>
        {mutation.error && <p className="notice notice-error" role="alert">{mutation.error instanceof ApiError ? mutation.error.message : 'Registration failed. Please check your connection and try again.'}</p>}
        <Button type="submit" disabled={mutation.isPending || selectedCourseUnavailable || identityUnavailable || (isAdminRegistration && !organizationCode) || !form.watch('termsAccepted') || !form.watch('reportedPaid') || !form.watch('transactionReference').trim() || Boolean(receiptError) || Boolean(resumeError) || Boolean(documentError)}>{mutation.isPending ? isStudentRegistration ? 'Submitting Registration…' : 'Submitting…' : isAdminRegistration ? 'Register Student' : 'Submit registration'}</Button>
      </form>
      <p className="form-foot">Already registered? <Link to={details.login}>Sign in</Link></p>
      </>
      )}
    </section>
  );
}

export function AdminStudentRegistrationPage() {
  const { user } = useAuth();
  return <RegisterPage role="STUDENT" mode="admin" organizationCode={user?.organization?.code} />;
}

export function TutorStudentRegistrationPage() {
  const { user } = useAuth();
  return <RegisterPage role="STUDENT" mode="tutor" organizationCode={user?.organization?.code} />;
}
