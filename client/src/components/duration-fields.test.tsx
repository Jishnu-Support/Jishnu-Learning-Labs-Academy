import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DurationFields } from './duration-fields';

describe('DurationFields', () => {
  it('combines hours and minutes into the existing minutes value', () => {
    const onChange = vi.fn();
    render(<DurationFields value="30" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Duration (hours)'), { target: { value: '1' } });

    expect(onChange).toHaveBeenCalledWith('90');
  });

  it('keeps an optional duration empty until a value is entered', () => {
    const onChange = vi.fn();
    render(<DurationFields value="" optional onChange={onChange} label="Practice time limit" />);

    fireEvent.change(screen.getByLabelText('Practice time limit (minutes)'), { target: { value: '15' } });

    expect(onChange).toHaveBeenCalledWith('15');
    expect(screen.getByLabelText('Practice time limit (hours)')).toHaveValue(null);
  });

  it('warns when a duration exceeds the existing 24-hour limit', () => {
    const onChange = vi.fn();
    const { rerender } = render(<DurationFields value="1440" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Duration (minutes)'), { target: { value: '1' } });

    expect(onChange).toHaveBeenCalledWith('1441');
    rerender(<DurationFields value="1441" onChange={onChange} />);
    expect(screen.getByRole('alert')).toHaveTextContent('between 1 minute and 24 hours');
  });
});
