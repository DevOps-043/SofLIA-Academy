import { flushSync } from 'react-dom';

let activeTransition: ViewTransition | undefined;

export function transitionTheme(nextTheme: 'light' | 'dark', updateTheme: () => void) {
  if (typeof document === 'undefined') {
    updateTheme();
    return;
  }

  const root = document.documentElement;
  if (activeTransition) {
    activeTransition.skipTransition();
    activeTransition = undefined;
    delete root.dataset.themeTransition;
  }

  if (
    !document.startViewTransition ||
    document.hidden ||
    root.classList.contains(nextTheme) ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    updateTheme();
    return;
  }

  const transition = document.startViewTransition(() => {
    if (activeTransition !== transition) return;

    // Capture the final palette and theme-dependent React elements together.
    root.dataset.themeTransition = 'capture';
    flushSync(updateTheme);
  });
  activeTransition = transition;

  function finish() {
    if (activeTransition !== transition) return;
    activeTransition = undefined;
    delete root.dataset.themeTransition;
  }

  void transition.ready.then(() => {
    if (activeTransition === transition) root.dataset.themeTransition = 'sweep';
  }, () => {
    // The browser can skip capture, for example when the viewport is resized.
  });
  void transition.finished.then(finish, finish);
}
