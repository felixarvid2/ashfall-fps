import type { CardView, OwnedCardView } from './types';
import { el } from './dom';
import { cardArtUrl } from './art';

export const RARITY_LABEL: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  legendary: 'Legendary',
};

/** Illustration strip at the top of a card. Cards without art get a neutral header. */
function buildArt(id: string): HTMLElement {
  const url = cardArtUrl(id);
  const art = el('div', url ? 'art' : 'art ph');
  if (url) {
    const img = el('img', undefined, undefined, art);
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = () => art.classList.add('ph');
    img.src = url;
  }
  return art;
}

/** Card body used by the draft (full detail). Rarity is shown as text AND colour. */
export function buildDraftCard(c: CardView, index: number): HTMLElement {
  const card = el('div', `sw-card r-${c.rarity}`);
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `${c.name}, ${RARITY_LABEL[c.rarity] ?? c.rarity}. Press ${index + 1} to take.`);
  card.tabIndex = -1;
  card.appendChild(buildArt(c.id));
  const head = el('div', 'ch', undefined, card);
  el('span', 'rar', RARITY_LABEL[c.rarity] ?? c.rarity, head);
  el('span', 'num', String(index + 1), head);
  const body = el('div', 'cb', undefined, card);
  el('div', 'nm', c.name, body);
  el('div', 'scope', c.scopeLabel, body);
  el('div', 'fx', c.text, body);
  if (c.rankLabel) el('div', 'rk', c.rankLabel, body);
  if (c.previewLines.length) {
    const pv = el('div', 'pv', undefined, body);
    for (const l of c.previewLines) el('div', undefined, l, pv);
  }
  if (c.drawback) el('div', 'dr', c.drawback, body);
  for (const l of c.consequences) el('div', 'cons', l, body);
  for (const p of c.prereqLines) el('div', `pr ${p.met ? 'met' : 'unmet'}`, p.text, body);
  const tags = el('div', 'tags', undefined, body);
  if (c.isPact) el('span', 'sw-tagchip pact', 'Pact', tags);
  if (c.isSupply) el('span', 'sw-tagchip supply', 'Supply', tags);
  return card;
}

/** Compact owned-card entry for the inspect panel, with a small thumbnail. */
export function buildOwnedCard(c: OwnedCardView): HTMLElement {
  const d = el('div', `sw-own r-${c.rarity}${c.inactive ? ' off' : ''}`);
  const url = cardArtUrl(c.id);
  if (url) {
    const thumb = el('img', 'thumb', undefined, d);
    thumb.alt = '';
    thumb.loading = 'lazy';
    thumb.decoding = 'async';
    thumb.src = url;
  } else {
    el('div', 'thumb ph', undefined, d);
  }
  const b = el('div', 'own-body', undefined, d);
  const t = el('div', 't', undefined, b);
  el('span', undefined, c.name, t);
  el('i', undefined, `RANK ${c.rank}/${c.maxRank}`, t);
  el('div', 'rr', `${RARITY_LABEL[c.rarity] ?? c.rarity} • ${c.scopeLabel}`, b);
  el('div', 'd', c.text, b);
  if (c.drawback) el('div', 'dr', c.drawback, b).style.color = 'var(--warn)';
  for (const p of c.prereqLines) el('div', `pq ${p.met ? 'met' : 'unmet'}`, `${p.met ? '✓' : '✗'} ${p.text}`, b);
  if (c.inactive) {
    const unmet = c.prereqLines.find((p) => !p.met);
    el('div', 'why', `Inactive: ${unmet ? unmet.text : (c.consequences[0] ?? 'weapon surrendered or requirement unmet')}`, b);
  }
  return d;
}
