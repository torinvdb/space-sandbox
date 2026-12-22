// The rendered view behind the studio's panels. Each viewer runs in its own frame. A frame
// stays alive while the next one loads over it, so one place can turn into another.

const quiet = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export function createScenes({ onFrame, onStatus }) {
  // The scene asked for last, and the one last faded in. They differ while one loads.
  let current = null, showing = null, turn = 0;
  const host = () => document.querySelector('#stageHost');
  const live = (scene) => Boolean(scene?.frame.isConnected);

  /** Adds a hidden frame over whatever is showing. */
  function open(key, src, title) {
    const frame = document.createElement('iframe');
    if (quiet.matches) src = `${src.replace('turn=1', 'turn=0')}&t=0`;
    frame.src = src; frame.title = title; frame.className = 'incoming';
    const scene = { key, frame, shown: false };
    scene.loaded = new Promise((done, failed) => {
      frame.onload = async () => {
        onFrame?.(frame.contentWindow, frame);
        // Ready once the viewer has drawn a few frames.
        for (;;) {
          if (!frame.isConnected) return;
          const w = frame.contentWindow;
          if (w.__error) { failed(new Error(w.__error)); return; }
          if (w.__view && (w.__frames ?? 0) > 2) { done(w.__view); return; }
          await wait(60);
        }
      };
    });
    scene.loaded.catch(() => {});
    host().append(frame);
    return scene;
  }

  /** Fades a loaded frame in and drops the ones under it. */
  async function reveal(scene, ms) {
    if (!live(scene)) return;
    scene.frame.style.transitionDuration = `${quiet.matches ? 0 : ms}ms`;
    scene.frame.getBoundingClientRect();
    scene.frame.classList.remove('incoming');
    scene.shown = true; showing = scene;
    await wait(quiet.matches ? 0 : ms);
    for (const node of [...(host()?.children ?? [])]) if (node !== scene.frame && node.compareDocumentPosition(scene.frame) & Node.DOCUMENT_POSITION_FOLLOWING) node.remove();
  }

  return {
    get key() { return live(current) ? current.key : null; },
    get frame() { return live(current) ? current.frame : null; },
    get view() { return live(current) ? current.frame.contentWindow?.__view ?? null : null; },
    quiet: () => quiet.matches,
    /** Forgets the frames, for a page with no rendered view. The page itself removes them. */
    clear() { turn++; current = showing = null; },

    /**
     * Shows a viewer. If it is already showing, it stays and `same` is called on it.
     * leave(view) runs on the old viewer while the new one loads, enter(view, carried) on
     * the new one as it fades in, with whatever leave returned.
     */
    async show({ key, src, title, same, leave, enter, fade = 700 }) {
      // Going back to the view still on screen: drop the one that was loading over it.
      if (live(showing) && showing.key === key && current !== showing) { current?.frame.remove(); current = showing; turn++; onStatus?.(''); }
      if (live(current) && current.key === key) { const { loaded } = current; const v = await loaded; v.rest(false); same?.(v); return; }
      if (live(current) && !current.shown) current.frame.remove();
      const mine = ++turn, old = live(showing) ? showing : null;
      const next = current = open(key, src, title);
      onStatus?.(old ? '' : 'Loading the view');
      try {
        const leaving = old && leave && !quiet.matches ? leave(old.frame.contentWindow.__view) : null;
        // Leaving ends in a held picture, so a slow load only means a longer wait there.
        const carried = await leaving;
        if (mine === turn && !next.shown) onStatus?.('Loading the view');
        if (live(old)) old.frame.contentWindow.__view?.rest(true);
        const view = await next.loaded;
        if (mine !== turn) { next.frame.remove(); return; }
        onStatus?.('');
        const revealed = reveal(next, fade);
        await enter?.(view, carried ?? null);
        await revealed;
      } catch (err) {
        if (mine === turn) onStatus?.(err.message);
        if (live(old)) old.frame.contentWindow.__view?.rest(false);
      }
    },
  };
}
