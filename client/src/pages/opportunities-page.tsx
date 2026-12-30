import { isPlatformRole } from '../types';
import { useMemo, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BriefcaseBusiness, Building2, Clock3, ExternalLink, MapPin, Search, X,
} from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type JobStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';
type ApplicationStatus = 'NEW' | 'UNDER_REVIEW' | 'SHORTLISTED' | 'REJECTED' | 'SELECTED';
type Opening = {
  id: string;
  title: string;
  company: string;
  description: string;
  externalUrl: string;
  postedAt: string;
  closesAt: string | null;
  isActive: boolean;
  status: JobStatus;
  category: string;
  jobType: string;
  workMode: string;
  location: string;
  qualifications: string;
  skills: string[];
  experienceLevel: string;
  vacancies: number;
  salary: string;
  applicationInstructions: string;
  contactEmail: string;
  organization?: { id: string; name: string; code: string } | null;
  _count?: { applications: number };
  hasApplied?: boolean;
  applicationStatus?: ApplicationStatus | null;
};
type StudentApplication = {
  id: string;
  createdAt: string;
  status: ApplicationStatus;
  applicantName?: string;
  applicantEmail?: string;
  contactNumber?: string;
  coverNote?: string | null;
  resumeOriginalName?: string;
  resumeMimeType?: string;
  jobOpening: Opening;
};
type Application = {
  id: string;
  createdAt: string;
  applicantName: string;
  applicantEmail: string;
  contactNumber: string;
  coverNote: string | null;
  status: ApplicationStatus;
  resumeOriginalName: string;
  student: { id: string; name: string; email: string; studentProfile: { studentId: string } | null };
  jobOpening: { id: string; title: string; company: string; organization?: { id: string; name: string; code: string } | null };
};
type Pagination = { page: number; pageSize: number; total: number; totalPages: number };
type Summary = { totalOpenings: number; active: number; draft: number; closed: number; totalApplications: number; shortlisted: number };
type TutorOpeningDraft = {
  title: string;
  company: string;
  description: string;
  externalUrl: string;
  location: string;
  jobType: string;
  workMode: string;
  qualifications: string;
  experienceLevel: string;
  skills: string;
  closesAt: string;
  status: JobStatus;
};

