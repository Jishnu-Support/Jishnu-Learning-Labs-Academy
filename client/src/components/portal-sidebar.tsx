import { useEffect, useState } from 'react';
import {
  Activity, Award, Bell, BookOpen, BookOpenCheck, BookPlus, BriefcaseBusiness, CalendarCheck, CalendarDays,
  ChartNoAxesColumn, CheckCircle2, ClipboardCheck, ClipboardList, CreditCard, FileQuestion, Gamepad2,
  GraduationCap, LayoutDashboard, LibraryBig, Menu, NotebookPen, Palette, ShieldCheck, Sparkles,
  Star, Upload, UserCheck, UserPlus, Users, WalletCards, X, SlidersHorizontal, type LucideIcon,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import type { Role } from '../types';
import { BrandLogo } from './brand-logo';

type PortalLink = { href: string; label: string; group?: string };

const iconByLabel: Record<string, LucideIcon> = {
  Overview: LayoutDashboard,
  Dashboard: LayoutDashboard,
  'My Approvals': ClipboardCheck,
  Payments: WalletCards,
  'My Course': BookOpenCheck,
  'My Courses': BookOpenCheck,
  'Enroll New Courses': BookPlus,
  Courses: BookOpen,
  'Job Openings': BriefcaseBusiness,
  'Pending Tutors': UserCheck,
  'Create Tutor': UserPlus,
  'Student Details': Users,
  'Register Student': UserPlus,
  'Tutor Details': GraduationCap,
  'Tutor Ratings': Star,
  'Publish Study Materials': NotebookPen,
  'Reference Books': LibraryBig,
  'Experts Session': CalendarDays,
  'Expert Sessions': CalendarDays,
  'Upload Media': Upload,
  'Practice Q/A': Activity,
  'Learning Games': Gamepad2,
  Assessments: ClipboardList,
  'Assessment Reports': ChartNoAxesColumn,
  'My Completed Courses': CheckCircle2,
  Opportunities: BriefcaseBusiness,
  'Job Opportunities': BriefcaseBusiness,
  'Question Paper Generator': FileQuestion,
  'My Attendance': CalendarCheck,
  'My Certificates': Award,
  'My Achievement': Award,
  'Track My Knowledge': Sparkles,
  'Pay My Fee': CreditCard,
  Notifications: Bell,
  'My Profile': ShieldCheck,
  Games: Palette,
  Audit: ShieldCheck,
  Organizations: Users,
  'Edit & Customize': SlidersHorizontal,
};

const linksByRole: Partial<Record<Role, PortalLink[]>> = {
  ORG_ADMIN: [
    { href: '/org-admin', label: 'Overview' },
    { href: '/org-admin/approvals', label: 'My Approvals' },
    { href: '/org-admin/payments', label: 'Payments' },
    { href: '/org-admin/courses', label: 'Courses' },
    { href: '/org-admin/opportunities', label: 'Job Openings' },
    { href: '/org-admin/edit-customize', label: 'Edit & Customize' },
    { href: '/org-admin/tutors/pending', label: 'Pending Tutors' },
    { href: '/org-admin/create-tutor', label: 'Create Tutor' },
    { href: '/org-admin/students', label: 'Student Details' },
    { href: '/org-admin/students/register', label: 'Register Student' },
    { href: '/org-admin/tutors', label: 'Tutor Details' },
    { href: '/org-admin/tutor-ratings', label: 'Tutor Ratings' },
    { href: '/org-admin/materials', label: 'Publish Study Materials' },
    { href: '/org-admin/library', label: 'Reference Books' },
    { href: '/org-admin/sessions', label: 'Experts Session' },
    { href: '/org-admin/media', label: 'Upload Media' },
    { href: '/org-admin/learning/questions', label: 'Practice Q/A' },
    { href: '/org-admin/learning/games', label: 'Learning Games' },
    { href: '/org-admin/learning/assessments', label: 'Assessments' },
    { href: '/org-admin/learning/reports', label: 'Assessment Reports' },
  ],
  TUTOR: [
    { href: '/tutor', label: 'Dashboard' },
    { href: '/tutor/courses', label: 'My Course' },
    { href: '/tutor/library', label: 'Reference Books' },
    { href: '/tutor/games', label: 'Games' },
    { href: '/tutor/sessions', label: 'Expert Sessions' },
    { href: '/tutor/opportunities', label: 'Job Opportunities' },
    { href: '/tutor/learning/games', label: 'Learning Games' },
    { href: '/my-profile', label: 'My Profile' },
  ],
  STUDENT: [
    { href: '/student', label: 'Dashboard' },
    { href: '/student/courses', label: 'My Courses' },
    { href: '/student/enroll-courses', label: 'Enroll New Courses' },
    { href: '/student/completed-courses', label: 'My Completed Courses' },
    { href: '/student/opportunities', label: 'Opportunities' },
    { href: '/student/question-paper', label: 'Question Paper Generator' },
    { href: '/student/library', label: 'Reference Books' },
    { href: '/student/attendance', label: 'My Attendance' },
    { href: '/student/achievement', label: 'My Achievement' },
    { href: '/student/knowledge', label: 'Track My Knowledge' },
    { href: '/student/payments', label: 'Pay My Fee' },
    { href: '/my-profile', label: 'My Profile' },
  ],
  SUPER_ADMIN: [
    { href: '/super-admin/dashboard', label: 'Overview' },
    { href: '/super-admin/approvals', label: 'My Approvals' },
    { href: '/super-admin/payments', label: 'Payments' },
    { href: '/super-admin/organizations', label: 'Organizations' },
    { href: '/super-admin/courses', label: 'Courses' },
    { href: '/super-admin/opportunities', label: 'Job Openings' },
    { href: '/super-admin/edit-customize', label: 'Edit & Customize' },
    { href: '/super-admin/audit', label: 'Audit' },
    { href: '/super-admin/learning/games', label: 'Learning Games' },
  ],
};

export function PortalSidebar({ role }: { role: Role }) {
  const { pathname } = useLocation();
  const links = role === 'STUDENT'
    ? [...(linksByRole[role] ?? [])]
    : role === 'TUTOR'
      ? [...(linksByRole[role] ?? [])]
      : [...(linksByRole[role] ?? []), { href: '/notifications', label: 'Notifications' }, { href: '/my-profile', label: 'My Profile' }];
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setIsOpen(false);
  }, [role]);

  if (!links) return null;

  const ungroupedLinks = links.filter((link) => !link.group);
  const groupedLinks = new Map<string, PortalLink[]>();
  for (const link of links) {
    if (link.group) {
      if (!groupedLinks.has(link.group)) groupedLinks.set(link.group, []);
      groupedLinks.get(link.group)?.push(link);
    }
  }
  const linkTo = (href: string) => href === '/student/knowledge' && pathname === '/student/track-my-knowledge'
    ? '/student/track-my-knowledge'
    : href;

  return (
    <>
      <button type="button" className="sidebar-toggle" aria-label="Open navigation" onClick={() => setIsOpen((current) => !current)}>
        <Menu size={18} aria-hidden="true" />
      </button>
      {isOpen && <button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setIsOpen(false)} />}
      <aside className={`portal-sidebar ${isOpen ? 'open' : ''}`} aria-label={`${role === 'TUTOR' ? 'Tutor' : role.replace('_', ' ')} navigation`}>
        <div className="sidebar-header">
          <BrandLogo className="sidebar-logo" />
          <button type="button" className="sidebar-close" aria-label="Close navigation" onClick={() => setIsOpen(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="eyebrow">WORKSPACE</p>
        <nav className="sidebar-menu">
          {ungroupedLinks.map((link) => (
            <NavLink key={link.href} end={link.href === '/tutor' || link.href === `/${role.toLowerCase().replace('_', '-')}` || link.href === '/student/knowledge'} to={linkTo(link.href)} onClick={() => setIsOpen(false)}>
              <span className="sidebar-link-content">
                <span className="sidebar-icon-pill"><IconForLink label={link.label} /></span>
                <span className="sidebar-link-label">{link.label}</span>
              </span>
            </NavLink>
          ))}
          {Array.from(groupedLinks.entries()).map(([group, groupLinks]) => (
            <div key={group} className="sidebar-group">
              <span className="sidebar-group-label">{group}</span>
              {groupLinks.map((link) => (
                <NavLink key={link.href} end={link.href === '/tutor' || link.href === `/${role.toLowerCase().replace('_', '-')}` || link.href === '/student/knowledge'} to={linkTo(link.href)} onClick={() => setIsOpen(false)}>
                  <span className="sidebar-link-content">
                    <span className="sidebar-icon-pill"><IconForLink label={link.label} /></span>
                    <span className="sidebar-link-label">{link.label}</span>
                  </span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}

function IconForLink({ label }: { label: string }) {
  const Icon = iconByLabel[label] ?? LayoutDashboard;
  return <Icon size={20} strokeWidth={1.8} aria-hidden="true" />;
}
