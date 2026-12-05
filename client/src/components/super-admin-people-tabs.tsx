import { NavLink } from 'react-router-dom';

export function SuperAdminPeopleTabs() {
  return (
    <nav className="super-admin-people-tabs" aria-label="Organizations module">
      <NavLink end to="/super-admin/organizations">Organizations</NavLink>
      <NavLink to="/super-admin/organizations/tutors">Tutors</NavLink>
      <NavLink to="/super-admin/organizations/students">Students</NavLink>
    </nav>
  );
}
