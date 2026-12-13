/**
 * Chime controls: switch the sound on or off (remembered on this device) and
 * test it. Browsers only let a page make sound after a tap, so switching the
 * sound on is also what starts the audio output.
 */
import { BellRing, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Button, cn, useToast } from '@/core/ui';
import { m } from '../messages';
import { useKdsPrefs } from '../prefs';
import { chimeLength, playChime, unlockAudio, useAudioStatus } from '../sound';

const CONTROL = 'h-12 px-4 text-base';

export function SoundControl({ className }: { className?: string }) {
  const { tr } = useI18n();
  const toast = useToast();
  const soundOn = useKdsPrefs((s) => s.soundOn);
  const setSoundOn = useKdsPrefs((s) => s.setSoundOn);
  const status = useAudioStatus();

  if (status === 'unsupported') {
    return (
      <p data-testid="kds-sound-unsupported" className={cn('inline-flex h-12 items-center gap-2 px-1 text-[15px] text-ink-2', className)}>
        <VolumeX className="size-5 shrink-0" aria-hidden="true" />
        <span>{tr(m.soundUnsupported)}</span>
      </p>
    );
  }

  const start = async (): Promise<boolean> => {
    const audible = await unlockAudio();
    if (!audible) toast.error(tr(m.soundFailed));
    return audible;
  };

  const toggle = async () => {
    if (soundOn && status === 'running') {
      setSoundOn(false);
      return;
    }
    // Off → on, or on but still waiting for the browser: this tap is what lets it play.
    setSoundOn(true);
    if (await start()) playChime('new');
  };

  const test = async () => {
    if (!(await start())) return;
    playChime('new');
    playChime('delayed', chimeLength('new') + 0.35);
    toast.info(tr(m.testPlayed), { id: 'kds-test-chime' });
  };

  const waiting = soundOn && status !== 'running';
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Button
        size="lg"
        variant={soundOn && !waiting ? 'outline' : 'secondary'}
        icon={!soundOn ? VolumeX : waiting ? BellRing : Volume2}
        aria-pressed={soundOn}
        title={tr(soundOn ? m.soundOnHint : m.soundOffHint)}
        data-testid="kds-sound-toggle"
        data-sound={!soundOn ? 'off' : waiting ? 'waiting' : 'on'}
        onClick={() => void toggle()}
        className={cn(CONTROL, soundOn && !waiting && 'bg-accent-soft', waiting && 'border-warn/60 bg-warn-soft text-warn')}
      >
        {tr(!soundOn ? m.enableSound : waiting ? m.soundWaiting : m.soundOn)}
      </Button>
      {soundOn ? (
        <Button size="lg" title={tr(m.testChimeHint)} data-testid="kds-sound-test" onClick={() => void test()} className={CONTROL}>
          {tr(m.testChime)}
        </Button>
      ) : null}
    </div>
  );
}
