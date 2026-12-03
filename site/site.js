(() => {
  const root = document.documentElement;
  const storageKey = 'pixb-web-theme';
  const darkQuery = '(prefers-color-scheme: dark)';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Code blocks are indented in the HTML like everything else; strip that indent (and the blank
  // first and last lines) so the displayed and copied text starts at column 0.
  document.querySelectorAll('pre > code').forEach((code) => {
    const lines = code.textContent.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    const indent = Math.min(
      ...lines.filter((line) => line.trim()).map((line) => line.search(/\S/)),
    );
    code.textContent = lines.map((line) => line.slice(indent)).join('\n');
  });

  // Code blocks scroll sideways: mark the ones with more code off to the right so the CSS can
  // fade that edge. docs.js calls this for blocks it creates or reveals later.
  const watched = new WeakSet();
  window.pixbWatchCode = (pre) => {
    if (watched.has(pre)) return;
    watched.add(pre);
    const update = () =>
      pre.toggleAttribute(
        'data-more',
        pre.scrollWidth - pre.clientWidth - pre.scrollLeft > 1 ||
          pre.scrollHeight - pre.clientHeight - pre.scrollTop > 1,
      );
    pre.addEventListener('scroll', update, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(update).observe(pre);
    new MutationObserver(update).observe(pre, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    document.fonts?.ready.then(update);
    update();
  };
  document.querySelectorAll('pre').forEach(window.pixbWatchCode);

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

  const lightbox = document.querySelector('[data-lightbox-dialog]');
  const shots = [...document.querySelectorAll('[data-lightbox]')];
  if (lightbox && shots.length && typeof lightbox.showModal === 'function') {
    const image = lightbox.querySelector('[data-lightbox-image]');
    const caption = lightbox.querySelector('[data-lightbox-caption]');
    const counter = lightbox.querySelector('[data-lightbox-counter]');
    const morphName = 'lightbox-shot';
    let index = 0;
    let transition = null;

    lightbox.querySelectorAll('[data-lightbox-step]').forEach((button) => {
      button.hidden = shots.length < 2;
    });

    const thumbAt = (position) => shots[position].querySelector('img');
    const canMorph = () => 'startViewTransition' in document && !reducedMotion.matches;
    const isVisible = (element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
    };

    const show = async (position) => {
      index = (position + shots.length) % shots.length;
      const shot = shots[index];
      image.src = shot.href;
      image.alt = thumbAt(index).alt;
      const figcaption = shot.closest('figure')?.querySelector('figcaption');
      caption.replaceChildren(...(figcaption ? figcaption.cloneNode(true).childNodes : []));
      counter.textContent = `${index + 1} / ${shots.length}`;
      try {
        await image.decode();
      } catch {
        // A newer image replaced this one, or it failed to load; the dialog still opens.
      }
    };

    // Runs a dialog change as a view transition that morphs `from` into `to`.
    const morph = async (from, to, update) => {
      from.style.viewTransitionName = morphName;
      lightbox.dataset.morph = '';
      transition = document.startViewTransition(async () => {
        from.style.viewTransitionName = '';
        to.style.viewTransitionName = morphName;
        await update();
      });
      // A skipped transition (hidden tab, Escape) rejects `ready`; the update still runs.
      transition.ready.catch(() => {});
      try {
        await transition.finished;
      } catch {
        // The update itself failed; the cleanup below leaves a usable state.
      } finally {
        from.style.viewTransitionName = '';
        to.style.viewTransitionName = '';
        delete lightbox.dataset.morph;
        transition = null;
      }
    };

    // One open, close or step at a time; overlapping clicks and keys are ignored.
    let busy = false;
    const exclusive = (action) => async (argument) => {
      if (busy) return;
      busy = true;
      try {
        await action(argument);
      } finally {
        busy = false;
      }
    };

    const open = exclusive(async (position) => {
      if (lightbox.open) return;
      const thumb = thumbAt(position);
      if (canMorph() && isVisible(thumb)) {
        await morph(thumb, image, async () => {
          await show(position);
          lightbox.showModal();
        });
        return;
      }
      await show(position);
      lightbox.showModal();
    });

    const close = exclusive(async () => {
      if (!lightbox.open) return;
      const thumb = thumbAt(index);
      if (canMorph() && isVisible(thumb)) {
        await morph(image, thumb, () => lightbox.close());
      }
      if (lightbox.open) lightbox.close();
    });

    const step = exclusive(async (offset) => {
      if (!lightbox.open || shots.length < 2) return;
      if (canMorph()) {
        await morph(image, image, () => show(index + offset));
        return;
      }
      await show(index + offset);
      if (!reducedMotion.matches) {
        image.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
      }
    });

    shots.forEach((shot, position) => {
      shot.addEventListener('click', (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        open(position);
      });
    });

    lightbox.addEventListener('click', (event) => {
      const stepButton = event.target.closest('[data-lightbox-step]');
      if (stepButton) step(Number(stepButton.dataset.lightboxStep));
      else close();
    });

    lightbox.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === 'ArrowRight') step(1);
      else return;
      event.preventDefault();
    });

    lightbox.addEventListener('cancel', (event) => {
      // Escape mid-change finishes it instantly and lets the dialog close natively.
      if (transition) transition.skipTransition();
      if (busy) return;
      event.preventDefault();
      close();
    });
  }

  // Hero headline: the last word rolls out and the next rolls in while the line is on screen.
  // It rests on "files." (and stays there with reduced motion).
  const swap = document.querySelector('[data-swap]');
  if (swap) {
    const slots = [...swap.querySelectorAll('.swap-word')];
    const WORDS = ['photos', 'videos', 'documents', 'files'];
    const HOLD_MS = 1800;
    const LAST = WORDS.length - 1;
    let index = LAST;
    let front = 0;
    let onScreen = false;
    let timer = 0;
    const show = (next) => {
      const leaving = slots[front];
      front = 1 - front;
      index = next;
      slots[front].textContent = `${WORDS[index]}.`;
      leaving.dataset.state = 'out';
      slots[front].dataset.state = 'in';
    };
    const rest = () => {
      slots[front].textContent = `${WORDS[LAST]}.`;
      slots[front].dataset.state = 'rest';
      slots[1 - front].dataset.state = 'idle';
      index = LAST;
    };
    const schedule = () => {
      window.clearTimeout(timer);
      if (reducedMotion.matches) {
        if (index !== LAST || slots[front].dataset.state !== 'rest') rest();
        return;
      }
      if (!onScreen) return;
      timer = window.setTimeout(() => {
        show((index + 1) % WORDS.length);
        schedule();
      }, HOLD_MS);
    };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        schedule();
      }).observe(swap);
    }
    reducedMotion.addEventListener('change', schedule);
  }

  document.querySelectorAll('[data-year]').forEach((element) => {
    element.textContent = String(new Date().getFullYear());
  });
})();
