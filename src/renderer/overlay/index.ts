import { HighlightTarget } from '../../shared/types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MENU_BAR_SAFE_Y = 76;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

class GlenseOverlayApp {
  private readonly root = document.getElementById('overlay-root') as HTMLDivElement;
  private readonly layer = document.getElementById('highlights-layer') as HTMLDivElement;
  private currentHighlights: HighlightTarget[] = [];
  private unsubHighlights: (() => void) | null = null;
  private unsubLiveState: (() => void) | null = null;

  constructor() {
    this.unsubLiveState = window.glense.onOverlayLiveState((isLive) => {
      this.root.dataset.live = String(Boolean(isLive));
      if (!isLive) {
        this.currentHighlights = [];
        this.renderHighlights();
      }
    });

    this.unsubHighlights = window.glense.onOverlayHighlights((items) => {
      this.currentHighlights = Array.isArray(items) ? items : [];
      this.renderHighlights();
    });

    window.addEventListener('resize', () => {
      if (this.currentHighlights.length > 0) {
        this.renderHighlights();
      }
    });

    window.addEventListener('beforeunload', () => {
      if (this.unsubHighlights) this.unsubHighlights();
      if (this.unsubLiveState) this.unsubLiveState();
    });
  }

  private renderHighlights(): void {
    this.layer.replaceChildren();
    if (this.currentHighlights.length === 0) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fragment = document.createDocumentFragment();

    for (const item of this.currentHighlights) {
      const px = (clamp(item.x, 0, 1000) / 1000) * vw;
      const py = (clamp(item.y, 0, 1000) / 1000) * vh;
      const pw = (clamp(item.w, 0, 1000) / 1000) * vw;
      const ph = (clamp(item.h, 0, 1000) / 1000) * vh;

      if (item.style === 'box') {
        this.appendBoxHighlight(fragment, item, px, py, pw, ph, vw, vh);
      } else if (item.style === 'arrow') {
        this.appendArrowHighlight(fragment, item, px, py, vw, vh);
      } else {
        this.appendPulseHighlight(fragment, item, px, py, vw, vh);
      }
    }

    this.layer.append(fragment);
  }

  private createTag(label: string): HTMLDivElement {
    const badge = document.createElement('div');
    badge.className = 'callout-tag';

    const spark = document.createElement('span');
    spark.className = 'callout-spark';
    spark.textContent = '✦';

    const text = document.createElement('span');
    text.className = 'callout-text';
    text.textContent = label;

    badge.append(spark, text);
    return badge;
  }

  /**
   * Precision corner-bracket spotlight: hollow glass-tube frame with 4 glowing
   * corner brackets so button text inside stays 100% readable, plus a compact
   * floating tag placed cleanly outside (never colliding with macOS menu bar).
   */
  private appendBoxHighlight(
    fragment: DocumentFragment,
    item: HighlightTarget,
    px: number,
    py: number,
    pw: number,
    ph: number,
    vw: number,
    vh: number
  ): void {
    const width = Math.max(36, pw);
    const height = Math.max(28, ph);
    const left = clamp(px, 6, Math.max(6, vw - width - 6));
    const top = clamp(py, 6, Math.max(6, vh - height - 6));

    const box = document.createElement('div');
    box.className = 'hl-spotlight';
    box.style.left = `${left.toFixed(1)}px`;
    box.style.top = `${top.toFixed(1)}px`;
    box.style.width = `${width.toFixed(1)}px`;
    box.style.height = `${height.toFixed(1)}px`;

    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const c = document.createElement('span');
      c.className = `hl-corner ${corner}`;
      box.append(c);
    }

    fragment.append(box);

