// agent-kit: managed file. `kit docs upgrade` replaces it with the kit's newest version;
// delete this line to keep your own version instead.
// Start-up, playback and small helpers shared by every illustration.

/** Register an illustration's element once. `setup` runs for each one on the page: look things
 * up inside `root` only, and pass `signal` to every addEventListener (it cleans up by itself). */
export function illustration(tag: string, setup: (root: HTMLElement, signal: AbortSignal) => void) {
	if (customElements.get(tag)) return;
	customElements.define(tag, class extends HTMLElement {
		private life?: AbortController;
		connectedCallback() {
			this.life?.abort();
			this.life = new AbortController();
			setup(this, this.life.signal);
			this.toggleAttribute('data-ready', true); // shows the controls
		}
		disconnectedCallback() { this.life?.abort(); }
	});
}

type Playback = {
	/** Move on by `dt` seconds and draw. Return false when the end is reached. */
	advance: (dt: number) => boolean;
	/** Go back to the start: called when Play is pressed on a picture that is not under way. */
	restart: () => void;
};

/** The Play button: Simulate -> Pause -> Resume. It never starts by itself, stops off screen and
 * in a hidden tab, and never catches up on the time spent there. */
export function playback(root: HTMLElement, signal: AbortSignal, { advance, restart }: Playback) {
	const button = root.querySelector<HTMLButtonElement>('[data-play]')!;
	let state: 'idle' | 'playing' | 'paused' = 'idle';
	let visible = false, frame = 0, last: number | undefined;

	function tick(now: number) {
		frame = 0;
		const dt = last === undefined ? 0 : (now - last) / 1000;
		last = now;
		if (advance(dt)) sync();
		else set('idle');
	}
	function sync() {
		if (state === 'playing' && visible && !document.hidden && !signal.aborted) {
			if (!frame) frame = requestAnimationFrame(tick);
		} else {
			cancelAnimationFrame(frame);
			frame = 0;
			last = undefined;
		}
	}
	function set(next: typeof state) {
		state = next;
		button.textContent = button.dataset[{ idle: 'play', playing: 'pause', paused: 'resume' }[next]]!;
		sync();
	}
	const observer = new IntersectionObserver((entries) => {
		visible = entries[entries.length - 1].isIntersecting;
		sync();
	});
	observer.observe(root);
	document.addEventListener('visibilitychange', sync, { signal });
	button.addEventListener('click', () => {
		if (state === 'idle') restart();
		set(state === 'playing' ? 'paused' : 'playing');
	}, { signal });
	signal.addEventListener('abort', () => { observer.disconnect(); sync(); });
	set('idle');
	return {
		/** The reader moved the slider: stop there. Resume goes on from that point. */
		hold: (atEnd = false) => set(atEnd ? 'idle' : 'paused'),
		/** Reset, or another choice: the next Play starts from the beginning. */
		stop: () => set('idle'),
	};
}

/** Turn a row of choices (<Choices>) into "one at a time". */
export function choices(root: HTMLElement, signal: AbortSignal, change: (value: string) => void) {
	const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-choice]')];
	const select = (value: string) => {
		for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.choice === value));
	};
	for (const button of buttons) button.addEventListener('click', () => {
		select(button.dataset.choice!);
		change(button.dataset.choice!);
	}, { signal });
	return select;
}

/** Write the result line, only when it changes: screen readers read each change aloud. */
export function say(root: HTMLElement, text: string) {
	const line = root.querySelector('[role=status]')!;
	if (line.textContent !== text) line.textContent = text;
}

/** Show or hide a part of an SVG drawing. */
export function show(part: Element, visible: boolean) {
	part.setAttribute('display', visible ? 'inline' : 'none');
}
