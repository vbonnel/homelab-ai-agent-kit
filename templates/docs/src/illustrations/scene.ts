// agent-kit: managed file. `kit docs upgrade` replaces it with the kit's newest version;
// delete this line to keep your own version instead.
// 3D without a 3D library: a fixed camera turns boxes and round shapes into SVG paths. The same
// code draws the picture when the site is built, in the browser and on paper.
//
// Axes: x to the right, y away from the viewer, z up. One fixed view: turned 330°, 30° above.
// Nothing is sorted for you: draw what is behind first (large y, small x), then from the bottom up.
// `depth(x, y)` gives a number to sort by, largest first.
export type Point = [number, number, number];
export type Face = { d: string; fill: string; stroke: string; opacity?: number };
export type Paint = readonly [string, string, string]; // top, front, right side

const paint = (name: string): Paint => [`var(--ill-${name}-1)`, `var(--ill-${name}-2)`, `var(--ill-${name}-3)`];
export const paints = {
	blue: paint('blue'), amber: paint('amber'), green: paint('green'), red: paint('red'),
	steel: paint('steel'), wood: paint('wood'), brass: paint('brass'), water: paint('water'), base: paint('base'),
};

type View = { cx?: number; cy?: number; scale?: number };

/** A new empty scene. `cx`, `cy`: where the point 0,0,0 lands in the drawing (200 x 126 units). */
export function scene({ cx = 100, cy = 81, scale = 1 }: View = {}) {
	const yaw = (330 * Math.PI) / 180, tilt = (30 * Math.PI) / 180;
	const c = Math.cos(yaw), s = Math.sin(yaw), h = Math.sin(tilt), v = Math.cos(tilt);
	const faces: Face[] = [];
	const round = (n: number) => +n.toFixed(2);

	/** Where a 3D point lands in the drawing: for a label or an arrow. */
	const at = ([x, y, z]: Point): [number, number] =>
		[round(cx + scale * (c * x - s * y)), round(cy - scale * (h * (s * x + c * y) + v * z))];
	const depth = (x: number, y: number) => s * x + c * y;
	const outline = (points: Point[]) => 'M' + points.map((p) => at(p).join(' ')).join('L') + 'Z';

	function face(points: Point[], fill: string, stroke = 'none', opacity?: number) {
		faces.push({ d: outline(points), fill, stroke, opacity });
	}
	function lines(segments: Point[][], stroke = 'var(--ill-grid)') {
		faces.push({ d: segments.map((line) => 'M' + line.map((p) => at(p).join(' ')).join('L')).join(''), fill: 'none', stroke });
	}
	/** A box: its near corner side is x..x+w, y..y+d, from z up. */
	function box(x: number, y: number, z: number, w: number, d: number, height: number, p: Paint, opacity?: number) {
		const X = x + w, Y = y + d, Z = z + height;
		face([[x, y, z], [X, y, z], [X, y, Z], [x, y, Z]], p[1], p[2], opacity);
		face([[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]], p[2], p[2], opacity);
		face([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], p[0], p[1], opacity);
	}
	/** A round shape standing on z: a cylinder, or a cone when `top` (its upper radius) differs. */
	function tube(x: number, y: number, z: number, radius: number, height: number, p: Paint, top = radius) {
		const near = Math.PI - yaw, bands = 4, steps = 4; // the visible half, left to right
		const ring = (r: number, level: number, from: number, to: number, n: number): Point[] =>
			Array.from({ length: n + 1 }, (_, i) => {
				const t = from + ((to - from) * i) / n;
				return [x + r * Math.cos(t), y + r * Math.sin(t), level];
			});
		for (let i = 0; i < bands; i++) {
			const from = near + (Math.PI * i) / bands, to = near + (Math.PI * (i + 1)) / bands;
			const fill = `color-mix(in srgb, ${p[2]} ${[15, 0, 45, 100][i]}%, ${p[1]})`;
			face([...ring(radius, z, from, to, steps), ...ring(top, z + height, from, to, steps).reverse()], fill, fill);
		}
		if (top > 0) face(ring(top, z + height, 0, 2 * Math.PI, 24), p[0], p[1]);
	}
	/** The ground: a dark plate with a grid, its top at z = 0. */
	function ground(width = 120, length = 100, cell = 10) {
		const x = width / 2, y = length / 2;
		box(-x, -y, -3, width, length, 3, paints.base);
		const grid: Point[][] = [];
		for (let i = -Math.ceil(x / cell - 1) * cell; i < x; i += cell) grid.push([[i, -y, 0], [i, y, 0]]);
		for (let i = -Math.ceil(y / cell - 1) * cell; i < y; i += cell) grid.push([[-x, i, 0], [x, i, 0]]);
		lines(grid);
	}
	return { faces, at, depth, face, lines, box, tube, ground };
}

/** Redraw a <Scene>. Paths are reused, so a slider or an animation stays smooth. */
export function redraw(svg: SVGElement, faces: Face[]) {
	const group = svg.querySelector('[data-faces]')!;
	while (group.childElementCount > faces.length) group.lastElementChild!.remove();
	faces.forEach((face, i) => {
		const path = group.children[i] ?? group.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
		for (const name of ['d', 'fill', 'stroke', 'opacity'] as const) {
			const value = face[name];
			if (value === undefined) path.removeAttribute(name);
			else if (path.getAttribute(name) !== String(value)) path.setAttribute(name, String(value));
		}
	});
}
