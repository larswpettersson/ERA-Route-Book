import type { Theme } from './theme';

interface Props { theme: Theme; disabled: boolean; onChange(theme: Theme): void }

// Switch with a sun on the knob in the light theme and a moon in the dark theme.
export default function ThemeToggle({ theme, disabled, onChange }: Props) {
  const dark = theme === 'dark';
  return (
    <button type="button" className="theme-toggle" role="switch" aria-checked={dark} aria-label="Dark theme"
            title="Switch between the light and the dark theme" disabled={disabled} onClick={() => onChange(dark ? 'light' : 'dark')}>
      <span className="knob" aria-hidden="true">
        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
          {dark
            ? <path d="M11.5 9A5 5 0 0 1 5 2.5a5 5 0 1 0 6.5 6.5z" />
            : <>
                <circle cx="7" cy="7" r="3" />
                <path d="M7 .5v2M7 11.5v2M.5 7h2M11.5 7h2M2.4 2.4l1.4 1.4M10.2 10.2l1.4 1.4M2.4 11.6l1.4-1.4M10.2 3.8l1.4-1.4" />
              </>}
        </svg>
      </span>
    </button>
  );
}
