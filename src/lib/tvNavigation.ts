import { useEffect, useState } from 'react';

type Direction = 'up' | 'down' | 'left' | 'right';

export type TvMediaAction =
  | 'play-pause'
  | 'play'
  | 'pause'
  | 'rewind'
  | 'forward'
  | 'mute'
  | 'fullscreen';

export const TV_MEDIA_EVENT = 'animax:media-key';
export const TV_CHANNEL_EVENT = 'animax:channel-step';

export function dispatchTvMediaKey(action: TvMediaAction): void {
  window.dispatchEvent(new CustomEvent<{ action: TvMediaAction }>(TV_MEDIA_EVENT, { detail: { action } }));
}

export function dispatchTvChannelStep(delta: -1 | 1): void {
  window.dispatchEvent(new CustomEvent<{ delta: -1 | 1 }>(TV_CHANNEL_EVENT, { detail: { delta } }));
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([aria-hidden="true"])',
  'a[href]:not([aria-hidden="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[data-tv-focusable="true"]:not([aria-disabled="true"])',
].join(',');

function isVisibleElement(el: HTMLElement): boolean {
  if (el.tabIndex < 0) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 2 && rect.height > 2;
}

function findNextFocusable(current: HTMLElement | null, dir: Direction): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el !== current && isVisibleElement(el)
  );
  if (candidates.length === 0) return null;

  if (!current || !isVisibleElement(current)) {
    const preferred =
      candidates.find((el) => el.dataset.tvAutofocus === 'true') ||
      candidates.find((el) => !el.closest('[data-tv-rail="true"]')) ||
      candidates[0];
    return preferred || null;
  }

  const fromRect = current.getBoundingClientRect();
  const fromCx = fromRect.left + fromRect.width / 2;
  const fromCy = fromRect.top + fromRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = cx - fromCx;
    const dy = cy - fromCy;

    // Require strict directional progress
    if (dir === 'right' && dx <= 4) continue;
    if (dir === 'left' && dx >= -4) continue;
    if (dir === 'down' && dy <= 4) continue;
    if (dir === 'up' && dy >= -4) continue;

    // Edge-to-edge gap along primary axis + perpendicular alignment check
    let primaryDist = 0;
    let orthoDist = 0;
    let overlapsOrtho = false;

    if (dir === 'left' || dir === 'right') {
      primaryDist = dir === 'right' ? Math.max(0, rect.left - fromRect.right) : Math.max(0, fromRect.left - rect.right);
      if (primaryDist === 0) primaryDist = Math.abs(dx) * 0.5;
      overlapsOrtho = rect.bottom > fromRect.top + 4 && rect.top < fromRect.bottom - 4;
      orthoDist = Math.abs(dy);
    } else {
      primaryDist = dir === 'down' ? Math.max(0, rect.top - fromRect.bottom) : Math.max(0, fromRect.top - rect.bottom);
      if (primaryDist === 0) primaryDist = Math.abs(dy) * 0.5;
      overlapsOrtho = rect.right > fromRect.left + 4 && rect.left < fromRect.right - 4;
      orthoDist = Math.abs(dx);
    }

    // Strongly favor candidates aligned on the same row/column
    const orthoWeight = overlapsOrtho ? 0.35 : 2.6;
    const score = primaryDist + orthoDist * orthoWeight;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

interface UseTvSpatialNavOptions {
  onBack?: () => boolean;
}

export function useTvSpatialNavigation({ onBack }: UseTvSpatialNavOptions): boolean {
  const [isRemoteMode, setIsRemoteMode] = useState(false);

  useEffect(() => {
    const onPointer = () => setIsRemoteMode(false);
    window.addEventListener('pointerdown', onPointer, { passive: true });
    return () => window.removeEventListener('pointerdown', onPointer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      const inputType = tag === 'INPUT' ? (target as HTMLInputElement).type : '';
      const isTextInput =
        tag === 'TEXTAREA' ||
        (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'submit'].includes(inputType));

      // Media remote keys (Android TV / Smart TV / Media keyboards)
      switch (e.key) {
        case 'MediaPlayPause':
          e.preventDefault();
          dispatchTvMediaKey('play-pause');
          return;
        case 'MediaPlay':
          e.preventDefault();
          dispatchTvMediaKey('play');
          return;
        case 'MediaPause':
          e.preventDefault();
          dispatchTvMediaKey('pause');
          return;
        case 'MediaRewind':
        case 'MediaTrackPrevious':
          e.preventDefault();
          dispatchTvMediaKey('rewind');
          return;
        case 'MediaFastForward':
        case 'MediaTrackNext':
          e.preventDefault();
          dispatchTvMediaKey('forward');
          return;
        case 'AudioVolumeMute':
          dispatchTvMediaKey('mute');
          return;
        case 'ChannelUp':
        case 'PageUp':
          if (!isTextInput) {
            e.preventDefault();
            dispatchTvChannelStep(-1);
          }
          return;
        case 'ChannelDown':
        case 'PageDown':
          if (!isTextInput) {
            e.preventDefault();
            dispatchTvChannelStep(1);
          }
          return;
      }

      // Back / Escape handling
      if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack' || (e.key === 'Backspace' && !isTextInput)) {
        if (isTextInput && e.key === 'Escape') {
          target?.blur();
          e.preventDefault();
          return;
        }
        if (onBack && onBack()) {
          e.preventDefault();
          return;
        }
      }

      // D-pad spatial navigation
      let dir: Direction | null = null;
      if (e.key === 'ArrowUp') dir = 'up';
      else if (e.key === 'ArrowDown') dir = 'down';
      else if (e.key === 'ArrowLeft') dir = 'left';
      else if (e.key === 'ArrowRight') dir = 'right';

      if (!dir) return;

      // Let text inputs use left/right cursor unless user presses up/down to exit
      if (isTextInput && (dir === 'left' || dir === 'right')) {
        return;
      }

      // Let range sliders adjust value on left/right, exit on up/down
      if (tag === 'INPUT' && inputType === 'range' && (dir === 'left' || dir === 'right')) {
        return;
      }

      // If video container itself is focused in fullscreen, let player handle left/right seek
      if (
        (dir === 'left' || dir === 'right') &&
        document.fullscreenElement &&
        target?.dataset.tvVideoStage === 'true'
      ) {
        return;
      }

      const active = document.activeElement as HTMLElement | null;
      const next = findNextFocusable(active && active !== document.body ? active : null, dir);
      if (next) {
        e.preventDefault();
        setIsRemoteMode(true);
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  return isRemoteMode;
}
