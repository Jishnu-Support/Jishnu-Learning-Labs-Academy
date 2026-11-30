import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DailyWisdomCards } from './daily-wisdom-cards';

describe('Daily wisdom carousel', () => {
  afterEach(() => vi.useRealTimers());

  it('switches between quote and Thirukural and restarts the six-second timer on manual selection', () => {
    vi.useFakeTimers();
    render(<DailyWisdomCards />);
    expect(screen.getByText('Motivation Quote of the Day')).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(5_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Show motivation quote' }));
    act(() => { vi.advanceTimersByTime(5_999); });
    expect(screen.getByText('Motivation Quote of the Day')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText('Thirukural of the Day')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous daily inspiration' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next daily inspiration' })).toBeInTheDocument();
  });
});
