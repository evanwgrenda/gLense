import { HighlightTarget } from '../../shared/types';

const SVG_NS = 'http://www.w3.org/2000/svg';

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

  private createCallout(label: string, leftPx: number, topPx: number, vw: number, vh: number): HTMLDivElement {
    const badge = document.createElement('div');
    badge.className = 'callout-badge';
    badge.textContent = label;

    const safeLeft = clamp(leftPx, 12, Math.max(12, vw - 260));
    const safeTop = clamp(topPx, 42, Math.max(42, vh - 38));
    badge.style.left = `${safeLeft.toFixed(1)}px`;
    badge.style.top = `${safeTop.toFixed(1)}px`;
    return badge;
  }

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
    const width = Math.max(28, pw);
    const height = Math.max(28, ph);
    const left = clamp(px, 4, Math.max(4, vw - width - 4));
    const top = clamp(py, 4, Math.max(4, vh - height - 4));

    const box = document.createElement('div');
    box.className = 'hl-box';
    box.style.left = `${left.toFixed(1)}px`;
    box.style.top = `${top.toFixed(1)}px`;
    box.style.width = `${width.toFixed(1)}px`;
    box.style.height = `${height.toFixed(1)}px`;

    const inner = document.createElement('div');
    inner.className = 'hl-box-inner';
    box.append(inner);
    fragment.append(box);

    if (item.label.trim()) {
      const placeAbove = top >= 48;
      const calloutTop = placeAbove ? top - 34 : top + height + 10;
      fragment.append(this.createCallout(item.label, left, calloutTop, vw, vh));
    }
  }

  private appendArrowHighlight(
    fragment: DocumentFragment,
    item: HighlightTarget,
    px: number,
    py: number,
    vw: number,
    vh: number
  ): void {
    const tipX = clamp(px, 8, vw - 8);
    const tipY = clamp(py, 8, vh - 8);

    const nearRight = tipX > vw - 220;
    const nearBottom = tipY > vh - 100;

    let dirClass = 'dir-tl';
    let calloutLeft = tipX + 44;
    let calloutTop = tipY + 38;

    if (nearRight && nearBottom) {
      dirClass = 'dir-br';
      calloutLeft = tipX - 200;
      calloutTop = tipY - 62;
    } else if (nearRight) {
      dirClass = 'dir-tr';
      calloutLeft = tipX - 200;
      calloutTop = tipY + 38;
    } else if (nearBottom) {
      dirClass = 'dir-bl';
      calloutLeft = tipX + 44;
      calloutTop = tipY - 62;
    }

    const anchor = document.createElement('div');
    anchor.className = `hl-arrow-anchor ${dirClass}`;
    anchor.style.left = `${tipX.toFixed(1)}px`;
    anchor.style.top = `${tipY.toFixed(1)}px`;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'hl-arrow-svg');
    svg.setAttribute('viewBox', '0 0 56 56');
    svg.setAttribute('fill', 'none');

    // Outer amber glow shaft + chevron tip pointing directly to (0, 0)
    const outerPath = document.createElementNS(SVG_NS, 'path');
    outerPath.setAttribute('d', 'M46 46 L5 5 M5 5 L23 7 M5 5 L7 23');
    outerPath.setAttribute('stroke', '#FF7A1A');
    outerPath.setAttribute('stroke-width', '5');
    outerPath.setAttribute('stroke-linecap', 'round');
    outerPath.setAttribute('stroke-linejoin', 'round');

    // Inner incandescent white-hot glass filament
    const corePath = document.createElementNS(SVG_NS, 'path');
    corePath.setAttribute('d', 'M46 46 L5 5 M5 5 L23 7 M5 5 L7 23');
    corePath.setAttribute('stroke', '#FFF3D6');
    corePath.setAttribute('stroke-width', '2.1');
    corePath.setAttribute('stroke-linecap', 'round');
    corePath.setAttribute('stroke-linejoin', 'round');

    svg.append(outerPath, corePath);
    anchor.append(svg);
    fragment.append(anchor);

    if (item.label.trim()) {
      fragment.append(this.createCallout(item.label, calloutLeft, calloutTop, vw, vh));
    }
  }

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
    const ring3 = document.createElement('span');
    ring3.className = 'hl-pulse-ring ring-3';
    const core = document.createElement('span');
    core.className = 'hl-pulse-core';

    anchor.append(ring1, ring2, ring3, core);
    fragment.append(anchor);

    if (item.label.trim()) {
      const placeAbove = cy >= 72;
      const calloutTop = placeAbove ? cy - 54 : cy + 28;
      fragment.append(this.createCallout(item.label, cx - 24, calloutTop, vw, vh));
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new GlenseOverlayApp();
});
