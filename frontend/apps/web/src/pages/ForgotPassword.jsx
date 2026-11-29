import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useGates } from '@/hooks/useGates';
import { AuthError, AuthField, AuthShell, Spinner } from '@/components/layout/AuthShell';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ApiError } from '@/lib/api';
import { useRequestResetLink, useResetPassword } from '@/queries';

/**
 * Password recovery on the platform's email-link flow, one component for both routes:
 * - `/forgot-password`: ask for the address, the backend mails a `/reset-password?token=…` link.
 * - `/reset-password?token=…`: choose the new password.
 *
 * The "sent" copy is conditional on nothing: the backend answers the same for unknown addresses,
 * so the screen must not say whether the address has an account.
 */

/** `AuthShell`'s marketing column — the login panel's own three, so the detour looks the same. */
const BENEFITS = [
  {
    icon: '/images/auth/plane.png',
    title: 'VIP experiences',
    body: 'Access invite-only events and red-carpet treatment',
  },
  {
    icon: '/images/auth/slots.png',
    title: '7000+ games',
    body: 'Explore a menu with more than 7,000 slots, table games, and live games',
  },
  {
    icon: '/images/auth/vip.png',
    title: 'Exclusive Club',
    body: 'Discover an exclusive set of live games with unparalleled bet limits',
  },
];

/** The server's floor (`auth.validators.js` `password`). */
const MIN_PASSWORD = 8;

export function ForgotPassword() {
  const navigate = useNavigate();
  const gates = useGates();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  // A B2B site's players are all agent players, whose agent resets their logins: Log in instead, as /agent.
  const b2b = gates.policy('business_model') === 'b2b';
  useEffect(() => {
    if (b2b) navigate('/login', { replace: true });
  }, [b2b, navigate]);

  const [step, setStep] = useState(token ? 'password' : 'email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  /** Bumped on every refusal so `AuthError` remounts and the shake replays. */
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState(null);

  const request = useRequestResetLink();
  const reset = useResetPassword();
  const busy = request.isPending || reset.isPending;

  const refuse = (failure, { field = false } = {}) => {
    setAttempt((count) => count + 1);
    if (field) setFieldError(failure);
    else setError(failure);
  };
  const clear = () => {
    setError('');
    setFieldError('');
  };

  async function onRequest(event) {
    event.preventDefault();
    clear();
    try {
      await request.mutateAsync(email.trim().toLowerCase());
      setStep('sent');
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.code === 'VALIDATION_ERROR') {
        refuse(failure.fieldError('email') ?? failure.message, { field: true });
        return;
      }
      refuse(failure.message);
    }
  }

  async function onReset(event) {
    event.preventDefault();
    clear();
    try {
      const answer = await reset.mutateAsync({ token, newPassword: password });
      // No session comes back, by design: every session on the account was just revoked.
      setDone({ revoked: Number(answer?.revokedSessions ?? 0) });
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.code === 'AUTH_PASSWORD_REUSED') {
        refuse('That is the password you already have. Choose a different one.', { field: true });
        return;
      }
      if (failure.code === 'VALIDATION_ERROR') {
        refuse(failure.fieldError('newPassword') ?? failure.message, { field: true });
        return;
      }
      // An expired or used token: the server's message, plus a way to ask for a new link.
      refuse(failure.message);
    }
  }

  if (done) {
    return (
      <AuthShell
        heading="Password changed"
        image="/images/auth/login-hero.png"
        title="Enjoy premium gaming"
        benefits={BENEFITS}
        providers={false}
        footer={
          <p className="text-sm leading-6 text-trunks">
            Changed your mind?{' '}
            <Link to="/" className="text-piccolo hover:underline">
              Back to the site
            </Link>
          </p>
        }
      >
        <div className="grid gap-4">
          <p className="flex items-center gap-2 text-sm leading-6 text-bulma">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-piccolo/10 text-piccolo">
              <Icon name="check" size={18} />
            </span>
            Your password has been changed.
          </p>
          <p className="text-sm leading-6 text-trunks">
            {done.revoked > 0
              ? `Every device signed in to this account has been signed out — ${done.revoked} session${done.revoked === 1 ? '' : 's'} ended.`
              : 'Every device signed in to this account has been signed out.'}
          </p>
          <Button fullWidth className="text-base" onClick={() => navigate('/login')}>
            Log in
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      heading={step === 'password' ? 'Choose a new password' : step === 'sent' ? 'Check your email' : 'Reset your password'}
      image="/images/auth/login-hero.png"
      title="Enjoy premium gaming"
      benefits={BENEFITS}
      providers={false}
      footer={
        <div className="grid gap-2">
          <p className="flex flex-wrap items-center gap-2 text-sm leading-6 text-trunks">
            Remembered it?
            <Link to="/login" className="text-piccolo hover:underline">
              Log in
            </Link>
          </p>
          {gates.canSignUp() && (
            <p className="flex flex-wrap items-center gap-2 text-sm leading-6 text-trunks">
              Don&rsquo;t have an account?
              <Link to="/register" className="text-piccolo hover:underline">
                Create account
              </Link>
            </p>
          )}
        </div>
      }
    >
      {step === 'email' && (
        <form className="grid gap-3" onSubmit={onRequest} noValidate>
          <p className="text-sm leading-5 text-trunks">
            Enter the email address on your account and we will send you a link to set a new password.
          </p>
          <AuthField
            id="email"
            label="Email"
            type="email"
            value={email}
            onChange={setEmail}
            autoComplete="email"
            error={fieldError}
            disabled={busy}
          />
          <AuthError attempt={attempt}>{error}</AuthError>
          <Button
            type="submit"
            fullWidth
            disabled={busy || !email.trim()}
            className="text-base disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy && <Spinner />}
            {busy ? 'Sending link' : 'Send link'}
          </Button>
        </form>
      )}

      {step === 'sent' && (
        <div className="grid gap-3">
          <p className="text-sm leading-5 text-trunks">
            If <span className="text-bulma">{email.trim().toLowerCase()}</span> has an account, a reset link is on
            its way to it. Open the link to choose a new password.
          </p>
          <button
            type="button"
            onClick={() => {
              clear();
              setStep('email');
            }}
            className="cursor-pointer text-sm leading-6 text-trunks hover:text-bulma hover:underline"
          >
            Use a different address, or send a new link
          </button>
        </div>
      )}

      {step === 'password' && (
        <form className="grid gap-3" onSubmit={onReset} noValidate>
          <p className="text-sm leading-5 text-trunks">
            Choose a new password — at least {MIN_PASSWORD} characters.
          </p>
          <AuthField
            id="newPassword"
            label="New password"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            error={fieldError}
            disabled={busy}
          />
          <AuthError attempt={attempt}>{error}</AuthError>
          <Button
            type="submit"
            fullWidth
            disabled={busy || password.length < MIN_PASSWORD}
            className="text-base disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy && <Spinner />}
            {busy ? 'Saving' : 'Change password'}
          </Button>
          {error && (
            <button
              type="button"
              onClick={() => {
                clear();
                setStep('email');
                navigate('/forgot-password', { replace: true });
              }}
              className="cursor-pointer text-sm leading-6 text-trunks hover:text-bulma hover:underline"
            >
              Send a new link
            </button>
          )}
        </form>
      )}
    </AuthShell>
  );
}
