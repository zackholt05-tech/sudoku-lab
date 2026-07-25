'use client';

import { DIFFICULTIES, DIFFICULTY_LABEL } from '@/sudoku/types';
import { loadStats, loadUnlocked } from '@/lib/stats';
import { ACHIEVEMENTS } from '@/sudoku/achievements';
import { formatTime } from '@/sudoku/scoring';

export default function StatsPanel({ onClose }: { onClose: () => void }) {
  const stats = loadStats();
  const unlocked = new Set(loadUnlocked());

  return (
    <div className="overlay">
      <div className="overlay-card stats-card">
        <h2 className="overlay-title">Stats</h2>

        <table className="stats-table">
          <thead>
            <tr>
              <th />
              <th>Won</th>
              <th>Best</th>
              <th>Streak</th>
            </tr>
          </thead>
          <tbody>
            {DIFFICULTIES.map((d) => {
              const s = stats[d];
              return (
                <tr key={d}>
                  <td>{DIFFICULTY_LABEL[d]}</td>
                  <td>
                    {s.won}/{s.played}
                  </td>
                  <td>{s.bestMs != null ? formatTime(s.bestMs) : '—'}</td>
                  <td>{s.bestStreak}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="ach-grid">
          {ACHIEVEMENTS.map((a) => (
            <div key={a.id} className={`ach${unlocked.has(a.id) ? ' got' : ''}`} title={a.desc}>
              <i className="ach-pip" />
              <span>{a.name}</span>
            </div>
          ))}
        </div>

        <button className="btn btn-primary" onClick={onClose} type="button">
          Close
        </button>
      </div>
    </div>
  );
}
