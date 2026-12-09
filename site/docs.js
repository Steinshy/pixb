// Documentation pages: code copy, tabs, scroll-spy, config builder, API explorer,
// curl builder and search. Everything is local; nothing is sent anywhere. Pages stay readable
// without this script.
(() => {
  const prose = document.querySelector('[data-prose]');

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

  // ---------- Code blocks: header bar with a copy button ----------
  const LABELS = {
    sh: 'Terminal',
    env: '.env',
    json: 'JSON',
    http: 'HTTP request',
    yaml: 'YAML',
    caddy: 'Caddyfile',
    nginx: 'nginx',
  };
  // ---------- Code colours: one small tokenizer per language, run once per static block ----------
  // Each line becomes <span class="line">, so CSS can draw a shell prompt or mark a key line
  // without either reaching the copied text. Live outputs (curl and .env builders) stay plain.
  const COMMANDS = /^(docker|curl|node|git|ssh|sudo|mkdir|cd|cp|echo)\b/;
  const RULES = {
    sh: [
      ['cmt', /(?:^|\s)#.*$/],
      ['sched', /^[\d*/,-]+(?:\s+[\d*/,-]+){4}(?=\s)/],
      ['cmd', /^(?:sudo\s+)?[a-z][\w-]*(?:\s+(?:compose|image|exec|scripts\/[\w.]+))?/],
      ['str', /'[^']*'|"[^"]*"|https?:\/\/[^\s'"]+/],
      ['num', /\$\([^)]*\)|\$\w+/],
      ['key', /\b[A-Z_][A-Z0-9_]*(?==)/],
      ['op', /&&|\|\||\||>/],
      ['flag', /(?<=\s)--?[\w-]+(?:=\S*)?/],
      ['dim', /\\$/],
    ],
    env: [
      ['cmt', /^#.*$/],
      ['key', /^[A-Z_][A-Z0-9_]*(?==)/],
      ['str', /(?<==).+$/],
    ],
    yaml: [
      ['cmt', /(?:^|\s)#.*$/],
      ['key', /[\w.-]+(?=:(\s|$))/],
      ['str', /'[^']*'|"[^"]*"|`[^`]*`|(?<=:\s)[a-z][\w./@-]*$/i],
      ['num', /\b\d+(?:\.\d+)?s?\b/],
    ],
    conf: [
      ['cmt', /#.*$/],
      ['key', /^\s*[a-z_]+(?=\s)/],
      ['num', /\b\d+(?:\.\d+)?s?\b/],
      ['str', /\$\w+|https?:\/\/[^\s;]+/],
    ],
  };
  RULES.http = [
    ['cmd', /^[A-Z]+(?=\s)/],
    ['key', /^[\w-]+(?=:\s)/],
    ['str', /https?:\/\/\S+/],
  ];
  RULES.caddy = RULES.conf;
  RULES.nginx = RULES.conf;
  const tokenize = (line, rules) => {
    const out = [];
    let rest = line;
    while (rest) {
      let best = null;
      for (const [kind, re] of rules) {
        if (kind === 'cmd' && rest !== line) continue;
        const m = re.exec(rest);
        if (m && (!best || m.index < best.index)) best = { kind, index: m.index, text: m[0] };
      }
      if (!best || !best.text) {
        out.push(rest);
        break;
      }
      if (best.index) out.push(rest.slice(0, best.index));
      out.push(el('span', { className: `tok-${best.kind}`, textContent: best.text }));
      rest = rest.slice(best.index + best.text.length);
    }
    return out;
  };
  const highlightPre = (pre) => {
    const code = pre.querySelector('code');
    if (!code || pre.dataset.colored || code.matches('[data-curl-output], [data-env-output]'))
      return;
    pre.dataset.colored = '';
    const lang = pre.dataset.lang;
    if (lang === 'json') return colorJson(code);
    const rules = RULES[lang];
    const marks = (pre.dataset.highlight ?? '').split('|').filter(Boolean);
    let continued = false;
    const lines = code.textContent.split('\n').map((text, index) => {
      const command = lang === 'sh' && !continued && COMMANDS.test(text);
      const active = command ? rules : rules?.filter(([kind]) => kind !== 'cmd');
      const line = el('span', { className: 'line' }, ...(active ? tokenize(text, active) : [text]));
      if (command) line.classList.add('is-command');
      continued = lang === 'sh' && text.trimEnd().endsWith('\\');
      if (marks.some((mark) => text.includes(mark))) line.classList.add('is-marked');
      // A comment introduces a new step: give it room from the command above.
      if (lang === 'sh' && /^\s*#/.test(text) && index > 0) {
        line.classList.add('is-gap');
      }
      return line;
    });
    code.replaceChildren(...lines.flatMap((line, i) => (i ? ['\n', line] : [line])));
  };

  const enhancePre = (pre) => {
    if (pre.parentElement?.classList.contains('code-block')) return;
    highlightPre(pre);
    const state = el('span', { className: 'copy-state', textContent: 'Copy' });
    const icon = (paths) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = paths;
      return svg;
    };
    state.setAttribute('aria-hidden', 'true');
    const status = el('span', { className: 'sr-only' });
    status.setAttribute('role', 'status');
    const button = el(
      'button',
      { type: 'button', className: 'code-copy', ariaLabel: 'Copy code' },
      icon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>'),
      icon('<path d="m5 12 5 5 9-10"/>'),
      state,
    );
    let timer = 0;
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pre.textContent.trim());
        state.textContent = 'Copied';
        status.textContent = 'Copied to clipboard';
        button.dataset.done = '';
      } catch {
        state.textContent = 'Couldn’t copy';
        status.textContent = 'Couldn’t copy';
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        state.textContent = 'Copy';
        status.textContent = '';
        delete button.dataset.done;
      }, 2200);
    });
    // Long lines scroll sideways; on small screens a Wrap toggle shows them whole instead.
    const wrap = el('button', { type: 'button', className: 'code-wrap', textContent: 'Wrap' });
    wrap.setAttribute('aria-pressed', 'false');
    wrap.addEventListener('click', () => {
      const on = pre.classList.toggle('is-wrapped');
      wrap.setAttribute('aria-pressed', String(on));
    });
    const label = el('span', {
      className: 'code-label',
      textContent: pre.dataset.title ?? LABELS[pre.dataset.lang] ?? 'Code',
    });
    if (pre.dataset.lang === 'sh') {
      label.prepend(icon('<path d="m5 8 4 4-4 4"/><path d="M12 17h7"/>'));
    }
    const bar = el(
      'div',
      { className: 'code-bar' },
      label,
      el('span', { className: 'code-actions' }, wrap, button),
      status,
    );
    const wrapper = el('div', { className: 'code-block' });
    pre.replaceWith(wrapper);
    wrapper.append(bar, pre);
    window.pixbWatchCode?.(pre);
  };

  // ---------- JSON colours: keys, strings, numbers, booleans and null get their own tone ----------
  // Works on each text node, so <wbr> wrap points inside inline JSON stay where they are.
  const JSON_TOKEN =
    /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b/g;
  const colorJson = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach((text) => {
      const source = text.data;
      const parts = [];
      let last = 0;
      for (const match of source.matchAll(JSON_TOKEN)) {
        if (match.index > last) parts.push(source.slice(last, match.index));
        const [, str, colon, num, bool] = match;
        const kind = str ? (colon ? 'key' : 'str') : num ? 'num' : bool ? 'bool' : 'null';
        parts.push(el('span', { className: `json-${kind}`, textContent: str ?? match[0] }));
        if (colon) parts.push(colon);
        last = match.index + match[0].length;
      }
      if (!parts.length) return;
      if (last < source.length) parts.push(source.slice(last));
      text.replaceWith(...parts);
    });
  };

  // ---------- HTTP status codes in tables: coloured by class (2xx ok, 4xx client, 5xx server) ----------
  const TONES = { 2: 'ok', 3: 'info', 4: 'warn', 5: 'error' };
  const colorStatus = (cell) => {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const match = /^(\s*)([1-5](?:\d\d|xx))\b/.exec(text.data);
      if (!text.data.trim()) continue;
      if (!match) return;
      const status = el('span', { className: 'status', textContent: match[2] });
      status.dataset.tone = TONES[match[2][0]] ?? 'info';
      text.replaceWith(match[1], status, text.data.slice(match[0].length));
      return;
    }
  };

  if (prose) {
    prose.querySelectorAll('.table-wrap td:first-child').forEach(colorStatus);
    prose
      .querySelectorAll(':not(pre) > code')
      .forEach((code) => /^[{[]/.test(code.textContent.trim()) && colorJson(code));
    prose.querySelectorAll('pre').forEach((pre) => {
      if (!pre.closest('[hidden]')) enhancePre(pre);
    });

    // ---------- Heading anchors ----------
    prose.querySelectorAll('h2[id], h3[id]').forEach((heading) => {
      heading.append(
        el('a', {
          className: 'heading-anchor',
          href: `#${heading.id}`,
          textContent: '#',
          ariaLabel: `Link to ${heading.textContent.trim()}`,
        }),
      );
    });
  }

  // ---------- Tabs (consecutive [data-tab] blocks) ----------
  const tabGroups = [];
  document.querySelectorAll('[data-tab]').forEach((panel) => {
    const last = tabGroups[tabGroups.length - 1];
    if (last && last.at(-1).nextElementSibling === panel) last.push(panel);
    else tabGroups.push([panel]);
  });
  const selectTab = (tabs, target, focus = false) => {
    tabs.forEach(({ tab, panel }) => {
      const on = tab === target;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
      if (on) panel.querySelectorAll('pre').forEach(enhancePre);
    });
    const indicator = target.parentElement.querySelector('.tab-indicator');
    indicator.style.setProperty('--x', `${target.offsetLeft}px`);
    indicator.style.setProperty('--w', `${target.offsetWidth}px`);
    if (focus) target.focus();
  };
  const tabSets = tabGroups.map((panels, group) => {
    const list = el('div', { className: 'tablist', role: 'tablist' });
    const indicator = el('span', { className: 'tab-indicator' });
    indicator.setAttribute('aria-hidden', 'true');
    const tabs = panels.map((panel, i) => {
      const tab = el('button', {
        type: 'button',
        className: 'tab',
        role: 'tab',
        id: `tab-${group}-${i}`,
        textContent: panel.dataset.tabLabel,
      });
      tab.setAttribute('aria-controls', (panel.id ||= `panel-${group}-${i}`));
      panel.setAttribute('role', 'tabpanel');
      panel.tabIndex = 0;
      panel.setAttribute('aria-labelledby', tab.id);
      panel.classList.add('tabpanel');
      list.append(tab);
      return { tab, panel };
    });
    list.append(indicator);
    const wrap = el('div', { className: 'tabs' }, list);
    panels[0].before(wrap);
    panels.forEach((panel) => wrap.append(panel));
    list.addEventListener('keydown', (event) => {
      const at = tabs.findIndex(({ tab }) => tab === document.activeElement);
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (at < 0 || (!step && event.key !== 'Home' && event.key !== 'End')) return;
      event.preventDefault();
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : (at + step + tabs.length) % tabs.length;
      selectTab(tabs, tabs[next].tab, true);
    });
    tabs.forEach(({ tab }) => tab.addEventListener('click', () => selectTab(tabs, tab)));
    selectTab(tabs, tabs[0].tab);
    return tabs;
  });
  // Returns the element the URL hash points at, or null.
  const hashTarget = () => {
    try {
      return location.hash.length > 1
        ? document.getElementById(decodeURIComponent(location.hash.slice(1)))
        : null;
    } catch {
      return null;
    }
  };
  const revealHash = () => {
    const target = hashTarget();
    if (!target) return;
    const panel = target.closest('[role="tabpanel"]');
    const set = panel && tabSets.find((tabs) => tabs.some((item) => item.panel === panel));
    if (set && panel.hidden) {
      selectTab(set, set.find((item) => item.panel === panel).tab);
      target.scrollIntoView();
    }
  };
  window.addEventListener('hashchange', revealHash);
  revealHash();

  // The browser scrolls to the hash before this script reshapes the page (tabs, builders) and
  // before fonts load, so on a direct visit it can land in the wrong place or not move at all.
  // Scroll again once the layout settles, unless the reader has already scrolled, and move
  // focus to the target so keyboard users continue from there.
  let readerMoved = false;
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((type) =>
    window.addEventListener(type, () => (readerMoved = true), { once: true, passive: true }),
  );
  const settleHash = () => {
    const target = hashTarget();
    if (!target || readerMoved) return;
    target.scrollIntoView({ behavior: 'instant' });
  };
  const initialTarget = hashTarget();
  if (initialTarget) {
    initialTarget.tabIndex = -1;
    initialTarget.focus({ preventScroll: true });
    settleHash();
    window.addEventListener('load', settleHash, { once: true });
    document.fonts?.ready.then(settleHash);
  }
  const reselectTabs = () =>
    tabSets.forEach((tabs) => selectTab(tabs, tabs.find(({ tab }) => tab.tabIndex === 0).tab));
  document.fonts?.ready.then(reselectTabs);
  window.addEventListener('resize', reselectTabs);

  // ---------- Mobile menu ----------
  const menu = document.querySelector('.docs-menu');
  menu?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });

  // The page sections also go into the mobile menu and, where the right column is missing, the
  // sidebar, so every width has a way to jump around a long page.
  const tocNav = document.querySelector('.docs-toc nav');
  const sectionList = () => {
    const nav = tocNav.cloneNode(true);
    nav.setAttribute('aria-label', 'On this page sections');
    return [el('p', { className: 'docs-label mb-3', textContent: 'On this page' }), nav];
  };
  if (tocNav) {
    const body = menu?.querySelector('.docs-menu-body');
    if (body) {
      body.append(...sectionList());
      window.pixbWatchCode?.(body);
      // Close before the browser follows the link, so it scrolls to the final layout.
      body.addEventListener('click', (event) => {
        if (event.target.closest('a')) menu.open = false;
      });
    }
    const side = document.querySelector('.docs-side-desktop');
    if (side) side.append(el('div', { className: 'docs-toc-inline' }, ...sectionList()));
  }

  // ---------- Sticky header: border once the page scrolls under it ----------
  const header = document.querySelector('[data-docs-header]');
  if (header) {
    const stick = () => header.toggleAttribute('data-stuck', window.scrollY > 0);
    window.addEventListener('scroll', stick, { passive: true });
    stick();
  }

  // ---------- Scroll-spy ----------
  const tocLinks = [...document.querySelectorAll('nav[aria-label^="On this page"] a[href^="#"]')];
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const headings = [
      ...new Set(tocLinks.map((link) => document.getElementById(link.hash.slice(1)))),
    ].filter(Boolean);
    let current = null;
    // The current section is the last visible heading above the upper quarter of the viewport.
    const mark = () => {
      const line = window.innerHeight * 0.25;
      const shown = headings.filter((heading) => heading.getClientRects().length);
      const next =
        shown.filter((heading) => heading.getBoundingClientRect().top <= line).at(-1) ?? shown[0];
      if (next === current) return;
      current = next;
      tocLinks.forEach((link) => {
        if (link.hash.slice(1) === current?.id) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    const spy = new IntersectionObserver(mark, { rootMargin: '0px 0px -75% 0px' });
    headings.forEach((heading) => spy.observe(heading));
    mark();
  }

  // ---------- Config builder ----------
  const builder = document.querySelector('[data-config-builder]');
  if (builder) {
    builder.hidden = false;
    const output = builder.querySelector('[data-env-output]');
    const pre = output.parentElement;
    enhancePre(pre);
    const copy = pre.closest('.code-block').querySelector('.code-copy');
    const downloadEnv = builder.querySelector('[data-download-env]');
    const downloadCompose = builder.querySelector('[data-download-compose]');
    let envText = '';
    const inputs = Object.fromEntries(
      [...builder.querySelectorAll('[data-field]')].map((input) => [input.dataset.field, input]),
    );
    const COMPOSE = 'docker compose -f compose.production.yml';
    // Compose files from releases before 1.2.0 still need their separate init-config step.
    const commands = (version) => {
      const [major, minor] = version.split('.').map(Number);
      const legacy = /^\d/.test(version) && (major < 1 || (major === 1 && minor < 2));
      return [
        `${COMPOSE} pull`,
        ...(legacy ? [`${COMPOSE} run --rm --no-deps init-config`] : []),
        `${COMPOSE} up -d --wait${legacy ? ' app' : ''}`,
      ].join('\n');
    };

    const isAddress = (value) => {
      const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
      if (ipv4) return ipv4.slice(1).every((part) => Number(part) <= 255);
      if (value.includes(':')) return /^\[?[\da-f:.]+\]?$/i.test(value) && /[\da-f]/i.test(value);
      return /^[a-z\d]([a-z\d-]*[a-z\d])?(\.[a-z\d]([a-z\d-]*[a-z\d])?)*$/i.test(value);
    };
    const checks = {
      PUBLIC_URL(value) {
        let url;
        try {
          url = new URL(value);
        } catch {
          return ['', 'Enter a full address such as https://files.example.com.'];
        }
        if (!/^https?:$/.test(url.protocol)) return ['', 'Use an http or https address.'];
        if (url.username || url.password) return ['', 'Credentials aren’t allowed in the address.'];
        if (/[?#]/.test(value) || url.pathname !== '/')
          return [
            '',
            'Use a plain origin: no path, query or credentials. Subpaths aren’t supported.',
          ];
        return [url.origin, ''];
      },
      PIXB_BIND_ADDRESS: (value) =>
        isAddress(value)
          ? [value, '']
          : ['', 'Use an IPv4 address, an IPv6 address or a host name, such as 127.0.0.1.'],
      PIXB_PORT: (value) =>
        /^\d+$/.test(value) && +value >= 1 && +value <= 65535
          ? [String(+value), '']
          : ['', 'Use a port from 1 to 65535.'],
      PIXB_VERSION: (value) =>
        /^[\w.+-]+$/.test(value)
          ? [value, '']
          : ['', 'Use a version without spaces, such as 1.1.1.'],
    };
    const touched = new Set();
    const render = () => {
      const lines = [];
      let valid = true;
      for (const [name, input] of Object.entries(inputs)) {
        const raw = input.value.trim();
        const message = builder.querySelector(`[data-error="${name}"]`);
        let error = '';
        if (raw) {
          const [clean, problem] = checks[name](raw);
          error = problem;
          if (!problem) lines.push(`${name}=${clean}`);
        }
        if (error) valid = false;
        const show = error && touched.has(name);
        input.setAttribute('aria-invalid', String(Boolean(show)));
        message.textContent = show ? error : '';
      }
      const ready = valid && Boolean(inputs.PUBLIC_URL.value.trim());
      copy.disabled = !ready;
      downloadEnv.disabled = !ready;
      envText = ready
        ? `# PixB environment, from the docs .env builder.\n${lines.join('\n')}\n`
        : '';
      const version = inputs.PIXB_VERSION.value.trim().replace(/^v/, '');
      const pinned = version && /^[\w.+-]+$/.test(version);
      downloadCompose.href = `https://github.com/Vulptik/pixb/releases/${pinned ? `download/v${version}` : 'latest/download'}/compose.production.yml`;
      pre.classList.toggle('is-empty', !ready);
      output.textContent = ready
        ? `# Add to .env\n${lines.join('\n')}\n\n# Then run\n${commands(pinned ? version : '')}`
        : valid
          ? 'Type the address people will use, and your config appears here.'
          : 'Fix the highlighted fields to generate your config.';
    };
    downloadEnv.addEventListener('click', () => {
      if (!envText) return;
      const url = URL.createObjectURL(new Blob([envText], { type: 'application/octet-stream' }));
      const link = el('a', { href: url, download: '.env' });
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    });
    Object.entries(inputs).forEach(([name, input]) => {
      input.addEventListener('input', () => {
        touched.add(name);
        render();
      });
    });
    render();
  }

  // ---------- API explorer and curl builder ----------
  const explorer = document.querySelector('[data-explorer]');
  const dataNode = explorer?.querySelector('[data-endpoints]');
  if (explorer && dataNode) {
    const endpoints = JSON.parse(dataNode.textContent);
    explorer.hidden = false;
    const list = explorer.querySelector('[data-endpoint-list]');
    const empty = explorer.querySelector('[data-endpoint-empty]');
    const textFilter = explorer.querySelector('[data-endpoint-filter]');
    const select = explorer.querySelector('[data-curl-endpoint]');
    const methodBadge = (method) => {
      const badge = el('span', { className: 'method', textContent: method });
      badge.dataset.method = method;
      return badge;
    };
    const scopeTag = (scope) => {
      const tag = el('span', { className: 'endpoint-scope', textContent: scope });
      tag.dataset.scope = scope;
      return tag;
    };
    const buildable = endpoints.filter((endpoint) => endpoint.method !== 'ANY');
    // What a `:id` path parameter refers to, by the endpoint's path prefix.
    const RESOURCES = {
      '/collections': { thing: 'collection', label: 'Collection', placeholder: 'COLLECTION_ID' },
      '/api_keys': { thing: 'API key', label: 'API key', placeholder: 'KEY_ID' },
    };
    const FILE = { thing: 'file', label: 'File', placeholder: 'FILE_ID' };
    const resourceOf = (endpoint) =>
      Object.entries(RESOURCES).find(([prefix]) => endpoint.path.startsWith(prefix))?.[1] ?? FILE;
    const pathParamsOf = (path) => [...path.matchAll(/:(\w+)/g)].map((match) => match[1]);

    const fieldTable = (title, rows) => {
      if (!rows.length) return null;
      const head = el(
        'tr',
        {},
        ...['Field', 'Details', 'Description'].map((text) => el('th', { textContent: text })),
      );
      const body = rows.map((row) => {
        const meta = [row.values, row.type].filter(Boolean).join(' · ');
        return el(
          'tr',
          {},
          el(
            'td',
            {},
            el('code', { textContent: row.name }),
            ...(row.required ? [el('span', { className: 'req', textContent: 'required' })] : []),
          ),
          el('td', { textContent: meta }),
          el('td', { textContent: row.note || '' }),
        );
      });
      return el(
        'div',
        {},
        el('p', { className: 'docs-label', textContent: title }),
        el(
          'div',
          { className: 'table-wrap' },
          el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)),
        ),
      );
    };

    const setOpen = (item, open) => {
      item.toggleAttribute('data-open', open);
      item.querySelector('.endpoint-head').setAttribute('aria-expanded', String(open));
      item.querySelector('.endpoint-body > div').inert = !open;
    };

    const rows = endpoints.map((endpoint) => {
      const head = el(
        'button',
        { type: 'button', className: 'endpoint-head' },
        methodBadge(endpoint.method),
        el(
          'span',
          { className: 'endpoint-path' },
          ...endpoint.path
            .split(/(?<=\/)/)
            .map((part) =>
              part.startsWith(':')
                ? [
                    el('span', { className: 'param', textContent: part.replace(/\/$/, '') }),
                    part.endsWith('/') ? '/' : '',
                  ]
                : [part],
            )
            .flatMap((nodes, i) => (i ? [document.createElement('wbr'), ...nodes] : nodes)),
        ),
        scopeTag(endpoint.scope),
        el('span', { className: 'endpoint-chevron', ariaHidden: 'true' }),
        el('span', { className: 'endpoint-summary', textContent: endpoint.summary }),
      );
      const detail = el('div', { className: 'endpoint-detail' });
      const pathRows = pathParamsOf(endpoint.path).map((name) => ({
        name,
        type: 'string',
        required: true,
        note: `ID of the ${resourceOf(endpoint).thing}`,
      }));
      [
        fieldTable('Path', pathRows),
        fieldTable('Query', endpoint.query),
        fieldTable('JSON body', endpoint.body),
        fieldTable('Multipart', endpoint.multipart),
      ]
        .filter(Boolean)
        .forEach((table) => detail.append(table));
      if (!detail.children.length)
        detail.append(el('p', { className: 'tool-hint', textContent: 'No parameters.' }));
      if (endpoint.example) {
        const code = el('pre', {}, el('code', { textContent: endpoint.example }));
        code.dataset.lang = 'sh';
        detail.append(code);
      }
      const item = el(
        'li',
        { className: 'endpoint' },
        head,
        el('div', { className: 'endpoint-body' }, el('div', {}, detail)),
      );
      item.querySelectorAll('pre').forEach(enhancePre);
      setOpen(item, false);
      head.addEventListener('click', () => setOpen(item, !item.hasAttribute('data-open')));
      list.append(item);
      return { endpoint, item };
    });

    const ORDER = [
      'GET',
      'POST',
      'PATCH',
      'DELETE',
      'PUT',
      'ANY',
      'none',
      'read',
      'write',
      'delete',
      'session',
      'admin',
    ];
    // Filter chips: OR within a group, AND across groups and the text filter.
    const active = { method: new Set(), scope: new Set() };
    const applyFilters = () => {
      const query = textFilter.value.trim().toLowerCase();
      let shown = 0;
      rows.forEach(({ endpoint, item }) => {
        const match =
          (!active.method.size || active.method.has(endpoint.method)) &&
          (!active.scope.size || active.scope.has(endpoint.scope)) &&
          (!query ||
            `${endpoint.path} ${endpoint.summary} ${endpoint.group}`.toLowerCase().includes(query));
        item.hidden = !match;
        if (match) shown += 1;
      });
      empty.hidden = shown > 0;
    };
    explorer.querySelectorAll('[data-chips]').forEach((group) => {
      const key = group.dataset.chips;
      [...new Set(endpoints.map((endpoint) => endpoint[key]))]
        .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
        .forEach((value) => {
          const chip = el('button', { type: 'button', className: 'chip', textContent: value });
          chip.setAttribute('aria-pressed', 'false');
          if (key === 'method') chip.dataset.method = value;
          else chip.dataset.scope = value;
          chip.addEventListener('click', () => {
            const on = chip.getAttribute('aria-pressed') !== 'true';
            chip.setAttribute('aria-pressed', String(on));
            active[key][on ? 'add' : 'delete'](value);
            applyFilters();
          });
          group.append(chip);
        });
    });
    textFilter.addEventListener('input', applyFilters);

    // curl builder
    const fieldsBox = explorer.querySelector('[data-curl-fields]');
    const baseInput = explorer.querySelector('[data-curl-base]');
    const keyInput = explorer.querySelector('[data-curl-key]');
    const baseError = explorer.querySelector('[data-curl-error]');
    const curlOutput = explorer.querySelector('[data-curl-output]');
    const metaBox = explorer.querySelector('[data-curl-meta]');
    const badgeBox = explorer.querySelector('[data-curl-badge]');
    enhancePre(curlOutput.parentElement);
    // One group per method; the method badge beside the picker shows the current one.
    ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].forEach((method) => {
      const group = el('optgroup', { label: method });
      // Customizable selects style this legend; other browsers ignore it and use `label`.
      const legend = el('legend', { className: 'method' }, method);
      legend.dataset.method = method;
      group.append(legend);
      buildable
        .filter((endpoint) => endpoint.method === method)
        .forEach((endpoint) =>
          group.append(el('option', { value: endpoint.id, textContent: endpoint.path })),
        );
      if (group.children.length) select.append(group);
    });

    const specFor = (row, source) => {
      const options =
        row.values && !/\.\.\./.test(row.values) && row.values.includes(',')
          ? row.values.split(',').map((part) => part.replace(/\(default\)/, '').trim())
          : null;
      if (row.values === 'true' || row.type === 'boolean' || row.name === 'share')
        return { ...row, source, kind: source === 'body' ? 'tri' : 'check' };
      if (options) return { ...row, source, kind: 'select', options };
      return { ...row, source, kind: 'text' };
    };
    const specsFor = (endpoint) =>
      [
        ...endpoint.query.map((row) => specFor(row, 'query')),
        ...endpoint.body.map((row) => specFor(row, 'body')),
        ...endpoint.multipart.map((row) => specFor(row, 'multipart')),
      ].sort((a, b) => Boolean(b.required) - Boolean(a.required));
    // "q" -> "Query", "publicUrl" -> "Public url", "settings.maxUploadSize" -> "Max upload size".
    const friendly = (name) => {
      if (name === 'q') return 'Query';
      const words = name
        .split('.')
        .at(-1)
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/_/g, ' ')
        .toLowerCase();
      return (words.charAt(0).toUpperCase() + words.slice(1))
        .replace(/\bids\b/gi, 'IDs')
        .replace(/\bid\b/gi, 'ID')
        .replace(/\burl\b/gi, 'URL')
        .replace(/^Pass$/, 'Password');
    };
    let fields = [];
    let pathParams = [];
    const current = () =>
      buildable.find((endpoint) => endpoint.id === select.value) ?? buildable[0];

    const buildFields = () => {
      const endpoint = current();
      fieldsBox.replaceChildren();
      pathParams = pathParamsOf(endpoint.path);
      fields = specsFor(endpoint);
      // Checkboxes share one row instead of leaving gaps in the field grid.
      const checks = el('div', { className: 'checks field-wide' });
      const auth = ['read', 'write', 'delete'].includes(endpoint.scope)
        ? `API key with ${endpoint.scope} scope`
        : endpoint.scope === 'none'
          ? 'No sign-in needed'
          : 'Signed-in session (cookie)';
      badgeBox.replaceChildren(methodBadge(endpoint.method));
      metaBox.replaceChildren(
        el('span', { textContent: `${endpoint.summary}.` }),
        el('span', { className: 'auth', textContent: auth }),
      );
      const placeholder = resourceOf(endpoint).placeholder;
      let fieldCount = 0;
      const make = (label, control, hint) => {
        fieldCount += 1;
        control.id = `curl-field-${fieldCount}`;
        const wrap = el(
          'div',
          { className: 'field' },
          el('label', { htmlFor: control.id, textContent: label }),
          control.tagName === 'SELECT'
            ? el('span', { className: 'select-wrap' }, control)
            : control,
        );
        if (hint) {
          const note = el('small', { id: `curl-hint-${fieldCount}`, textContent: hint });
          control.setAttribute('aria-describedby', note.id);
          wrap.append(note);
        }
        fieldsBox.append(wrap);
      };
      pathParams.forEach((name) => {
        const input = el('input', {
          type: 'text',
          value: placeholder,
          autocomplete: 'off',
          spellcheck: false,
        });
        input.dataset.param = name;
        make(`${resourceOf(endpoint).label} ID`, input);
      });
      fields.forEach((field) => {
        let control;
        if (field.kind === 'check') {
          control = el('input', { type: 'checkbox' });
          const wrap = el(
            'label',
            { className: 'check', title: `${field.name}=true` },
            control,
            field.note || friendly(field.name),
          );
          checks.append(wrap);
        } else if (field.kind === 'tri' || field.kind === 'select') {
          const values = field.kind === 'tri' ? ['true', 'false'] : field.options;
          control = el(
            'select',
            {},
            el('option', { value: '', textContent: 'Not set' }),
            ...values.map((value) =>
              el('option', { value, textContent: value[0].toUpperCase() + value.slice(1) }),
            ),
          );
          make(friendly(field.name), control, field.note || undefined);
        } else {
          const placeholderText =
            field.type === 'string[]'
              ? 'id-1, id-2'
              : field.source === 'multipart' && field.name === 'file'
                ? 'picture.png'
                : '';
          control = el('input', {
            type: 'text',
            autocomplete: 'off',
            spellcheck: false,
            placeholder: placeholderText,
          });
          if (field.source === 'multipart' && field.name === 'file') control.value = 'picture.png';
          make(
            friendly(field.name) + (field.required ? ' *' : ''),
            control,
            field.note || undefined,
          );
        }
        field.control = control;
        control.addEventListener(field.kind === 'check' ? 'change' : 'input', renderCurl);
      });
      fieldsBox
        .querySelectorAll('[data-param]')
        .forEach((input) => input.addEventListener('input', renderCurl));
      if (checks.children.length) fieldsBox.append(checks);
      fieldsBox.parentElement.hidden = !fieldsBox.children.length;
    };

    const setPath = (target, dotted, value) => {
      const keys = dotted.split('.');
      keys.slice(0, -1).forEach((key) => (target = target[key] ??= {}));
      target[keys.at(-1)] = value;
    };

    // The command for an endpoint. `param`, `value`, `origin` and `key` come from the builder
    // form, or from placeholders for the examples shown in the endpoint list.
    const commandFor = (endpoint, specs, { origin, key, param, value }) => {
      const path = endpoint.path.replace(/:(\w+)/g, (_, name) => encodeURIComponent(param(name)));
      const query = new URLSearchParams();
      const json = {};
      const forms = [];
      specs.forEach((field) => {
        const raw = value(field);
        if (field.source === 'query' && raw) query.set(field.name, raw);
        if (field.source === 'multipart') {
          if (field.name === 'file')
            forms.push({ flag: '-F', value: `file=@${raw || 'picture.png'}` });
          else if (raw) forms.push({ flag: '--form-string', value: `${field.name}=${raw}` });
        }
        if (field.source === 'body') {
          if (field.type === 'string[]')
            setPath(
              json,
              field.name,
              raw
                ? raw
                    .split(',')
                    .map((part) => part.trim())
                    .filter(Boolean)
                : ['ID'],
            );
          else if (field.kind === 'tri') {
            if (raw) setPath(json, field.name, raw === 'true');
          } else if (field.type === 'number' && /^\d+$/.test(raw)) {
            setPath(json, field.name, Number(raw));
          } else if (raw || field.required) setPath(json, field.name, raw || 'VALUE');
        }
      });
      const suffix = query.size ? `?${query}` : '';
      const parts = ['curl'];
      const sendsData = endpoint.body.length > 0 || forms.length > 0;
      if (endpoint.method !== 'GET' && (endpoint.method !== 'POST' || !sendsData))
        parts[0] += ` -X ${endpoint.method}`;
      // Session and administrator endpoints take the session cookie, not a key; setup and
      // sign-in set it. Public endpoints need neither.
      if (['read', 'write', 'delete'].includes(endpoint.scope)) {
        parts.push(`-H ${quote(`Authorization: Bearer ${key}`)}`);
      } else if (endpoint.scope !== 'none') {
        parts.push('-b cookies.txt');
      }
      if (endpoint.cookie) parts.push('-c cookies.txt');
      if (endpoint.body.length)
        parts.push(
          `-H ${quote('Content-Type: application/json')}`,
          `-d ${quote(JSON.stringify(json))}`,
        );
      forms.forEach((form) => parts.push(`${form.flag} ${quote(form.value)}`));
      parts.push(quote(`${origin}/api/v1${path}${suffix}`));
      return parts.join(' \\\n  ');
    };
    function renderCurl() {
      const endpoint = current();
      let base;
      try {
        base = new URL(baseInput.value.trim());
        if (!/^https?:$/.test(base.protocol)) throw new Error('scheme');
        baseError.textContent = '';
        baseInput.setAttribute('aria-invalid', 'false');
      } catch {
        baseError.textContent = 'Enter an http or https address such as http://localhost:3010.';
        baseInput.setAttribute('aria-invalid', 'true');
        curlOutput.textContent = 'Enter a valid base URL to generate the command.';
        return;
      }
      const key = keyInput.value.trim() || 'YOUR_KEY';
      curlOutput.textContent = commandFor(endpoint, fields, {
        origin: base.origin,
        key,
        param: (name) => fieldsBox.querySelector(`[data-param="${name}"]`)?.value.trim() || name,
        value: (field) =>
          field.kind === 'check'
            ? field.control.checked
              ? 'true'
              : ''
            : field.control.value.trim(),
      });
    }
    select.addEventListener('change', () => {
      buildFields();
      renderCurl();
    });
    [baseInput, keyInput].forEach((input) => input.addEventListener('input', renderCurl));
    buildFields();
    renderCurl();

    // Endpoints without a hand-written example get a generated one built from placeholders.
    rows.forEach(({ endpoint, item }) => {
      if (endpoint.example || endpoint.method === 'ANY') return;
      const code = el(
        'pre',
        {},
        el('code', {
          textContent: commandFor(endpoint, specsFor(endpoint), {
            origin: 'https://files.example.com',
            key: 'YOUR_KEY',
            param: () => resourceOf(endpoint).placeholder,
            value: () => '',
          }),
        }),
      );
      code.dataset.lang = 'sh';
      const detail = item.querySelector('.endpoint-detail');
      detail.append(code);
      enhancePre(code);
    });
  }

  // ---------- Inline code ----------
  // Short space-free tokens never wrap; long ones break only after , : / . { } (via <wbr>).
  document.querySelectorAll('[data-prose] :not(pre) > code, .tool-hint code').forEach((code) => {
    if (code.children.length || code.closest('pre')) return;
    const text = code.textContent;
    if (!/\s/.test(text) && text.length <= 40) {
      code.classList.add('nw');
      return;
    }
    const nodes = text.split(/(\s+)/).flatMap((part) => {
      if (!part || /^\s/.test(part)) return [part];
      if (part.length <= 40) return [el('span', { className: 'nw', textContent: part })];
      const long = el('span', { className: 'code-long' });
      part.split(/(?<=[,:/.{}])/).forEach((piece, i) => {
        if (i) long.append(document.createElement('wbr'));
        long.append(piece);
      });
      return [long];
    });
    code.replaceChildren(...nodes);
  });

  // ---------- Search ----------
  const dialog = document.querySelector('[data-search-dialog]');
  const triggers = [...document.querySelectorAll('[data-search-open]')];
  if (dialog && typeof dialog.showModal === 'function') {
    triggers.forEach((trigger) => {
      trigger.hidden = false;
    });
    const input = dialog.querySelector('[data-search-input]');
    const results = dialog.querySelector('[data-search-results]');
    const PAGES = [
      ['self-hosting.html', 'Self-hosting'],
      ['api.html', 'API'],
    ];
    let index = null;
    let selected = 0;
    let latest = 0;
    const status = dialog.querySelector('[data-search-status]');

    // Section text without UI added by this script (code headers, copy buttons, tabs, anchors).
    const plainText = (node) => {
      const copy = node.cloneNode(true);
      copy
        .querySelectorAll('script, .code-bar, .heading-anchor, .tablist, .sr-only')
        .forEach((chrome) => chrome.remove());
      return copy.textContent;
    };
    const entriesFrom = (doc, file, pageTitle) => {
      const found = [];
      doc.querySelectorAll('[data-prose] h2[id], [data-prose] h3[id]').forEach((heading) => {
        let text = '';
        for (
          let node = heading.nextElementSibling;
          node && !/^H[23]$/.test(node.tagName);
          node = node.nextElementSibling
        )
          text += ` ${plainText(node)}`;
        const title = [...heading.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent)
          .join('')
          .trim();
        found.push({
          file,
          pageTitle,
          title,
          anchor: heading.id,
          text: text.replace(/\s+/g, ' ').trim(),
        });
      });
      return found;
    };
    const load = () => {
      index ??= fetchIndex();
      return index;
    };
    const fetchIndex = async () => {
      let failed = false;
      const here = location.pathname.split('/').pop() || 'index.html';
      const pages = await Promise.all(
        PAGES.map(async ([file, title]) => {
          if (file === here) return entriesFrom(document, file, title);
          try {
            const response = await fetch(file);
            if (!response.ok) throw new Error(String(response.status));
            return entriesFrom(
              new DOMParser().parseFromString(await response.text(), 'text/html'),
              file,
              title,
            );
          } catch {
            failed = true;
            return [];
          }
        }),
      );
      // A failed page is retried on the next search instead of caching an empty index.
      if (failed) index = null;
      return pages.flat();
    };

    const snippet = (text, token) => {
      const at = Math.max(0, text.toLowerCase().indexOf(token));
      const head = at > 40;
      const tail = text.length > at + 90;
      const start = Math.max(0, at - 40);
      let slice = text.slice(start, at + 90).trim();
      // Start on a whole word: drop the cut-off word before the match.
      if (head && /\S/.test(text[start - 1])) slice = slice.replace(/^\S*\s*/, '');
      if (head) slice = slice.replace(/^[\s.,;:!?)\]]+/, '');
      if (tail) slice = slice.replace(/[\s,;:]+$/, '');
      return `${head ? '…' : ''}${slice}${tail ? '…' : ''}`;
    };
    const choose = (position) => {
      const links = [...results.querySelectorAll('a')];
      if (!links.length) return;
      selected = (position + links.length) % links.length;
      links.forEach((link, i) => link.setAttribute('aria-selected', String(i === selected)));
      input.setAttribute('aria-activedescendant', links[selected].id);
      links[selected].scrollIntoView({ block: 'nearest' });
    };
    const search = async () => {
      const tokens = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      const call = ++latest;
      const entries = tokens.length ? await load() : [];
      if (call !== latest) return;
      results.replaceChildren();
      input.removeAttribute('aria-activedescendant');
      status.textContent = '';
      if (!tokens.length) return;
      const ranked = entries
        .map((entry) => {
          const title = `${entry.title} ${entry.title.replace(/\s/g, '')}`.toLowerCase();
          const haystack = `${title} ${entry.text.toLowerCase()}`;
          if (!tokens.every((token) => haystack.includes(token))) return null;
          return {
            entry,
            score: tokens.reduce((sum, token) => sum + (title.includes(token) ? 3 : 1), 0),
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      if (!ranked.length) {
        results.append(
          el('li', { className: 'search-empty', role: 'none', textContent: 'No results.' }),
        );
        status.textContent = 'No results.';
        return;
      }
      status.textContent = `${ranked.length} ${ranked.length === 1 ? 'result' : 'results'}`;
      ranked.forEach(({ entry }, position) => {
        const link = el(
          'a',
          {
            href: `${entry.file}#${entry.anchor}`,
            role: 'option',
            id: `search-option-${position}`,
          },
          el('strong', { textContent: entry.title }),
          el('span', { textContent: `${entry.pageTitle} · ${snippet(entry.text, tokens[0])}` }),
        );
        link.addEventListener('click', () => dialog.close());
        results.append(el('li', { className: 'search-result', role: 'none' }, link));
      });
      choose(0);
    };

    let opener = null;
    const open = (event) => {
      if (dialog.open) return;
      opener = event?.currentTarget?.matches?.('[data-search-open]') ? event.currentTarget : null;
      dialog.showModal();
      input.select();
      load();
    };
    triggers.forEach((trigger) => trigger.addEventListener('click', open));
    // Focus goes back to the Search button, also when opened with the / or Ctrl+K shortcut.
    dialog.addEventListener('close', () => {
      (opener ?? triggers.find((trigger) => trigger.offsetParent))?.focus({ preventScroll: true });
    });
    document.addEventListener('keydown', (event) => {
      const typing =
        /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '') ||
        document.activeElement?.isContentEditable;
      if (
        (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey) ||
        (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey))
      ) {
        event.preventDefault();
        open();
      }
    });
    // Hovering moves the one highlight (pointermove, so scrolling under a still pointer doesn't).
    results.addEventListener('pointermove', (event) => {
      const link = event.target.closest?.('a');
      const links = [...results.querySelectorAll('a')];
      if (link && links.indexOf(link) !== selected) choose(links.indexOf(link));
    });
    input.addEventListener('input', search);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') choose(selected + 1);
      else if (event.key === 'ArrowUp') choose(selected - 1);
      else if (event.key === 'Enter') results.querySelectorAll('a')[selected]?.click();
      else return;
      event.preventDefault();
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  // ---------- Back to top (phones and tablets; wide screens keep the contents rail) ----------
  {
    const top = el('button', { type: 'button', className: 'to-top', title: 'Back to top' });
    top.setAttribute('aria-label', 'Back to top');
    top.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    top.addEventListener('click', () => {
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: still ? 'instant' : 'smooth' });
      // Move keyboard focus to the page top too, so Tab continues from there.
      const start = document.querySelector('main') ?? document.body;
      if (!start.hasAttribute('tabindex')) start.setAttribute('tabindex', '-1');
      start.focus({ preventScroll: true });
    });
    const toggle = () => top.classList.toggle('is-visible', window.scrollY > window.innerHeight);
    window.addEventListener('scroll', toggle, { passive: true });
    document.body.append(top);
    toggle();
  }
})();
