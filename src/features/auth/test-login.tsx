import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorMessage } from '@/components/feedback';
import { useT } from '@/i18n/language';
import { useAuth } from './auth-context';
import type { TestLogin } from './test-credentials';

const login = z.object({
  account: z.string().trim().min(1, 'Enter your test account.'),
  password: z.string().min(1, 'Enter your test password.'),
});

export function TestAccountForm({
  busy,
  submit,
}: {
  busy: boolean;
  submit: (input: TestLogin) => Promise<void>;
}) {
  const t = useT();
  const { error, clearError } = useAuth();
  const id = useId();
  const [visible, setVisible] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof login>>({
    resolver: zodResolver(login),
    defaultValues: { account: '', password: '' },
    mode: 'onTouched',
  });
  const pending = busy || isSubmitting;
  return (
    <form
      method="post"
      noValidate
      className="test-login"
      onChange={error ? clearError : undefined}
      onSubmit={(event) => void handleSubmit(submit)(event)}
    >
      <div className="field">
        <label htmlFor={id + '-account'}>{t('Test account')}</label>
        {errors.account && (
          <span className="field-error" id={id + '-account-error'}>
            {t.message(errors.account.message)}
          </span>
        )}
        <Input
          id={id + '-account'}
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          required
          maxLength={48}
          readOnly={busy}
          aria-invalid={!!errors.account}
          aria-describedby={errors.account ? id + '-account-error' : undefined}
          {...register('account')}
        />
      </div>
      <div className="field">
        <label htmlFor={id + '-password'}>{t('Password')}</label>
        {errors.password && (
          <span className="field-error" id={id + '-password-error'}>
            {t.message(errors.password.message)}
          </span>
        )}
        <div className="password-input">
          <Input
            id={id + '-password'}
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="done"
            required
            readOnly={busy}
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? id + '-password-error' : undefined}
            {...register('password')}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('Show password')}
            aria-pressed={visible}
            aria-controls={id + '-password'}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {t.message(errors.account?.message ?? errors.password?.message)}
      </span>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? t('Signing in…') : t('Sign in')}
      </Button>
    </form>
  );
}