    if (item.label.trim()) {
      const tag = this.createTag(item.label.trim());
      // If near the top (menu bar / toolbar), always tuck tag cleanly BELOW the box
      const placeBelow = top < MENU_BAR_SAFE_Y + 34 || top + height + 44 <= vh;
      const tagTop = placeBelow && top < MENU_BAR_SAFE_Y + 34
        ? top + height + 10
        : top >= MENU_BAR_SAFE_Y + 34
          ? top - 34
          : top + height + 10;
      const tagLeft = clamp(left + width / 2, 110, vw - 110);

      tag.classList.add('callout-centered');
      tag.style.left = `${tagLeft.toFixed(1)}px`;
      tag.style.top = `${clamp(tagTop, MENU_BAR_SAFE_Y - 24, vh - 36).toFixed(1)}px`;
      fragment.append(tag);
    }
  }

  /**
   * Clicky/Figma-style floating collaborative cursor + pinpoint target ripple:
   * approaches from outside the target so it never covers the button label,
   * with a sleek compact tag tethered directly to the cursor tail.
   */
  private appendArrowHighlight(
    fragment: DocumentFragment,
    item: HighlightTarget,
    px: number,
    py: number,
    vw: number,
    vh: number
  ): void {
    const tipX = clamp(px, 12, vw - 12);
    const tipY = clamp(py, 12, vh - 12);

    // Subtle target ripple right at the click point (hollow, non-obstructive)
    const rippleWrap = document.createElement('div');
    rippleWrap.className = 'hl-click-spot';
    rippleWrap.style.left = `${tipX.toFixed(1)}px`;
    rippleWrap.style.top = `${tipY.toFixed(1)}px`;

    const r1 = document.createElement('span');
    r1.className = 'hl-click-ring';
    const dot = document.createElement('span');
    dot.className = 'hl-click-dot';
    rippleWrap.append(r1, dot);
    fragment.append(rippleWrap);

    // Choose quadrant so cursor + tethered tag always stay inside viewport and below menu bar
    const flipX = tipX > vw - 250;
    const flipY = tipY > vh - 110;

    const cursorGroup = document.createElement('div');
    cursorGroup.className = 'hl-cursor-group';
    if (flipX) cursorGroup.classList.add('flip-x');
    if (flipY) cursorGroup.classList.add('flip-y');
    cursorGroup.style.left = `${tipX.toFixed(1)}px`;
    cursorGroup.style.top = `${tipY.toFixed(1)}px`;

    const mover = document.createElement('div');
    mover.className = 'hl-cursor-mover';

    // Sleek filled pointer cursor with warm-amber incandescent stroke
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'hl-cursor-svg');
    svg.setAttribute('viewBox', '0 0 28 28');
    svg.setAttribute('fill', 'none');

    const pointer = document.createElementNS(SVG_NS, 'path');
    pointer.setAttribute('d', 'M3.5 3.5 L11 23.5 L14.6 15.8 L22.5 12.2 Z');
    pointer.setAttribute('fill', '#070301');
    pointer.setAttribute('stroke', '#FF7A1A');
    pointer.setAttribute('stroke-width', '2');
    pointer.setAttribute('stroke-linejoin', 'round');

    const innerEdge = document.createElementNS(SVG_NS, 'path');
    innerEdge.setAttribute('d', 'M5.2 5.2 L11.1 20.6 L13.9 14.7 L19.8 11.9 Z');
    innerEdge.setAttribute('fill', 'rgba(255, 122, 26, 0.16)');
    innerEdge.setAttribute('stroke', '#FFF3D6');
    innerEdge.setAttribute('stroke-width', '0.8');
    innerEdge.setAttribute('stroke-linejoin', 'round');

    svg.append(pointer, innerEdge);
    mover.append(svg);

    if (item.label.trim()) {
      const tag = this.createTag(item.label.trim());
      tag.classList.add('hl-cursor-tag');
      mover.append(tag);
    }

    cursorGroup.append(mover);
    fragment.append(cursorGroup);
  }

  /**
   * Delicate concentric radar beacon for small icons/status indicators.
   */
  private appendPulseHighlight(
    fragment: DocumentFragment,
    item: HighlightTarget,
    px: number,
    py: number,
    vw: number,
    vh: number
  ): void {
    const cx = clamp(px, 16, vw - 16);
    const cy = clamp(py, 16, vh - 16);

    const anchor = document.createElement('div');
    anchor.className = 'hl-pulse-anchor';
    anchor.style.left = `${cx.toFixed(1)}px`;
    anchor.style.top = `${cy.toFixed(1)}px`;

    const ring1 = document.createElement('span');
    ring1.className = 'hl-pulse-ring ring-1';
    const ring2 = document.createElement('span');
    ring2.className = 'hl-pulse-ring ring-2';
    const core = document.createElement('span');
    core.className = 'hl-pulse-core';

    anchor.append(ring1, ring2, core);
    fragment.append(anchor);

    if (item.label.trim()) {
      const tag = this.createTag(item.label.trim());
      const placeBelow = cy < MENU_BAR_SAFE_Y + 36;
      const tagTop = placeBelow ? cy + 24 : cy - 42;
      tag.classList.add('callout-centered');
      tag.style.left = `${clamp(cx, 110, vw - 110).toFixed(1)}px`;
      tag.style.top = `${clamp(tagTop, MENU_BAR_SAFE_Y - 24, vh - 36).toFixed(1)}px`;
      fragment.append(tag);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new GlenseOverlayApp();
});
