import type { Task, TaskState } from './production-data';

export const taskStateLabel: Record<TaskState, string> = {
  Planned: 'Planned', Ready: 'Ready', Running: 'Running', Paused: 'Paused',
  Blocked: 'Blocked', 'Awaiting QC': 'Awaiting QC', Complete: 'Complete', Canceled: 'Canceled',
};

const short: Record<string, string> = { sr: 'Take off', cut: 'Cut', route: 'End mill', assembly: 'Assemble', vinyl: 'Vinyl' };

export function StationTrack({ tasks, size = 'sm' }: { tasks: Task[]; size?: 'sm' | 'lg' }) {
  if (size === 'sm') return <span className="station-track small" aria-label={tasks.map(t => `${t.operation}: ${taskStateLabel[t.state]}`).join(', ')}>{tasks.map(t => <span key={t.id} className={`station-segment ${t.state.toLowerCase().replaceAll(' ', '-')}`} title={`${t.operation}: ${taskStateLabel[t.state]}`} />)}</span>;
  return <ol className="station-track large" style={{ gridTemplateColumns: `repeat(${tasks.length},minmax(0,1fr))` }}>{tasks.map((task, index) => <li key={task.id}><span className={`station-segment ${task.state.toLowerCase().replaceAll(' ', '-')}`} /><span><strong>{index + 1}. {short[task.id.split('-').at(-1) || ''] ?? task.operation}</strong><small>{taskStateLabel[task.state]}</small></span></li>)}</ol>;
}

export function currentStation(tasks: Task[]) {
  return tasks.find(task => task.state === 'Running') ?? tasks.find(task => task.state === 'Ready') ?? null;
}
