import { useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Popover } from '@/shared/ui/Popover';
import { useSettingsStore } from '@/features/settings/store/settingsStore';

const SPEED_PRESETS = [0.8, 0.9, 1, 1.15, 1.25, 1.35];
const SPEED_PRESET_LABELS: Record<number, string> = { 1: '1.0' };
const SPEED_MIN = 0.5;
const SPEED_MAX = 2;
const SPEED_STEP = 0.05;
const PITCH_MIN = -12;
const PITCH_MAX = 12;
const PITCH_STEP = 0.5;

function formatSpeed(value: number) {
  return `×${value.toFixed(2).replace(/0$/, '')}`;
}

function formatPitch(value: number) {
  const rounded = Math.abs(value) < 0.05 ? 0 : value;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} st`;
}

/**
 * A ruler with fine ticks and a marker over the current value. Dragging it, or
 * the arrow keys, sets the value — the same feel as the reference panel.
 */
function Ruler({
  value,
  min,
  max,
  step,
  onChange,
  label,
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));

  const setFromX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    const position = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const next = min + position * (max - min);
    onChange(Math.round(next / step) * step);
  };

  return (
    <div className={cn('relative pt-3 transition-opacity', disabled && 'opacity-45')}>
      <span
        aria-hidden
        className="pointer-events-none absolute top-0 h-0 w-0 -translate-x-1/2"
        style={{
          left: `${ratio * 100}%`,
          borderLeft: '4px solid transparent',
          borderRight: '4px solid transparent',
          borderTop: '6px solid var(--text)',
        }}
      />
      <div
        ref={trackRef}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={(event) => {
          if (disabled) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setFromX(event.clientX);
        }}
        onPointerMove={(event) => {
          if (disabled || event.buttons !== 1) return;
          setFromX(event.clientX);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
            event.preventDefault();
            onChange(value - step);
          }
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
            event.preventDefault();
            onChange(value + step);
          }
        }}
        className={cn(
          'flex h-5 touch-none items-start justify-between',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer focus-ring',
        )}
      >
        {Array.from({ length: 41 }).map((_, index) => (
          <span
            key={index}
            aria-hidden
            className={cn('w-px rounded-full', index % 4 === 0 ? 'h-4' : 'h-2.5')}
            style={{ background: index / 40 <= ratio + 0.0001 ? 'var(--text)' : 'var(--track)' }}
          />
        ))}
      </div>
    </div>
  );
}

function Stepper({
  value,
  onMinus,
  onPlus,
  min,
  max,
  disabled = false,
  label,
  display,
}: {
  value: number;
  onMinus: () => void;
  onPlus: () => void;
  min: number;
  max: number;
  disabled?: boolean;
  label: string;
  display: string;
}) {
  return (
    <div className="mt-2.5 flex items-center gap-2">
      <button
        type="button"
        onClick={onMinus}
        disabled={disabled || value <= min + 0.001}
        aria-label={`${label} down`}
        className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--surface-hover)] text-[15px] leading-none text-muted transition-colors hover:bg-[color:var(--surface-active)] hover:text-text disabled:opacity-35"
      >
        −
      </button>
      <div className="flex h-8 flex-1 items-center justify-center rounded-lg bg-[color:var(--surface-hover)] text-[12px] font-medium tabular-nums">
        {display}
      </div>
      <button
        type="button"
        onClick={onPlus}
        disabled={disabled || value >= max - 0.001}
        aria-label={`${label} up`}
        className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--surface-hover)] text-[15px] leading-none text-muted transition-colors hover:bg-[color:var(--surface-active)] hover:text-text disabled:opacity-35"
      >
        +
      </button>
    </div>
  );
}

function Switch({ value, onChange, label }: { value: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      onClick={() => onChange(!value)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200',
        value ? 'bg-text' : 'bg-[color:var(--track)]',
      )}
    >
      <span
        className={cn(
          'absolute left-0 top-0.5 h-4 w-4 rounded-full transition-transform duration-200',
          value ? 'translate-x-[18px] bg-[color:var(--bg)]' : 'translate-x-0.5 bg-[color:var(--text)]',
        )}
      />
    </button>
  );
}

function ToggleRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-[7px]">
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium leading-tight text-text">{label}</p>
        <p className="mt-0.5 text-[10.5px] leading-snug text-faint">{hint}</p>
      </div>
      <Switch value={value} onChange={onChange} label={label} />
    </div>
  );
}

export function SpeedPitchPanel() {
  const speed = useSettingsStore((state) => state.tempo);
  const pitch = useSettingsStore((state) => state.pitch);
  const link = useSettingsStore((state) => state.linkSpeedPitch);
  const keep = useSettingsStore((state) => state.keepTuning);
  const reverbMix = useSettingsStore((state) => state.dsp.reverbMix);
  const setTempo = useSettingsStore((state) => state.setTempo);
  const setPitch = useSettingsStore((state) => state.setPitch);
  const setLinkSpeedPitch = useSettingsStore((state) => state.setLinkSpeedPitch);
  const setKeepTuning = useSettingsStore((state) => state.setKeepTuning);
  const setDsp = useSettingsStore((state) => state.setDsp);

  // Linked, the pitch is whatever the speed implies — an octave is a 2× tape.
  const shownPitch = link ? 12 * Math.log2(speed) : pitch;
  const reverbOn = reverbMix > 0.01;

  return (
    <div className="p-3.5">
      <div className="mb-3.5 flex flex-wrap gap-1">
        {SPEED_PRESETS.map((preset) => {
          const active = Math.abs(speed - preset) < 0.005;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => setTempo(preset)}
              aria-pressed={active}
              className={cn(
                'h-6 rounded-full px-[7px] text-[10.5px] font-medium tabular-nums transition-colors',
                active
                  ? 'bg-[color:var(--surface-hover)] text-text'
                  : 'text-muted hover:bg-[color:var(--surface)] hover:text-text',
              )}
            >
              x{SPEED_PRESET_LABELS[preset] ?? preset}
            </button>
          );
        })}
      </div>

      <section>
        <span className="mb-1 block text-[12.5px] font-medium">Speed</span>
        <Ruler value={speed} min={SPEED_MIN} max={SPEED_MAX} step={SPEED_STEP} onChange={setTempo} label="Speed" />
        <Stepper
          value={speed}
          min={SPEED_MIN}
          max={SPEED_MAX}
          label="Speed"
          display={formatSpeed(speed)}
          onMinus={() => setTempo(speed - SPEED_STEP)}
          onPlus={() => setTempo(speed + SPEED_STEP)}
        />
      </section>

      <section className="mt-4">
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[12.5px] font-medium">Pitch</span>
          {link ? <span className="text-[10.5px] text-faint">Follows speed</span> : null}
        </div>
        <Ruler
          value={shownPitch}
          min={PITCH_MIN}
          max={PITCH_MAX}
          step={PITCH_STEP}
          onChange={setPitch}
          label="Pitch"
          disabled={link}
        />
        <Stepper
          value={shownPitch}
          min={PITCH_MIN}
          max={PITCH_MAX}
          label="Pitch"
          display={formatPitch(shownPitch)}
          disabled={link}
          onMinus={() => setPitch(pitch - PITCH_STEP)}
          onPlus={() => setPitch(pitch + PITCH_STEP)}
        />
      </section>

      <div className="mt-3.5 border-t border-line pt-1">
        <ToggleRow
          label="Link speed to pitch"
          hint="Vinyl & tape style: speed alters pitch"
          value={link}
          onChange={setLinkSpeedPitch}
        />
        <ToggleRow
          label="Keep across tracks"
          hint={keep ? 'Settings stay active for upcoming tracks' : 'Each new song starts at normal speed'}
          value={keep}
          onChange={setKeepTuning}
        />
        <ToggleRow
          label="Reverb"
          hint="Atmospheric space & ambient depth"
          value={reverbOn}
          onChange={(next) => setDsp({ reverbMix: next ? 0.28 : 0 })}
        />
      </div>
    </div>
  );
}

/** The player-bar chip that opens the panel. */
export function SpeedPitchButton() {
  const speed = useSettingsStore((state) => state.tempo);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Speed and pitch"
        aria-expanded={open}
        title="Speed & pitch"
        className={cn(
          'flex h-7 items-center rounded-full px-2 text-[11px] font-medium tabular-nums transition-colors',
          open ? 'bg-[color:var(--surface)] text-text' : 'text-muted hover:bg-[color:var(--surface)] hover:text-text',
        )}
      >
        {formatSpeed(speed)}
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={296} align="end">
        <SpeedPitchPanel />
      </Popover>
    </>
  );
}
