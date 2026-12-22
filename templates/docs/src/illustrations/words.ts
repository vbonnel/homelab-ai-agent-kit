// agent-kit: managed file. `kit docs upgrade` replaces it with the kit's newest version;
// delete this line to keep your own version instead.
// The words every illustration shares. The page's language decides (English for the others).
const words = {
	en: { open: 'Full screen', close: 'Close', play: 'Simulate', pause: 'Pause', resume: 'Resume', reset: 'Reset' },
	fr: { open: 'Plein écran', close: 'Fermer', play: 'Simuler', pause: 'Pause', resume: 'Reprendre', reset: 'Réinitialiser' },
};
export type Lang = keyof typeof words;
export const pick = (lang?: string): Lang => (lang?.toLowerCase().startsWith('fr') ? 'fr' : 'en');
export const wordsFor = (lang?: string) => words[pick(lang)];
