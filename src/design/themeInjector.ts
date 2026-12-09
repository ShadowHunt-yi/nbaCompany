import type { TeamColors } from '@/domain';

export function injectTeamTheme(colors: TeamColors): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--accent-team', colors.primary);
  root.setProperty('--accent-team-secondary', colors.secondary);
  root.setProperty('--accent-team-soft', colors.softTint);
}
