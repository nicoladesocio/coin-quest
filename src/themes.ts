import type { ThemeId } from './types';

export const themeDetails: Record<ThemeId, { name: string; subtitle: string }> = {
  'metal-slug': { name: 'Metal Slug', subtitle: 'Missione Natale' },
  'puzzle-bobble': { name: 'Puzzle Bobble', subtitle: 'Mode bubble' },
  tetris: { name: 'Tetris', subtitle: 'Block party' },
  'space-invaders': { name: 'Space Invaders', subtitle: 'Deep space' },
  'pac-man': { name: 'Pac-Man', subtitle: 'Catelli Coin rush' },
};

export function themeName(theme: ThemeId) {
  return themeDetails[theme]?.name || theme;
}
