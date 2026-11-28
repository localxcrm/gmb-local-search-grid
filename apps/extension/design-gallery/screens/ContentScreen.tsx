import { useEffect, useRef } from 'react';
import css from '@/styles/content-next.css?raw';
import { business } from '../data';

type Variant = 'profile' | 'chip' | 'analyze';

function node(tag: string, className: string, text?: string, children: Node[] = []): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  element.append(...children);
  return element;
}

/** The same DOM that src/lib/ui/badges.ts builds, so the CSS is judged on real markup. */
function buildBlock(variant: Variant): HTMLElement {
  if (variant === 'analyze') {
    const button = node('button', 'gme-analyze', 'Analyze');
    button.setAttribute('type', 'button');
    return button;
  }
  const list = variant === 'chip';
  const secondary = list ? business.secondaryCategories.slice(0, 2) : business.secondaryCategories;
  const cats = node('div', 'gme-cats', undefined, [
    node('span', 'gme-chip gme-primary', `★ ${business.primaryCategory}`),
    ...secondary.map((category) => node('span', 'gme-chip', category)),
    ...(list ? [node('button', 'gme-chip gme-more', '+1 more')] : []),
  ]);
  const actions = node(
    'div',
    'gme-actions',
    undefined,
    (list ? ['Audit', 'Teleport'] : ['Audit', 'Geogrid', 'Reviews', 'Posts']).map((label) => {
      const button = node('button', 'gme-action', label);
      button.setAttribute('type', 'button');
      return button;
    }),
  );
  const wrapper = node('div', list ? 'gme-list' : 'gme-card', undefined, [cats, actions]);
  wrapper.setAttribute('role', 'group');
  wrapper.setAttribute('aria-label', business.name);
  return wrapper;
}

/** One injected block in its own shadow root, placed in the flow (not fixed) for review. */
function ShadowBlock({ css, variant }: { css: string; variant: Variant }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host || host.shadowRoot) return;
    const root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    // The analyze host is `position: fixed` on the real page; keep it in the flow here.
    sheet.replaceSync(
      `${css}\n:host([data-variant='analyze']) { position: static; display: block; }`,
    );
    root.adoptedStyleSheets = [sheet];
    root.append(buildBlock(variant));
  }, [css, variant]);
  return (
    <div
      ref={ref}
      data-variant={variant}
      {...(variant === 'chip' ? { 'data-placement': 'inline' } : {})}
    />
  );
}

function HostPage({ title, dark = false }: { title: string; dark?: boolean }) {
  return (
    <section aria-label={title}>
      <p className="g-label px-6 pb-2">{title}</p>
      <div
        className="g-host-page"
        // A page that declares a dark scheme, as Search does in dark mode.
        style={dark ? { background: '#202124', color: '#e8eaed', colorScheme: 'dark' } : undefined}
      >
        <div className="g-host-result">
          <h3>{business.name}</h3>
          <p>4.7 ★★★★★ (881) · Dentist · 120 Harbor Lane</p>
          <ShadowBlock css={css} variant="profile" />
        </div>
        {['Northgate Family Dentistry', 'Bright Arch Dental Studio'].map((name) => (
          <div key={name} className="g-host-result">
            <h3>{name}</h3>
            <p>4.5 ★★★★★ (312) · Dentist · Open until 6 pm</p>
            <ShadowBlock css={css} variant="chip" />
          </div>
        ))}
        <div className="px-6">
          <ShadowBlock css={css} variant="analyze" />
        </div>
      </div>
    </section>
  );
}

/**
 * The blocks injected into the host page (src/styles/content-next.css), on stand-ins
 * for a result list: a white page and one that declares a dark colour scheme.
 */
export function ContentScreen() {
  return (
    <div className="flex min-h-screen flex-wrap items-start gap-6 bg-white p-4" data-theme="light">
      <HostPage title="On a white page" />
      <HostPage title="On a dark page" dark />
    </div>
  );
}
