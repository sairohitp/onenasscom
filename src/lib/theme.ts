// Light, dark or follow the device. Kept in this browser so the first paint is right, and on the account so it follows the person.
export type Theme = 'light' | 'dark' | 'system';
const media = () => matchMedia('(prefers-color-scheme: dark)');
let current: Theme = (localStorage.getItem('theme') as Theme) || 'system';

function paint() { document.documentElement.classList.toggle('dark', current === 'dark' || (current === 'system' && media().matches)); }
export function applyTheme(t: Theme = current) { current = t; localStorage.setItem('theme', t); paint(); }
export const theme = () => current;
media().addEventListener('change', () => { if (current === 'system') paint(); });
paint();
