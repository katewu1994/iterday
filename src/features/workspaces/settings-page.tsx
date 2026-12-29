import { useId, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ErrorMessage, Loading } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspace } from '@/data/workspace-context';
import { saveUsername } from '@/data/profile';
import type { useProfile } from '@/data/use-profile';
import { username, type Profile } from '@/domain/profile';
import { errorMessage } from '@/domain/validation';
import { useAuth } from '@/features/auth/auth-context';
import { LanguagePicker, useT } from '@/i18n/language';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';

const schema = z.object({ username });

export default function SettingsPage() {
  const t = useT();
  const { user, testLogin } = useAuth();
  const { repo } = useWorkspace();
  const profile = useOutletContext<ReturnType<typeof useProfile>>();
  const id = useId();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Profile | null>(null);
  const [draft, setDraft] = useState<{ base: Profile | null; initial: string } | null>(null);
  const request = useRef<{ name: string | null; id: string } | null>(null);
  const latest =
    saved && (!profile.value || saved.updatedAt.valueOf() > profile.value.updatedAt.valueOf())
      ? saved
      : profile.value;
  const currentName = latest?.username ?? profile.defaultName;
  const connected = profile.username !== null;
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    values: { username: draft?.initial ?? currentName },
  });
  const input = useWatch({ control: form.control, name: 'username' });
  const { isDirty, isSubmitting, errors } = form.formState;
  useUnsavedChanges(isDirty || isSubmitting);
  const changedElsewhere =
    connected && draft && draft.base?.lastOperationId !== latest?.lastOperationId;

  // Follow live updates until typing starts. Preserve the original version
  // during an edit so another tab can never silently replace the draft.
  function edit(value: string) {
    const start = draft ?? { base: latest, initial: currentName };
    setDraft(value === start.initial ? null : start);
    setError('');
  }

  async function submit(values: z.infer<typeof schema>) {
    if (!draft || isSubmitting || !connected || changedElsewhere) return;
    const name = values.username === profile.defaultName ? null : values.username;
    if (request.current?.name !== name) request.current = { name, id: repo.newId() };
    setError('');
    try {
      const result = await saveUsername(repo, draft.base, name, request.current.id);
      repo.assertCurrent();
      request.current = null;
      setSaved(result);
      setDraft(null);
      form.reset({ username: result?.username ?? profile.defaultName });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="management settings-page">
      <header className="page-header">
        <h1>{t('Settings')}</h1>
      </header>
      <section className="panel">
        <div className="language-setting">
          <LanguagePicker showLabel />
        </div>
        <div className="profile-account">
          <span className="muted">{testLogin ? t('Test account') : t('Google account')}</span>
          <bdi>{testLogin ? repo.defaultName : user?.email || repo.uid}</bdi>
        </div>
        {profile.error ? (
          <>
            <ErrorMessage>{profile.error}</ErrorMessage>
            <Button variant="outline" onClick={profile.retry}>
              {t('Retry')}
            </Button>
          </>
        ) : !connected ? (
          <Loading label={t('Loading your username…')} />
        ) : null}
        {(connected || draft) && (
          <form noValidate onSubmit={(event) => void form.handleSubmit(submit)(event)}>
            <div className="field">
              <label htmlFor={id}>{t('Username')}</label>
              <Input
                id={id}
                required
                dir="auto"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                readOnly={isSubmitting}
                aria-invalid={!!errors.username}
                aria-describedby={id + '-hint' + (errors.username ? ' ' + id + '-error' : '')}
                {...form.register('username', { onChange: (event) => edit(event.target.value) })}
              />
              <p id={id + '-hint'} className="muted text-xs">
                {testLogin
                  ? t('Changing this name keeps your test login the same.')
                  : t('This name appears in Personal and all your teams.')}
              </p>
              {errors.username && (
                <span className="field-error" id={id + '-error'} role="alert">
                  {t.message(errors.username.message)}
                </span>
              )}
            </div>
            {changedElsewhere && !isSubmitting ? (
              <div className="review-conflict">
                <p role="alert">
                  {t('Your username changed in another window. Your input has been kept.')}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    request.current = null;
                    setDraft(null);
                    form.reset({ username: currentName });
                    form.setFocus('username');
                    setError('');
                  }}
                >
                  {t('Load saved name')}
                </Button>
              </div>
            ) : (
              <>
                {error && <ErrorMessage>{error}</ErrorMessage>}
                <div className="form-actions">
                  {input !== profile.defaultName && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={isSubmitting}
                      onClick={() => {
                        edit(profile.defaultName);
                        form.setValue('username', profile.defaultName, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                        form.setFocus('username');
                      }}
                    >
                      {t('Use default')}
                    </Button>
                  )}
                  <Button type="submit" disabled={!connected || !isDirty || isSubmitting}>
                    {isSubmitting ? t('Saving…') : t('Save username')}
                  </Button>
                </div>
              </>
            )}
            <p role="status" className="form-result">
              {connected && saved && saved.lastOperationId === latest?.lastOperationId && !draft
                ? t('Username saved.')
                : ''}
            </p>
          </form>
        )}
      </section>
    </div>
  );
}
