'use client';

import type { Achievement } from '@/sudoku/achievements';

export default function AchievementToast({ achievement }: { achievement: Achievement }) {
  return (
    <div className="toast" role="status">
      <div className="toast-badge" aria-hidden />
      <div className="toast-text">
        <div className="toast-title">Achievement · {achievement.name}</div>
        <div className="toast-desc">{achievement.desc}</div>
      </div>
    </div>
  );
}
