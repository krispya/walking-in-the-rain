/** The same as index.html has, for when the one from there is gone. */
function createSpinner() {
  const element = document.createElement('div');
  element.className = 'loading';
  element.setAttribute('role', 'progressbar');
  element.append(document.createElement('i'), document.createElement('span'));
  return element;
}

/**
 * A spinner and a percentage, shown over the canvas until the first frame is ready. The spinner is in
 * the page from the start, and turns by itself until there is something to count.
 * The percentage counts pieces of work out of `expected`, a guess made before the models
 * have named their images. It is only ever allowed to rise.
 */
export function showLoading(parent: HTMLElement, expected: number) {
  const element = parent.querySelector('.loading') ?? parent.appendChild(createSpinner());
  const label = element.querySelector('span')!;
  let total = 0;
  let finished = 0;
  let shown = 0;

  function update() {
    shown = Math.max(shown, Math.floor((100 * finished) / Math.max(total, expected)));
    label.textContent = `${shown}%`;
    element.setAttribute('aria-valuenow', String(shown));
  }
  update();

  return {
    /** Counts a piece of work towards the percentage. */
    track: <T>(work: Promise<T>): Promise<T> => {
      total++;
      const count = () => {
        finished++;
        update();
      };
      work.then(count, count);
      return work;
    },
    remove: () => element.remove(),
  };
}
