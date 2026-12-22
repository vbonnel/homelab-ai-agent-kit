// agent-kit: managed file. `kit docs upgrade` replaces it with the kit's newest version;
// delete this line to keep your own version instead.
import { paints, scene, type Point } from '../scene.ts';

export const capacity = 100;
export const start = 40;
/** Minutes until the tank is full. */
export const minutes = (litres: number, flow: number) => (capacity - litres) / flow;
export const words = (litres: number, flow: number) =>
	litres >= capacity ? 'The tank is full: 100 L.' : `${litres} L in the tank. Full in ${minutes(litres, flow)} min.`;

export function picture(litres: number, pouring = false) {
	const { faces, ground, box, tube, lines } = scene({ cy: 88, scale: 1.2 });
	const x = -22, y = -16, w = 44, d = 32, h = 44, level = (h * litres) / capacity;
	const glass = (points: Point[]) => lines([points], 'var(--ill-steel-2)');
	ground(100, 76);
	glass([[x, y + d, 0], [x, y + d, h], [x + w, y + d, h], [x + w, y + d, 0]]); // behind the water
	if (pouring) tube(0, 0, level, 1.6, h + 10 - level, paints.water);
	if (level) box(x, y, 0, w, d, level, paints.water);
	if (pouring) tube(0, 0, level, 1.6, h + 10 - level, paints.water);
	glass([[x, y, 0], [x, y, h], [x + w, y, h], [x + w, y, 0]]); // in front of it
	glass([[x, y, h], [x, y + d, h]]);
	glass([[x + w, y, h], [x + w, y + d, h], [x + w, y + d, 0]]);
	tube(0, 0, h + 10, 3.4, 7, paints.steel);
	return faces;
}
