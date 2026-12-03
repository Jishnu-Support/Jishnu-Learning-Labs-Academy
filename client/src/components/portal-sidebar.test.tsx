import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { PortalSidebar } from './portal-sidebar';

function CurrentPath() {
  const { pathname } = useLocation();
  return <output aria-label="Current path">{pathname}</output>;
}

function renderSidebar(path = '/org-admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PortalSidebar role="ORG_ADMIN" />
      <CurrentPath />
    </MemoryRouter>,
  );
}

describe('Organization Admin sidebar', () => {
  it('groups existing pages and opens the active group on direct navigation', () => {
    renderSidebar('/org-admin/students/register');

    expect(screen.getByRole('button', { name: /Students/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Register Student' })).toHaveAttribute('href', '/org-admin/students/register');
    expect(screen.getByRole('link', { name: 'Register Student' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Student Details' })).toHaveAttribute('href', '/org-admin/students');
    expect(screen.getByRole('link', { name: 'Payments', hidden: true })).toHaveAttribute('href', '/org-admin/payments');
    expect(screen.getByRole('link', { name: 'My Profile Details', hidden: true })).toHaveAttribute('href', '/my-profile');
  });

  it('allows one group to be expanded at a time and collapses it on a second click', () => {
    renderSidebar();

    const students = screen.getByRole('button', { name: /Students/ });
    fireEvent.click(students);
    expect(students).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Student Details' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tutors/ }));
    expect(students).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /Tutors/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('link', { name: 'Student Details' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tutors/ }));
    expect(screen.getByRole('button', { name: /Tutors/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps every current Organization Admin destination available exactly once', () => {
    renderSidebar();

    const expectedPaths = [
      ['/org-admin', 'Overview'],
      ['/org-admin/students', 'Student Details'],
      ['/org-admin/students/register', 'Register Student'],
      ['/org-admin/tutors', 'Tutor Details'],
      ['/org-admin/tutors/pending', 'Pending Tutors'],
      ['/org-admin/create-tutor', 'Create Tutor'],
      ['/org-admin/tutor-ratings', 'Tutor Ratings'],
      ['/org-admin/courses', 'Courses'],
      ['/org-admin/opportunities', 'Job Openings'],
      ['/org-admin/learning/assessments', 'Assessments'],
      ['/org-admin/learning/questions', 'Practice Q/A'],
      ['/org-admin/learning/games', 'Learning Games'],
      ['/org-admin/media', 'Upload Media'],
      ['/org-admin/learning/reports', 'Assessment Reports'],
      ['/org-admin/materials', 'Publish Study Materials'],
      ['/org-admin/payments', 'Payments'],
      ['/my-profile', 'My Profile Details'],
      ['/org-admin/approvals', 'My Approvals'],
      ['/org-admin/library', 'Library'],
      ['/org-admin/sessions', 'Experts Session'],
      ['/notifications', 'Notifications'],
      ['/org-admin/edit-customize', 'Edit & Customize'],
    ] as const;

    const links = screen.getAllByRole('link', { hidden: true });
    for (const [href, label] of expectedPaths) {
      const matchingLinks = links.filter((link) => link.getAttribute('href') === href);
      expect(matchingLinks).toHaveLength(1);
      expect(matchingLinks[0]).toHaveTextContent(label);
    }
  });

  it('closes the mobile drawer after selecting a submenu destination', () => {
    renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const sidebar = screen.getByRole('complementary', { name: 'Organization Admin navigation' });
    expect(sidebar).toHaveClass('open');

    fireEvent.click(screen.getByRole('button', { name: /Students/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Register Student' }));

    expect(screen.getByLabelText('Current path')).toHaveTextContent('/org-admin/students/register');
    expect(sidebar).not.toHaveClass('open');
  });

  it('keeps Super Admin and Tutor navigation separate', () => {
    const tutorView = render(
      <MemoryRouter initialEntries={['/tutor']}>
        <PortalSidebar role="TUTOR" />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/tutor');
    expect(screen.getByRole('link', { name: 'My Course' })).toHaveAttribute('href', '/tutor/courses');
    expect(screen.queryByRole('button', { name: /Publish & Learning/ })).not.toBeInTheDocument();

    tutorView.unmount();
    render(
      <MemoryRouter initialEntries={['/super-admin/dashboard']}>
        <PortalSidebar role="SUPER_ADMIN" />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/super-admin/dashboard');
    expect(screen.getByRole('link', { name: 'Organizations' })).toHaveAttribute('href', '/super-admin/organizations');
    expect(screen.queryByRole('button', { name: /Students/ })).not.toBeInTheDocument();
  });
});
