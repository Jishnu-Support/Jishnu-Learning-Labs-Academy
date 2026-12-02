import { useEffect, useState } from 'react';
import { Activity, BookOpen, CheckCircle2, ChevronRight, Flame, Gamepad2, GraduationCap, Route } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

type ProgressValue = { completed: number; total: number; percentage: number };
type ProgressData = { lesson: ProgressValue; check: ProgressValue; lab: ProgressValue; course: ProgressValue; path: ProgressValue };
type StreakData = { current: number; longest: number; increasedToday: boolean; week: Array<{ date: string; done: boolean; today: boolean; future: boolean }> };
type AchievementData = { certificateCount: number; completedCourses: number; passedAssessments: number; certificates: Array<{ id: string; course: { title: string }; issuedAt: string; isSample: boolean }> };

export function AnimatedNumber({ value }: { value: number }) {
  const [displayValue, setDisplayValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplayValue(value);
      return;
    }
    const startedAt = performance.now();
    let frame = 0;
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / 650);
      setDisplayValue(Math.round(value * progress));
      if (progress < 1) frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);
  return <>{displayValue}</>;
}

const progressItems = [
  { key: 'lesson', label: 'Lesson', Icon: BookOpen },
  { key: 'check', label: 'Check', Icon: CheckCircle2 },
  { key: 'lab', label: 'Lab', Icon: Gamepad2 },
  { key: 'course', label: 'Course', Icon: GraduationCap },
  { key: 'path', label: 'Path', Icon: Route },
] as const;

export function StudentProgressCard() {
  const [range, setRange] = useState<'all' | 'week' | 'month'>('all');
  const progress = useQuery({
    queryKey: ['student-dashboard-progress', range],
    queryFn: () => api<ProgressData>(`/student/progress?range=${range}`),
  });
  return <section className="card dashboard-widget progress-widget">
    <div className="dashboard-widget-heading"><div><p className="eyebrow">YOUR LEARNING</p><h2>Progress</h2></div>
      <label className="progress-range">Time period<select value={range} onChange={(event) => {
        const nextRange = event.target.value;
        if (nextRange === 'all' || nextRange === 'week' || nextRange === 'month') setRange(nextRange);
      }}><option value="all">All time</option><option value="week">This week</option><option value="month">This month</option></select></label>
      <Link className="dashboard-icon-link" to="/student/knowledge" aria-label="Open Track My Knowledge"><ChevronRight size={20} /></Link>
    </div>
    {progress.isError && <p className="notice notice-error" role="alert">Progress could not be loaded.</p>}
    <div className="progress-bars" aria-label="Learning progress categories">
      {progressItems.map(({ key, label, Icon }, index) => {
        const value = progress.data?.[key] ?? { completed: 0, total: 0, percentage: 0 };
        const percent = Math.min(100, Math.max(0, value.percentage));
        const unit = `${label.toLowerCase()}${value.total === 1 ? '' : 's'}`;
        const progressDescription = `${value.completed} of ${value.total} ${unit} · ${percent}%`;
        return <div className="progress-item" key={`${key}-${range}-${progress.isSuccess ? 'ready' : 'loading'}`} title={progressDescription}>
          <div className="progress-track"><div className="progress-fill" style={{ height: `${percent}%`, animationDelay: `${index * 100}ms` }} /></div>
          <span className="progress-badge"><Icon size={16} aria-hidden="true" /></span>
          <span className="progress-label">{label}</span>
          <span className="progress-tooltip">{progressDescription}</span>
        </div>;
      })}
    </div>
    {progress.isLoading && <p className="muted">Loading your learning progress…</p>}
  </section>;
}

export function StreakCard() {
  const [celebrated, setCelebrated] = useState(false);
  const streak = useQuery({ queryKey: ['my-streak'], queryFn: () => api<{ streak: StreakData }>('/streak/me') });
  const value = streak.data?.streak;
  useEffect(() => {
    if (!value?.increasedToday) return;
    const today = value.week.find((day) => day.today)?.date;
    if (!today || window.localStorage.getItem('jll-streak-celebrated') === today) return;
    window.localStorage.setItem('jll-streak-celebrated', today);
    setCelebrated(true);
  }, [value]);
  return <section className="card dashboard-widget streak-widget">
    <div className="streak-total"><span className="streak-flame"><Flame size={28} fill="currentColor" aria-hidden="true" /></span><div><strong><AnimatedNumber value={value?.current ?? 0} /></strong><span>Current streak</span></div></div>
    <p className="streak-longest">Longest streak: <strong><AnimatedNumber value={value?.longest ?? 0} /> days</strong></p>
    <div className="streak-week" aria-label="Activity this week">
      {(value?.week ?? []).map((day, index) => <span key={day.date} className={`streak-day${day.done ? ' done' : ''}${day.today ? ' today' : ''}${day.future ? ' future' : ''}`} style={{ animationDelay: `${index * 70}ms` }} title={`${day.date}${day.done ? ' · activity completed' : ''}`}>{new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(`${day.date}T12:00:00Z`))}</span>)}
    </div>
    {celebrated && <span className="streak-celebration" aria-label="Streak extended today" role="status">✦</span>}
    {streak.isError && <p className="notice notice-error" role="alert">Streak could not be loaded.</p>}
  </section>;
}

export function StudentAchievementsCard() {
  const achievements = useQuery({
    queryKey: ['student-achievements'],
    queryFn: () => api<AchievementData>('/student/achievements'),
  });
  const data = achievements.data;
  const issuedCertificates = data?.certificates.filter(({ isSample }) => !isSample) ?? [];
  return <section className="card dashboard-widget achievements-widget">
    <div className="dashboard-widget-heading"><div><p className="eyebrow">MILESTONES</p><h2>Achievements</h2></div>
      <Link className="dashboard-icon-link" to="/student/achievement" aria-label="View My Achievement"><ChevronRight size={20} /></Link>
    </div>
    <div className="achievement-count"><Activity size={21} aria-hidden="true" /><strong><AnimatedNumber value={data?.certificateCount ?? 0} /></strong><span>certificates earned</span></div>
    {issuedCertificates.length ? <ul className="achievement-mini-list">{issuedCertificates.slice(0, 3).map((certificate) => <li key={certificate.id}><span className="achievement-mini-thumb"><GraduationCap size={16} /></span><span>{certificate.course.title}</span></li>)}</ul> : <p className="muted">Complete a course to earn your first certificate.</p>}
    {achievements.isError && <p className="notice notice-error" role="alert">Achievements could not be loaded.</p>}
    <Link className="text-link" to="/student/achievement">View My Achievement</Link>
  </section>;
}
