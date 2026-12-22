// agent-kit: managed file. `kit docs upgrade` replaces it with the kit's newest version;
// delete this line to keep your own version instead.
export const load = 40; // kg, 1 metre from the pivot
export const start = 2; // metres from the pivot to the push
export const unit = 55; // drawing units for one metre of the long side
/** The push that balances the load, in kg: load x its distance = push x its distance. */
export const push = (metres: number) => load / metres;
export const words = (metres: number) =>
	`Pushing ${metres} m from the pivot, ${Math.round(push(metres) * 10) / 10} kg balances ${load} kg.`;
