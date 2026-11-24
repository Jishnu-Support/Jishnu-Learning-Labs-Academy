import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppLink } from './app-link';
import { isExternalAppUrl } from '../lib/internal-navigation';

describe('AppLink', () => {
  it('uses React Router navigation for internal routes', () => {
    render(
      <MemoryRouter>
        <AppLink to="/student/courses">My Course</AppLink>
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: 'My Course' });
    expect(link).toHaveAttribute('href', '/student/courses');
    expect(link).not.toHaveAttribute('target');
  });

  it('uses a secure external link for external destinations', () => {
    render(
      <MemoryRouter>
        <AppLink to="https://meet.google.com/example">Join</AppLink>
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: 'Join' });
    expect(link).toHaveAttribute('href', 'https://meet.google.com/example');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('detects internal and external URLs', () => {
    expect(isExternalAppUrl('/student/courses')).toBe(false);
    expect(isExternalAppUrl('https://example.com/job')).toBe(true);
  });
});
