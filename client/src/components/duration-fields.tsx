type Props = {
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
  label?: string;
};

export function DurationFields({ value, onChange, optional = false, label = 'Duration' }: Props) {
  const totalMinutes = value === '' ? null : Number(value);
  const hours = totalMinutes === null ? '' : String(Math.floor(totalMinutes / 60));
  const minutes = totalMinutes === null ? '' : String(totalMinutes % 60);
  const invalid = totalMinutes !== null && (totalMinutes < 1 || totalMinutes > 1440);

  function updateHours(raw: string) {
    if (raw === '' && optional) {
      onChange('');
      return;
    }
    const nextHours = Number(raw || 0);
    const nextMinutes = nextHours >= 24 ? 0 : Number(minutes || 0);
    onChange(String(nextHours * 60 + nextMinutes));
  }

  function updateMinutes(raw: string) {
    if (raw === '' && optional && !hours) {
      onChange('');
      return;
    }
    const nextHours = Number(hours || 0);
    onChange(String(nextHours * 60 + Number(raw || 0)));
  }

  return <>
    <label className="field">
      <span>{label} (hours)</span>
      <input className="input" type="number" min={0} max={24} step={1} value={hours} onChange={(event) => updateHours(event.target.value)} placeholder={optional ? 'No limit' : '0'} />
    </label>
    <label className="field">
      <span>{label} (minutes)</span>
      <input className="input" type="number" min={0} max={59} step={1} value={minutes} onChange={(event) => updateMinutes(event.target.value)} placeholder={optional ? 'No limit' : '0'} />
    </label>
    {invalid && <p className="notice notice-error duration-field-error" role="alert">Enter a duration between 1 minute and 24 hours.</p>}
  </>;
}
