// agent-kit: managed file. `kit docs upgrade` replaces it with the kit's newest version;
// delete this line to keep your own version instead.
// The facts and the picture, with no page access: used when the site is built, in the browser and
// in tests, so all three always agree.
import { paints, scene } from '../scene.ts';

export const start = 3;
export const most = 5;
export const words = (count: number) => `${count} ${count > 1 ? 'blocks' : 'block'}: ${count * 10} cm tall.`;

export function picture(count: number) {
	const { faces, ground, box } = scene({ cy: 90, scale: 1.3 });
	ground(80, 60);
	for (let i = 0; i < count; i++) box(-12, -10, i * 10, 24, 20, 10, i % 2 ? paints.amber : paints.blue);
	return faces;
}
