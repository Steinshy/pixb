export const themeModes = ['light', 'dark', 'system'] as const;
export type ThemeMode = (typeof themeModes)[number];
export const themeBackgrounds = { light: '#f5f2eb', dark: '#0f0f0f' } as const;

export function isThemeMode(value: unknown): value is ThemeMode {
  return themeModes.some((theme) => theme === value);
}
