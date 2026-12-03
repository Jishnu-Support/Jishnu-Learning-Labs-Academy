import { useEffect, useState } from 'react';
import {
  Activity, Award, Bell, BookOpen, BookOpenCheck, BookPlus, BriefcaseBusiness, CalendarCheck, CalendarDays, ChevronDown,
  ChartNoAxesColumn, CheckCircle2, ClipboardCheck, ClipboardList, CreditCard, FileQuestion, Gamepad2,
  GraduationCap, LayoutDashboard, LibraryBig, Menu, NotebookPen, Palette, ShieldCheck, Sparkles,
  Star, Upload, UserCheck, UserPlus, Users, WalletCards, X, SlidersHorizontal, type LucideIcon,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import type { Role } from '../types';
import { BrandLogo } from './brand-logo';

type PortalLink = { href: string; label: string; group?: string };
type OrgAdminGroupId = 'students' | 'tutors' | 'learning' | 'profile';
type OrgAdminMenuGroup = {
  id: OrgAdminGroupId;
  label: string;
  icon: LucideIcon;
  links: PortalLink[];
};
type OrgAdminMenuEntry = { type: 'link'; link: PortalLink } | { type: 'group'; group: OrgAdminMenuGroup };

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
  'Teaching Library': LibraryBig,
  'Platform Teaching Library': LibraryBig,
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

const orgAdminGroups: OrgAdminMenuGroup[] = [
  {
    id: 'students',
    label: 'Students',
    icon: Users,
    links: [
      { href: '/org-admin/students', label: 'Student Details' },
      { href: '/org-admin/students/register', label: 'Register Student' },
    ],
  },
  {
    id: 'tutors',
    label: 'Tutors',
    icon: GraduationCap,
    links: [
      { href: '/org-admin/tutors', label: 'Tutor Details' },
      { href: '/org-admin/tutors/pending', label: 'Pending Tutors' },
      { href: '/org-admin/create-tutor', label: 'Create Tutor' },
      { href: '/org-admin/tutor-ratings', label: 'Tutor Ratings' },
    ],
  },
  {
    id: 'learning',
    label: 'Publish & Learning',
    icon: BookOpenCheck,
    links: [
      { href: '/org-admin/learning/assessments', label: 'Assessments' },
      { href: '/org-admin/learning/questions', label: 'Practice Q/A' },
      { href: '/org-admin/learning/games', label: 'Learning Games' },
      { href: '/org-admin/media', label: 'Upload Media' },
      { href: '/org-admin/teaching-library', label: 'Teaching Library' },
      { href: '/org-admin/learning/reports', label: 'Assessment Reports' },
      { href: '/org-admin/materials', label: 'Publish Study Materials' },
    ],
  },
  {
    id: 'profile',
    label: 'My Profile',
    icon: ShieldCheck,
    links: [
      { href: '/my-profile', label: 'My Profile Details' },
      { href: '/org-admin/payments', label: 'Payments' },
    ],
  },
];

const orgAdminMenu: OrgAdminMenuEntry[] = [
  { type: 'link', link: { href: '/org-admin', label: 'Overview' } },
  { type: 'group', group: orgAdminGroups[0] },
  { type: 'group', group: orgAdminGroups[1] },
  { type: 'link', link: { href: '/org-admin/courses', label: 'Courses' } },
  { type: 'link', link: { href: '/org-admin/opportunities', label: 'Job Openings' } },
  { type: 'group', group: orgAdminGroups[2] },
  { type: 'group', group: orgAdminGroups[3] },
  { type: 'link', link: { href: '/org-admin/approvals', label: 'My Approvals' } },
  { type: 'link', link: { href: '/org-admin/library', label: 'Library' } },
  { type: 'link', link: { href: '/org-admin/sessions', label: 'Experts Session' } },
  { type: 'link', link: { href: '/notifications', label: 'Notifications' } },
  { type: 'link', link: { href: '/org-admin/edit-customize', label: 'Edit & Customize' } },
];

const linksByRole: Partial<Record<Role, PortalLink[]>> = {
  TUTOR: [
    { href: '/tutor', label: 'Dashboard' },
    { href: '/tutor/courses', label: 'My Course' },
    { href: '/tutor/library', label: 'Reference Books' },
    { href: '/tutor/teaching-library', label: 'Teaching Library' },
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
    { href: '/student/teaching-library', label: 'Teaching Library' },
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
    { href: '/super-admin/platform-library', label: 'Platform Teaching Library' },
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
      : role === 'ORG_ADMIN'
        ? []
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
  const navigationLabel = role === 'ORG_ADMIN' ? 'Organization Admin' : role === 'TUTOR' ? 'Tutor' : role.replace('_', ' ');

  return (
    <>
      <button type="button" className="sidebar-toggle" aria-label="Open navigation" onClick={() => setIsOpen((current) => !current)}>
        <Menu size={18} aria-hidden="true" />
      </button>
      {isOpen && <button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setIsOpen(false)} />}
      <aside className={`portal-sidebar ${isOpen ? 'open' : ''}`} aria-label={`${navigationLabel} navigation`}>
        <div className="sidebar-header">
          <BrandLogo className="sidebar-logo" />
          <button type="button" className="sidebar-close" aria-label="Close navigation" onClick={() => setIsOpen(false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="eyebrow">WORKSPACE</p>
        <nav className={`sidebar-menu${role === 'ORG_ADMIN' ? ' org-admin-sidebar-menu' : ''}`}>
          {role === 'ORG_ADMIN' ? (
            <OrgAdminNavigation pathname={pathname} onNavigate={() => setIsOpen(false)} />
          ) : (
            <>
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
            </>
          )}
        </nav>
      </aside>
    </>
  );
}

function OrgAdminNavigation({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  const activeGroup = orgAdminGroups.find((group) => group.links.some((link) => isOrgAdminLinkActive(pathname, link.href)));
  const [openGroupId, setOpenGroupId] = useState<OrgAdminGroupId | null>(() => activeGroup?.id ?? null);

  useEffect(() => {
    setOpenGroupId(activeGroup?.id ?? null);
  }, [pathname, activeGroup?.id]);

  return (
    <>
      {orgAdminMenu.map((entry) => {
        if (entry.type === 'link') {
          const { href, label } = entry.link;
          return (
            <NavLink
              key={href}
              end={href !== '/org-admin/library'}
              to={href}
              aria-label={label}
              title={label}
              onClick={onNavigate}
            >
              <span className="sidebar-link-content">
                <span className="sidebar-icon-pill"><IconForLink label={label} /></span>
                <span className="sidebar-link-label">{label}</span>
              </span>
            </NavLink>
          );
        }

        const { group } = entry;
        const isExpanded = openGroupId === group.id;
        const hasActiveChild = activeGroup?.id === group.id;
        const GroupIcon = group.icon;
        const submenuId = `org-admin-sidebar-${group.id}`;

        return (
          <div className={`org-admin-nav-group${hasActiveChild ? ' has-active-child' : ''}`} key={group.id}>
            <button
              type="button"
              className="org-admin-group-toggle"
              aria-label={group.label}
              aria-expanded={isExpanded}
              aria-controls={submenuId}
              onClick={() => setOpenGroupId(isExpanded ? null : group.id)}
            >
              <span className="sidebar-icon-pill"><GroupIcon size={18} strokeWidth={1.8} aria-hidden="true" /></span>
              <span className="org-admin-group-label">{group.label}</span>
              <ChevronDown className="org-admin-group-chevron" size={16} aria-hidden="true" />
            </button>
            <div
              id={submenuId}
              className={`org-admin-submenu${isExpanded ? ' expanded' : ''}`}
              aria-hidden={!isExpanded}
              inert={!isExpanded}
            >
              <div className="org-admin-submenu-inner">
                {group.links.map((link) => (
                  <NavLink
                    key={link.href}
                    end={link.href !== '/org-admin/library'}
                    to={link.href}
                    aria-label={link.label}
                    title={link.label}
                    onClick={onNavigate}
                    className="org-admin-submenu-link"
                  >
                    <span className="sidebar-link-content">
                      <span className="sidebar-icon-pill"><IconForLink label={link.label} /></span>
                      <span className="sidebar-link-label">{link.label}</span>
                    </span>
                  </NavLink>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

function isOrgAdminLinkActive(pathname: string, href: string) {
  return pathname === href || (href === '/org-admin/library' && pathname.startsWith(`${href}/`));
}

function IconForLink({ label }: { label: string }) {
  const Icon = iconByLabel[label] ?? LayoutDashboard;
  return <Icon size={20} strokeWidth={1.8} aria-hidden="true" />;
}
