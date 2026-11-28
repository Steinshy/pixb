(() => {
  const root = document.documentElement;
  const storageKey = 'pixb-web-theme';
  const darkQuery = '(prefers-color-scheme: dark)';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const isDark = () => {
    const chosen = root.dataset.theme;
    return chosen ? chosen === 'dark' : window.matchMedia(darkQuery).matches;
  };

  const updateThemeButton = () => {
    const button = document.querySelector('[data-theme-toggle]');
    if (!button) return;
    const dark = isDark();
    button.setAttribute('aria-pressed', String(dark));
    button.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
  };

  document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.classList.add('theme-changing');
    root.dataset.theme = next;
    window.setTimeout(() => root.classList.remove('theme-changing'), 340);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // The selected theme still applies when storage is unavailable.
    }
    updateThemeButton();
  });

  window.matchMedia(darkQuery).addEventListener('change', updateThemeButton);
  updateThemeButton();

  if (!reducedMotion.matches && 'IntersectionObserver' in window) {
    const waiting = [...document.querySelectorAll('.reveal')].filter(
      (element) => element.getBoundingClientRect().top >= window.innerHeight - 60,
    );
    waiting.forEach((element) => element.setAttribute('data-waiting', ''));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.removeAttribute('data-waiting');
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: '-60px' },
    );
    waiting.forEach((element) => observer.observe(element));
  }

  document.querySelector('[data-copy]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const state = button.querySelector('.copy-state');
    const command = document.querySelector('[data-install-command]')?.textContent ?? '';
    try {
      await navigator.clipboard.writeText(command.trim());
      state.textContent = 'Copied';
    } catch {
      state.textContent = 'Couldn’t copy';
    }
    window.setTimeout(() => {
      state.textContent = 'Copy';
    }, 2200);
  });

  document.querySelectorAll('[data-year]').forEach((element) => {
    element.textContent = String(new Date().getFullYear());
  });
})();