const emptyTutorOpening: TutorOpeningDraft = {
  title: '', company: '', description: '', externalUrl: '', location: '',
  jobType: 'Full-time', workMode: 'On-site', qualifications: '',
  experienceLevel: 'Entry level', skills: '', closesAt: '', status: 'DRAFT',
};

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Something went wrong.';
}
function formatDate(value?: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : 'No deadline';
}
function applicationStatusLabel(status: ApplicationStatus) {
  return status === 'UNDER_REVIEW' ? 'Under review' : status.charAt(0) + status.slice(1).toLowerCase();
}
function isResume(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const mime = extension === 'pdf' ? 'application/pdf' : extension === 'doc' ? 'application/msword' : extension === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : '';
  return mime === file.type && file.size <= 5 * 1024 * 1024;
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="recruitment-empty">
      <div className="recruitment-empty__icon"><BriefcaseBusiness size={24} /></div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

function StudentOpportunities() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Opening | null>(null);
  const [detail, setDetail] = useState<Opening | null>(null);
  const [applicationDetailId, setApplicationDetailId] = useState('');
  const [resume, setResume] = useState<File | null>(null);
  const [resumeError, setResumeError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('');
  const [jobType, setJobType] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [sort, setSort] = useState<'latest' | 'deadline'>('latest');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ applicantName: '', applicantEmail: '', contactNumber: '', coverNote: '' });
  const params = useMemo(() => {
    const value = new URLSearchParams({ sort, page: String(page), pageSize: '12' });
    if (search.trim()) value.set('search', search.trim());
    if (location.trim()) value.set('location', location.trim());
    if (category) value.set('category', category);
    if (jobType) value.set('jobType', jobType);
    if (workMode) value.set('workMode', workMode);
    return value.toString();
  }, [search, location, category, jobType, workMode, sort, page]);
  const openings = useQuery({
    queryKey: ['opportunities', 'STUDENT', params],
    queryFn: () => api<{ openings: Opening[]; pagination: Pagination; summary: { available: number; newOpportunities: number; myApplications: number; shortlisted: number } }>(`/opportunities?${params}`),
  });
  const applications = useQuery({
    queryKey: ['my-job-applications'],
    queryFn: () => api<{ applications: StudentApplication[] }>('/opportunities/applications'),
  });
  const applicationDetail = useQuery({
    queryKey: ['my-job-application-detail', applicationDetailId],
    queryFn: () => api<{ application: StudentApplication }>(`/opportunities/applications/${applicationDetailId}`),
    enabled: Boolean(applicationDetailId),
  });
  useEffect(() => {
    if (user) setForm((current) => ({
      ...current,
      applicantName: current.applicantName || user.name,
      applicantEmail: current.applicantEmail || user.email,
    }));
  }, [user]);
  const apply = useMutation({
    mutationFn: () => {
      if (!selected || !resume) throw new Error('Choose a resume before applying.');
      const body = new FormData();
      body.append('resume', resume);
      body.append('applicantName', form.applicantName);
      body.append('applicantEmail', form.applicantEmail);
      body.append('contactNumber', form.contactNumber);
      body.append('coverNote', form.coverNote);
      return api(`/opportunities/${selected.id}/applications`, { method: 'POST', body });
    },
    onSuccess: async () => {
      setSelected(null);
      setResume(null);
      setResumeError('');
      setNotice('Your application was submitted successfully.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['my-job-applications'] }),
      ]);
    },
  });
  const clearFilters = () => {
    setSearch('');
    setLocation('');
    setCategory('');
    setJobType('');
    setWorkMode('');
    setSort('latest');
    setPage(1);
  };
  const summary = openings.data?.summary;
  return (
    <div className="portal-layout">
      <PortalSidebar role="STUDENT" />
      <section className="portal-content student-careers-page">
        <header className="student-careers-header">
          <div>
            <PageHeader title="Career Opportunities" backTo="/student" breadcrumbs={['Dashboard', 'Career Opportunities']} />
            <p className="student-careers-subtitle">Discover exciting career opportunities, explore companies, and take the next step towards your professional journey.</p>
          </div>
        </header>
        {notice && <p className="notice" role="status">{notice}</p>}
        {openings.error && <p className="notice notice-error" role="alert">{errorText(openings.error)}</p>}
        {apply.error && <p className="notice notice-error" role="alert">{errorText(apply.error)}</p>}
        <section className="student-careers-stats" aria-label="Career opportunity statistics">
          {[
            ['Available Opportunities', summary?.available ?? 0, 'navy'],
            ['New Opportunities', summary?.newOpportunities ?? 0, 'magenta'],
            ['My Applications', summary?.myApplications ?? applications.data?.applications.length ?? 0, 'lime'],
            ['Shortlisted Applications', summary?.shortlisted ?? 0, 'gray'],
          ].map(([label, value, tone]) => (
            <article className={`student-career-stat student-career-stat--${tone}`} key={String(label)}>
              <div><BriefcaseBusiness size={18} /></div><strong>{value}</strong><span>{label}</span>
            </article>
          ))}
        </section>
        <section className="student-careers-search" aria-label="Search job opportunities">
          <label><Search size={18} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search job title, company, or skills" /></label>
          <label><MapPin size={18} /><input value={location} onChange={(event) => { setLocation(event.target.value); setPage(1); }} placeholder="Location" /></label>
          <select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}><option value="">All categories</option><option value="Engineering">Engineering</option><option value="Marketing">Marketing</option><option value="Finance">Finance</option><option value="Design">Design</option><option value="Data">Data</option></select>
          <select value={jobType} onChange={(event) => { setJobType(event.target.value); setPage(1); }}><option value="">All job types</option><option>Full-time</option><option>Part-time</option><option>Internship</option><option>Contract</option></select>
          <select value={workMode} onChange={(event) => { setWorkMode(event.target.value); setPage(1); }}><option value="">All work modes</option><option>On-site</option><option>Remote</option><option>Hybrid</option></select>
          <select value={sort} onChange={(event) => { setSort(event.target.value as 'latest' | 'deadline'); setPage(1); }}><option value="latest">Latest</option><option value="deadline">Application Deadline</option></select>
          {(search || location || category || jobType || workMode) && <button type="button" className="student-careers-clear" onClick={clearFilters}>Clear filters</button>}
        </section>
        {openings.isLoading ? (
          <div className="student-career-skeletons">{[1,2,3,4].map((item) => <div className="student-career-skeleton" key={item} />)}</div>
        ) : openings.data?.openings.length ? (
          <div className="student-career-grid">{openings.data.openings.map((opening) => (
            <article className="student-career-card" key={opening.id}>
              <div className="student-career-card-top">
                <div className="student-company-mark"><Building2 size={22} /></div>
                <div className="student-career-badges">
                  {Date.now() - new Date(opening.postedAt).getTime() < 7 * 24 * 60 * 60 * 1000 && <span className="student-career-badge student-career-badge--new">New</span>}
                  {opening.status === 'PUBLISHED' && <span className="student-career-badge">Active</span>}
                </div>
              </div>
              <div className="student-career-card-copy">
                <p className="eyebrow">{formatDate(opening.postedAt)}</p>
                <h2>{opening.title}</h2>
                <p className="student-career-company">{opening.company}</p>
                <div className="student-career-meta">
                  <span><BriefcaseBusiness size={14} /> {opening.jobType || 'Full-time'}</span>
                  <span><MapPin size={14} /> {opening.location || 'Location not specified'}</span>
                  {opening.workMode && <span>{opening.workMode}</span>}
                </div>
                {opening.salary && <strong className="student-career-salary">{opening.salary}</strong>}
                {opening.qualifications && <p className="student-career-qualifications"><strong>Qualifications:</strong> {opening.qualifications}</p>}
                <p className="student-career-description">{opening.description.length > 180 ? `${opening.description.slice(0, 180).trim()}…` : opening.description}</p>
                {opening.description.length > 180 && <button type="button" className="student-career-read-more" onClick={() => setDetail(opening)}>Read more</button>}
                {opening.skills?.length ? <div className="student-career-skills">{opening.skills.slice(0, 5).map((skill) => <span key={skill}>{skill}</span>)}</div> : null}
              </div>
              <div className="student-career-card-footer">
                <span><Clock3 size={14} /> Deadline {formatDate(opening.closesAt)}</span>
                <div>
                  <Button variant="secondary" onClick={() => setDetail(opening)}>View Details</Button>
                  {opening.hasApplied
                    ? <span className="student-career-applied">Applied · {applicationStatusLabel(opening.applicationStatus ?? 'NEW')}</span>
                    : <Button onClick={() => { setSelected(opening); setResume(null); setResumeError(''); }}>Apply Now</Button>}
                </div>
              </div>
            </article>
          ))}</div>
        ) : (
          <div className="student-careers-empty">
            <div><BriefcaseBusiness size={26} /></div>
            <h2>{search || location || category || jobType || workMode ? 'No matching opportunities' : 'No opportunities available'}</h2>
            <p>{search || location || category || jobType || workMode ? 'Try different keywords or clear your filters.' : 'Published career opportunities will appear here when available.'}</p>
            {(search || location || category || jobType || workMode) && <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>}
          </div>
        )}
        {openings.data?.pagination && openings.data.pagination.totalPages > 1 && (
          <nav className="student-career-pagination" aria-label="Job opportunity pages">
            <span>Page {openings.data.pagination.page} of {openings.data.pagination.totalPages}</span>
            <div><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button type="button" disabled={page >= openings.data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</button></div>
          </nav>
        )}
        <section className="student-careers-applications">
          <div className="student-careers-section-heading"><div><p className="eyebrow">Application tracking</p><h2>My Applications</h2></div><span>{applications.data?.applications.length ?? 0} total</span></div>
          {applications.isLoading ? <div className="student-career-skeleton" /> : applications.data?.applications.length ? (
            <div className="student-careers-application-list">{applications.data.applications.map((application) => (
              <article key={application.id}>
                <div className="student-careers-app-company"><div><BriefcaseBusiness size={18} /></div><div><strong>{application.jobOpening.title}</strong><small>{application.jobOpening.company}</small></div></div>
                <span>{formatDate(application.createdAt)}</span>
                <span className={`student-career-status student-career-status--${application.status.toLowerCase()}`}>{applicationStatusLabel(application.status)}</span>
                <div className="student-careers-app-actions"><button type="button" onClick={() => setApplicationDetailId(application.id)}>View application</button></div>
              </article>
            ))}</div>
          ) : (
            <div className="student-careers-empty-application">
              <div><BriefcaseBusiness size={24} /></div>
              <h3>No Applications Yet</h3>
              <p>Your career journey starts here. Explore available opportunities and apply for your preferred positions.</p>
              <Button variant="secondary" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Explore Opportunities</Button>
            </div>
          )}
        </section>
        {detail && (
          <div className="student-career-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetail(null); }}>
            <aside className="student-career-drawer" role="dialog" aria-modal="true" aria-label={detail.title}>
              <div className="student-career-drawer-header"><div><p className="eyebrow">Job details</p><h2>{detail.title}</h2><p>{detail.company}</p></div><button type="button" onClick={() => setDetail(null)} aria-label="Close"><X size={20} /></button></div>
              <div className="student-career-drawer-body">
                <div className="student-career-detail-grid">
                  <span><strong>Job type</strong>{detail.jobType || 'Full-time'}</span><span><strong>Work mode</strong>{detail.workMode || 'On-site'}</span><span><strong>Location</strong>{detail.location || 'Not specified'}</span><span><strong>Experience</strong>{detail.experienceLevel || 'Entry level'}</span><span><strong>Vacancies</strong>{detail.vacancies || 1}</span><span><strong>Deadline</strong>{formatDate(detail.closesAt)}</span>
                </div>
                <section><h3>Job description</h3><p>{detail.description}</p></section>
                {detail.qualifications && <section><h3>Qualifications</h3><p>{detail.qualifications}</p></section>}
                {detail.skills?.length ? <section><h3>Required skills</h3><div className="student-career-skills">{detail.skills.map((skill) => <span key={skill}>{skill}</span>)}</div></section> : null}
                {detail.salary && <section><h3>Salary / stipend</h3><p>{detail.salary}</p></section>}
                {detail.applicationInstructions && <section><h3>Application instructions</h3><p>{detail.applicationInstructions}</p></section>}
                <div className="student-career-drawer-actions">
                  {detail.hasApplied
                    ? <span className="student-career-applied">Already applied · {applicationStatusLabel(detail.applicationStatus ?? 'NEW')}</span>
                    : <Button onClick={() => { setSelected(detail); setDetail(null); setResume(null); setResumeError(''); }}>Apply Now</Button>}
                  <a className="button button-secondary" href={detail.externalUrl} target="_blank" rel="noopener noreferrer">External application <ExternalLink size={15} /></a>
                </div>
              </div>
            </aside>
          </div>
        )}
        {selected && (
          <div className="student-career-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
            <aside className="student-career-drawer" role="dialog" aria-modal="true" aria-label="Submit application">
              <div className="student-career-drawer-header"><div><p className="eyebrow">Resume application</p><h2>{selected.title}</h2><p>{selected.company}</p></div><button type="button" onClick={() => setSelected(null)} aria-label="Close"><X size={20} /></button></div>
              <form className="student-career-drawer-body student-career-apply-form" onSubmit={(event) => {
                event.preventDefault();
                if (!resume) { setResumeError('Choose a PDF, DOC, or DOCX resume.'); return; }
                if (!form.applicantName.trim() || !form.applicantEmail.trim() || !form.contactNumber.trim()) { setResumeError('Enter your name, email, and contact number.'); return; }
                apply.mutate();
              }}>
                <label className="field"><span>Full name</span><input className="input" required value={form.applicantName} onChange={(event) => setForm((current) => ({ ...current, applicantName: event.target.value }))} /></label>
                <label className="field"><span>Email address</span><input className="input" type="email" required value={form.applicantEmail} onChange={(event) => setForm((current) => ({ ...current, applicantEmail: event.target.value }))} /></label>
                <label className="field"><span>Contact number</span><input className="input" required value={form.contactNumber} onChange={(event) => setForm((current) => ({ ...current, contactNumber: event.target.value }))} /></label>
                <label className="field"><span>Cover note</span><textarea className="input" value={form.coverNote} onChange={(event) => setForm((current) => ({ ...current, coverNote: event.target.value }))} /></label>
                <label className="field"><span>Resume</span><input className="input" type="file" accept=".pdf,.doc,.docx" onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null;
                  if (!file) return;
                  if (!isResume(file)) { setResumeError('Choose a PDF, DOC, or DOCX resume up to 5 MB.'); setResume(null); return; }
                  setResume(file); setResumeError('');
                }} /></label>
                {resume && <small>{resume.name}</small>}
                {resumeError && <p className="field-error">{resumeError}</p>}
                <div className="student-career-drawer-actions"><Button disabled={apply.isPending}>{apply.isPending ? 'Submitting…' : 'Submit application'}</Button><Button type="button" variant="secondary" onClick={() => setSelected(null)}>Cancel</Button></div>
              </form>
            </aside>
          </div>
        )}
        {applicationDetailId && applicationDetail.data?.application && (
          <div className="student-career-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setApplicationDetailId(''); }}>
            <aside className="student-career-drawer" role="dialog" aria-modal="true" aria-label="Application details">
              <div className="student-career-drawer-header"><div><p className="eyebrow">Application details</p><h2>{applicationDetail.data.application.jobOpening.title}</h2><p>{applicationDetail.data.application.jobOpening.company}</p></div><button type="button" onClick={() => setApplicationDetailId('')} aria-label="Close"><X size={20} /></button></div>
              <div className="student-career-drawer-body">
                <div className="student-career-detail-grid"><span><strong>Applied</strong>{formatDate(applicationDetail.data.application.createdAt)}</span><span><strong>Status</strong>{applicationStatusLabel(applicationDetail.data.application.status)}</span><span><strong>Resume</strong>{applicationDetail.data.application.resumeOriginalName}</span></div>
                <section><h3>Job description</h3><p>{applicationDetail.data.application.jobOpening.description}</p></section>
              </div>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}

function AdminOpportunities({ role, apiBase }: { role: 'ORG_ADMIN' | 'COMPANY_ADMIN' | 'SUPER_ADMIN'; apiBase: string }) {
  const queryClient = useQueryClient();
  const isSuper = isPlatformRole(role);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState({ title: '', company: '', description: '', externalUrl: '' });
  const openings = useQuery({
    queryKey: ['opportunities', role],
    queryFn: () => api<{ openings: Opening[]; pagination?: Pagination; summary?: Summary }>(apiBase),
  });
  const applications = useQuery({
    queryKey: ['opportunity-applications', role],
    queryFn: () => api<{ applications: Application[] }>(`${apiBase}/applications`),
  });
  const create = useMutation({
    mutationFn: () => api(`${apiBase}`, { method: 'POST', body: JSON.stringify(draft) }),
    onSuccess: async () => {
      setDraft({ title: '', company: '', description: '', externalUrl: '' });
      setNotice('Job opening created.');
      await queryClient.invalidateQueries({ queryKey: ['opportunities', role] });
    },
  });
  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ApplicationStatus }) =>
      api(`${apiBase}/applications/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: async () => {
      setNotice('Application status updated.');
      await queryClient.invalidateQueries({ queryKey: ['opportunity-applications', role] });
    },
  });
  return (
    <div className="portal-layout">
      <PortalSidebar role={role} />
      <section className="portal-content recruitment-page">
        <header className="recruitment-page-header">
          <div><PageHeader title="Job & Career Opportunities" backTo={isSuper ? '/super-admin/dashboard' : '/org-admin'} breadcrumbs={[isSuper ? 'Super Admin' : 'Organization', 'Recruitment']} /><p className="recruitment-subtitle">Create, publish, and manage career opportunities.</p></div>
        </header>
        {notice && <p className="notice" role="status">{notice}</p>}
        <section className="recruitment-panel">
          <div className="recruitment-panel__header"><div><p className="eyebrow">Recruitment setup</p><h2>Add Job Opening</h2></div></div>
          <form className="recruitment-editor__body" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
            <div className="recruitment-form-grid">
              <label className="field"><span>Job title</span><input className="input" required value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
              <label className="field"><span>Company</span><input className="input" required value={draft.company} onChange={(event) => setDraft((current) => ({ ...current, company: event.target.value }))} /></label>
              <label className="field recruitment-form-span"><span>Description</span><textarea className="input" required value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} /></label>
              <label className="field recruitment-form-span"><span>External URL</span><input className="input" type="url" required value={draft.externalUrl} onChange={(event) => setDraft((current) => ({ ...current, externalUrl: event.target.value }))} /></label>
            </div>
            {create.error && <p className="notice notice-error">{errorText(create.error)}</p>}
            <Button disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Publish Opening'}</Button>
          </form>
        </section>
        <section className="recruitment-panel recruitment-list-panel">
          <div className="recruitment-panel__header"><div><p className="eyebrow">Recruitment pipeline</p><h2>Job Openings</h2></div><span className="recruitment-record-count">{openings.data?.openings.length ?? 0} openings</span></div>
          {openings.isLoading ? <p className="loading">Loading opportunities…</p> : openings.data?.openings.length ? (
            <div className="recruitment-table-scroll"><table className="recruitment-table"><thead><tr><th>Opening</th><th>Company</th><th>Status</th><th>Applications</th></tr></thead><tbody>{openings.data.openings.map((opening) => (
              <tr key={opening.id}><td><strong>{opening.title}</strong><small>{opening.location || 'Location not specified'}</small></td><td>{opening.company}</td><td><span className={`recruitment-status recruitment-status--${opening.status.toLowerCase()}`}>{opening.status}</span></td><td>{opening._count?.applications ?? 0}</td></tr>
            ))}</tbody></table></div>
          ) : <EmptyState title="No Job Openings" description="Create a job opening to begin." />}
        </section>
        <section className="recruitment-panel recruitment-applications">
          <div className="recruitment-panel__header"><div><p className="eyebrow">Candidate management</p><h2>Applications</h2></div></div>
          {applications.data?.applications.length ? (
            <div className="recruitment-table-scroll"><table className="recruitment-table recruitment-candidate-table"><thead><tr><th>Candidate</th><th>Student ID</th><th>Applied job</th><th>Status</th><th>Resume</th></tr></thead><tbody>{applications.data.applications.map((application) => (
              <tr key={application.id}><td><strong>{application.applicantName}</strong><small>{application.applicantEmail}</small></td><td>{application.student.studentProfile?.studentId ?? application.student.id}</td><td><strong>{application.jobOpening.title}</strong></td><td><select className="recruitment-status-select" value={application.status} onChange={(event) => updateStatus.mutate({ id: application.id, status: event.target.value as ApplicationStatus })}><option value="NEW">New</option><option value="UNDER_REVIEW">Under review</option><option value="SHORTLISTED">Shortlisted</option><option value="REJECTED">Rejected</option><option value="SELECTED">Selected</option></select></td><td>{application.resumeOriginalName}</td></tr>
            ))}</tbody></table></div>
          ) : <EmptyState title="No Applications Yet" description="Applications will appear here once students or tutors apply." />}
        </section>
      </section>
    </div>
  );
}

function TutorOpportunities() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<TutorOpeningDraft>(emptyTutorOpening);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const published = useQuery({
    queryKey: ['tutor-opportunities'],
    queryFn: () => api<{ openings: Opening[] }>('/tutor/opportunities'),
  });
  const managed = useQuery({
    queryKey: ['tutor-managed-opportunities'],
    queryFn: () => api<{ openings: Opening[] }>('/tutor/opportunities/managed/openings'),
  });
  const applications = useQuery({
    queryKey: ['tutor-opportunity-applications'],
    queryFn: () => api<{ applications: Array<{ id: string; createdAt: string; status: ApplicationStatus; jobOpening: { title: string; company: string } }> }>('/tutor/opportunities/applications'),
  });
  const saveOpening = useMutation({
    mutationFn: () => {
      const input = {
        ...draft,
        skills: draft.skills.split(',').map((skill) => skill.trim()).filter(Boolean),
        closesAt: draft.closesAt ? new Date(`${draft.closesAt}T23:59:59`).toISOString() : null,
        vacancies: 1,
      };
      return api<{ opening: Opening }>(
        editingId
          ? `/tutor/opportunities/managed/openings/${editingId}`
          : '/tutor/opportunities/managed/openings',
        { method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(input) },
      );
    },
    onSuccess: async () => {
      setNotice(editingId ? 'Your job opening was updated.' : 'Your job opening was saved.');
      setDraft(emptyTutorOpening);
      setEditingId(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tutor-managed-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-opportunities'] }),
      ]);
    },
  });
  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'publish' | 'close' }) =>
      api(`/tutor/opportunities/managed/openings/${id}/${status}`, { method: 'POST' }),
    onSuccess: async () => {
      setNotice('Job opening status updated.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tutor-managed-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-opportunities'] }),
      ]);
    },
  });
  const removeOpening = useMutation({
    mutationFn: (id: string) => api(`/tutor/opportunities/managed/openings/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Your job opening was closed.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tutor-managed-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-opportunities'] }),
      ]);
    },
  });
  const editOpening = (opening: Opening) => {
    setNotice('');
    setEditingId(opening.id);
    setDraft({
      title: opening.title,
      company: opening.company,
      description: opening.description,
      externalUrl: opening.externalUrl,
      location: opening.location,
      jobType: opening.jobType,
      workMode: opening.workMode,
      qualifications: opening.qualifications,
      experienceLevel: opening.experienceLevel,
      skills: opening.skills.join(', '),
      closesAt: opening.closesAt ? new Date(opening.closesAt).toISOString().slice(0, 10) : '',
      status: opening.status,
    });
  };
  const submitError = saveOpening.error ?? changeStatus.error ?? removeOpening.error;
  return <div className="portal-layout">
    <PortalSidebar role="TUTOR" />
    <section className="portal-content recruitment-page">
      <PageHeader title="Job & Career Opportunities" backTo="/tutor" breadcrumbs={['Tutor', 'Career Opportunities']} />
      <p className="recruitment-subtitle">Create and manage your own openings. Published roles are visible to eligible Students and Tutors.</p>
      {notice && <p className="notice notice-success" role="status">{notice}</p>}
      {submitError && <p className="notice notice-error" role="alert">{errorText(submitError)}</p>}
      <section className="recruitment-panel">
        <div className="recruitment-panel__header"><div><p className="eyebrow">Your recruitment posts</p><h2>{editingId ? 'Edit Job Opening' : 'Create Job Opening'}</h2></div></div>
        <form className="recruitment-editor__body" onSubmit={(event) => { event.preventDefault(); saveOpening.mutate(); }}>
          <div className="recruitment-form-grid">
            <label className="field"><span>Job title</span><input className="input" required maxLength={160} value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
            <label className="field"><span>Company name</span><input className="input" required maxLength={160} value={draft.company} onChange={(event) => setDraft((current) => ({ ...current, company: event.target.value }))} /></label>
            <label className="field recruitment-form-span"><span>Description</span><textarea className="input" required maxLength={5000} value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} /></label>
            <label className="field recruitment-form-span"><span>Application link (HTTPS)</span><input className="input" type="url" required value={draft.externalUrl} onChange={(event) => setDraft((current) => ({ ...current, externalUrl: event.target.value }))} /></label>
            <label className="field"><span>Location</span><input className="input" maxLength={160} value={draft.location} onChange={(event) => setDraft((current) => ({ ...current, location: event.target.value }))} /></label>
            <label className="field"><span>Job type</span><select className="input" value={draft.jobType} onChange={(event) => setDraft((current) => ({ ...current, jobType: event.target.value }))}>{['Full-time', 'Part-time', 'Internship', 'Contract'].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field"><span>Work mode</span><select className="input" value={draft.workMode} onChange={(event) => setDraft((current) => ({ ...current, workMode: event.target.value }))}>{['On-site', 'Remote', 'Hybrid'].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field"><span>Experience level</span><select className="input" value={draft.experienceLevel} onChange={(event) => setDraft((current) => ({ ...current, experienceLevel: event.target.value }))}>{['Entry level', 'Mid level', 'Senior level', 'Lead / Director'].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field recruitment-form-span"><span>Qualifications</span><textarea className="input" maxLength={2000} value={draft.qualifications} onChange={(event) => setDraft((current) => ({ ...current, qualifications: event.target.value }))} /></label>
            <label className="field recruitment-form-span"><span>Skills (comma separated)</span><input className="input" maxLength={2000} value={draft.skills} onChange={(event) => setDraft((current) => ({ ...current, skills: event.target.value }))} /></label>
            <label className="field"><span>Application deadline</span><input className="input" type="date" value={draft.closesAt} onChange={(event) => setDraft((current) => ({ ...current, closesAt: event.target.value }))} /></label>
            <label className="field"><span>Publication status</span><select className="input" value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as JobStatus }))}><option value="DRAFT">Save as draft</option><option value="PUBLISHED">Publish now</option></select></label>
          </div>
          <div className="button-row">
            <Button disabled={saveOpening.isPending}>{saveOpening.isPending ? 'Saving…' : editingId ? 'Save Changes' : 'Save Opening'}</Button>
            {editingId && <Button type="button" variant="secondary" onClick={() => { setEditingId(null); setDraft(emptyTutorOpening); }}>Cancel Edit</Button>}
          </div>
        </form>
      </section>
      <section className="recruitment-panel recruitment-list-panel">
        <div className="recruitment-panel__header"><div><p className="eyebrow">Owned by you</p><h2>Manage My Openings</h2></div><span className="recruitment-record-count">{managed.data?.openings.length ?? 0} openings</span></div>
        {managed.isError && <p className="notice notice-error" role="alert">{errorText(managed.error)}</p>}
        {managed.isLoading ? <p className="loading">Loading your openings…</p> : managed.data?.openings.length ? <div className="recruitment-table-scroll">
          <table className="recruitment-table"><thead><tr><th>Opening</th><th>Company</th><th>Status</th><th>Applications</th><th>Actions</th></tr></thead><tbody>
            {managed.data.openings.map((opening) => <tr key={opening.id}>
              <td><strong>{opening.title}</strong><small>{opening.location || 'Location not specified'}</small></td>
              <td>{opening.company}</td><td><span className={`recruitment-status recruitment-status--${opening.status.toLowerCase()}`}>{opening.status}</span></td>
              <td>{opening._count?.applications ?? 0}</td>
              <td><div className="button-row">
                <Button type="button" variant="secondary" onClick={() => editOpening(opening)}>Edit</Button>
                {opening.status === 'PUBLISHED'
                  ? <Button type="button" variant="secondary" onClick={() => changeStatus.mutate({ id: opening.id, status: 'close' })}>Close</Button>
                  : <Button type="button" onClick={() => changeStatus.mutate({ id: opening.id, status: 'publish' })}>Publish</Button>}
                <Button type="button" variant="secondary" onClick={() => removeOpening.mutate(opening.id)}>Delete</Button>
              </div></td>
            </tr>)}
          </tbody></table>
        </div> : <EmptyState title="No Openings Yet" description="Create an opening above to share a role with Students and Tutors." />}
      </section>
      <section className="recruitment-panel">
        <div className="recruitment-panel__header"><div><p className="eyebrow">Discovery</p><h2>Published Opportunities</h2></div></div>
        {published.isError && <p className="notice notice-error" role="alert">{errorText(published.error)}</p>}
        {published.isLoading ? <p className="loading">Loading published opportunities…</p> : published.data?.openings.length ? <div className="student-career-grid">
          {published.data.openings.map((opening) => <article className="card student-career-card" key={opening.id}>
            <p className="eyebrow">{opening.company} · {opening.jobType} · {opening.workMode}</p>
            <h3>{opening.title}</h3>
            <p>{opening.location || 'Location not specified'}</p>
            <p>{opening.description}</p>
            <a className="button button-secondary" href={opening.externalUrl} target="_blank" rel="noopener noreferrer">View Application</a>
          </article>)}
        </div> : <EmptyState title="No Published Opportunities" description="Published openings will appear here." />}
      </section>
      <section className="recruitment-panel recruitment-applications">
        <div className="recruitment-panel__header"><div><p className="eyebrow">Your activity</p><h2>My Applications</h2></div></div>
        {applications.isError && <p className="notice notice-error" role="alert">{errorText(applications.error)}</p>}
        {applications.data?.applications.length ? <ul>{applications.data.applications.map((application) => <li key={application.id}>{application.jobOpening.title} · {application.jobOpening.company} · {application.status}</li>)}</ul>
          : <EmptyState title="No Applications" description="Applications you submit for published opportunities will appear here." />}
      </section>
    </section>
  </div>;
}

export function OpportunitiesPage() {
  const { user } = useAuth();
  if (user?.role === 'STUDENT') return <StudentOpportunities />;
  if (user?.role === 'TUTOR') return <TutorOpportunities />;
  if (user && (user.role === 'ORG_ADMIN' || isPlatformRole(user.role))) {
    const isSuper = isPlatformRole(user.role);
    const apiBase = isSuper ? '/super-admin/opportunities' : '/org-admin/opportunities';
    return <AdminOpportunities role={user.role === 'ORG_ADMIN' ? 'ORG_ADMIN' : user.role === 'COMPANY_ADMIN' ? 'COMPANY_ADMIN' : 'SUPER_ADMIN'} apiBase={apiBase} />;
  }
  return null;
}
