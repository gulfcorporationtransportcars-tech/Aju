/** Password entry with show / hide and a "Generate" button; shared by the add-user form and the reset dialog. */
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import { MIN_PASSWORD_LENGTH, PASSWORD_NEEDS_LETTER_AND_DIGIT } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { ADORNMENT_BUTTON, Button, cn, Field, Input } from '@/core/ui';
import { generatePassword } from './lib';
import { m } from './messages';

export interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
  error?: string;
  autoFocus?: boolean;
  className?: string;
}

export function PasswordField({ label, value, onChange, visible, onVisibleChange, error, autoFocus, className }: PasswordFieldProps) {
  const { tr } = useI18n();
  const ToggleIcon = visible ? EyeOff : Eye;
  const toggleLabel = tr(visible ? m.hidePassword : m.showPassword);
  return (
    <Field label={label} required hint={tr(PASSWORD_NEEDS_LETTER_AND_DIGIT ? m.passwordHintStrong : m.passwordHint, { n: MIN_PASSWORD_LENGTH })} error={error} className={className}>
      <div className="flex min-w-0 gap-2">
        <Input
          type={visible ? 'text' : 'password'}
          ltr
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="new-password"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus={autoFocus}
          data-testid="password-input"
          trailing={
            <button
              type="button"
              onClick={() => onVisibleChange(!visible)}
              aria-label={toggleLabel}
              aria-pressed={visible}
              title={toggleLabel}
              className={cn(
                'grid shrink-0 place-items-center rounded-md text-ink-3 transition-[color,background-color,border-color] hover:bg-sunken hover:text-ink',
                ADORNMENT_BUTTON.md,
              )}
            >
              <ToggleIcon className="size-4" aria-hidden="true" />
            </button>
          }
        />
        <Button
          icon={Sparkles}
          className="shrink-0"
          data-testid="password-generate"
          onClick={() => {
            onChange(generatePassword());
            onVisibleChange(true);
          }}
        >
          {tr(m.generate)}
        </Button>
      </div>
    </Field>
  );
}
