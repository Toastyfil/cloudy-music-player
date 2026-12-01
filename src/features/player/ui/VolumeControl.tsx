import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { IconButton } from '@/shared/ui/Button';
import { Popover } from '@/shared/ui/Popover';
import { usePlayerStore } from '../store/playerStore';

const PANEL_WIDTH = 54;
const SLIDER_HEIGHT = 96;

/**
 * The volume button and the tall popover it opens: speaker at the top, a
 * vertical track, and the level in percent underneath.
 */
export function VolumeControl({ onDark = false }: { onDark?: boolean }) {
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);

  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);

  const effective = muted ? 0 : volume;
  const Icon = effective === 0 ? VolumeX : effective < 0.5 ? Volume1 : Volume2;

  const reveal = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const conceal = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), 160);
  };

  const setFromY = useCallback(
    (clientY: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || !rect.height) return;
      setVolume(1 - (clientY - rect.top) / rect.height);
    },
    [setVolume],
  );

  return (
    <div className="flex items-center" onMouseEnter={reveal} onMouseLeave={conceal}>
      <IconButton
        ref={setAnchor}
        label={muted ? 'Unmute' : 'Mute'}
        onClick={toggleMute}
        onFocus={reveal}
        aria-expanded={open}
        className={onDark ? 'text-white/65 hover:bg-white/10 hover:text-white' : undefined}
      >
        <Icon size={16} />
      </IconButton>

      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        width={PANEL_WIDTH}
        align="center"
        gap={12}
        className="fixed z-[80] rounded-[20px] border border-line bg-[color:var(--bg-elevated)] px-0 pb-2.5 pt-2 shadow-[var(--shadow)]"
      >
        <div
          className="flex flex-col items-center"
          onMouseEnter={reveal}
          onMouseLeave={conceal}
          onWheel={(event) => setVolume(volume - Math.sign(event.deltaY) * 0.02)}
        >
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="flex h-7 w-full items-center justify-center text-text/85 transition-colors hover:text-text"
          >
            <Icon size={13} />
          </button>

          <div
            ref={trackRef}
            role="slider"
            aria-label="Volume"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(effective * 100)}
            tabIndex={0}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setFromY(event.clientY);
            }}
            onPointerMove={(event) => {
              if (event.buttons === 1) setFromY(event.clientY);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
                event.preventDefault();
                setVolume(volume + 0.05);
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
                event.preventDefault();
                setVolume(volume - 0.05);
              }
            }}
            style={{ height: SLIDER_HEIGHT }}
            className="relative mx-auto my-1.5 w-1.5 cursor-pointer touch-none rounded-full bg-[color:var(--track)] focus-ring"
          >
            <div
              className="absolute inset-x-0 bottom-0 rounded-full bg-[color:var(--text)]"
              style={{ height: `${effective * 100}%` }}
            />
          </div>

          <span className="text-[10.5px] font-medium tabular-nums text-muted">{Math.round(effective * 100)}%</span>
        </div>
      </Popover>
    </div>
  );
}
