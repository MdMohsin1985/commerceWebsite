import { useState } from 'react';

export default function AuthPage({ apiBase, onAuthSuccess, setBanner }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'forgot' | 'reset'
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Form fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetCode, setResetCode] = useState('');

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setBanner(null);
    setErrorMsg('');
    if (nextMode !== 'reset') {
      setInfoMsg('');
    }
    setPassword('');
    setConfirmPassword('');
    setResetCode('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBanner(null);
    setErrorMsg('');

    if ((mode === 'signup' || mode === 'reset') && password !== confirmPassword) {
      setErrorMsg('Passwords do not match');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'forgot') {
        const res = await fetch(`${apiBase}/api/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not send reset code');

        setInfoMsg(
          data.dev_reset_code
            ? `Reset code (dev/PoC): ${data.dev_reset_code} — valid for 15 minutes.`
            : data.message
        );
        setMode('reset');
        setPassword('');
        setConfirmPassword('');
        setResetCode('');
        return;
      }

      if (mode === 'reset') {
        const res = await fetch(`${apiBase}/api/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            code: resetCode,
            newPassword: password,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Password reset failed');

        setMode('login');
        setInfoMsg('');
        setPassword('');
        setConfirmPassword('');
        setResetCode('');
        setBanner({ type: 'success', text: data.message });
        return;
      }

      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? { name, email, password }
          : { email, password };

      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }

      onAuthSuccess(data.user, data.token, data.message);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const titleByMode = {
    login: 'Welcome Back',
    signup: 'Create Your Account',
    forgot: 'Forgot Password',
    reset: 'Set New Password',
  };

  const subtitleByMode = {
    login: 'Sign in with your email and password to auto-fill checkout and view your orders.',
    signup: 'Register a new account. Your password is encrypted before storing in PostgreSQL.',
    forgot: 'Enter your registered email address to generate a 6-digit password reset code.',
    reset: 'Enter the 6-digit reset code and choose a new password.',
  };

  const submitLabel = () => {
    if (mode === 'forgot') return busy ? 'Sending Code...' : 'Send Reset Code';
    if (mode === 'reset') return busy ? 'Resetting Password...' : 'Reset Password';
    if (mode === 'signup') return busy ? 'Creating Account...' : 'Create Account';
    return busy ? 'Signing In...' : 'Sign In';
  };

  return (
    <section className="panel auth-panel">
      <div className="auth-mode-tabs" role="tablist" aria-label="Authentication mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login' || mode === 'forgot' || mode === 'reset'}
          className={`admin-section-btn ${
            mode === 'login' || mode === 'forgot' || mode === 'reset' ? 'active' : ''
          }`}
          onClick={() => switchMode('login')}
        >
          Login
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          className={`admin-section-btn ${mode === 'signup' ? 'active' : ''}`}
          onClick={() => switchMode('signup')}
        >
          Sign Up
        </button>
      </div>

      <h2>{titleByMode[mode]}</h2>
      <p className="auth-subtitle">{subtitleByMode[mode]}</p>

      {mode === 'reset' && infoMsg && (
        <div className="auth-inline-info" role="status">
          {infoMsg}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {mode === 'signup' && (
          <label>
            Full Name
            <input
              type="text"
              minLength={2}
              maxLength={100}
              autoComplete="name"
              placeholder="e.g. Mohsin Khan"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
        )}

        <label>
          Email Address
          <input
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>

        {mode === 'reset' && (
          <label>
            6-Digit Reset Code
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="123456"
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
          </label>
        )}

        {(mode === 'login' || mode === 'signup' || mode === 'reset') && (
          <label>
            {mode === 'reset' ? 'New Password (min 6 characters)' : 'Password'}
            {mode === 'signup' && ' (min 6 characters)'}
            <div className="password-input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                minLength={mode === 'login' ? 1 : 6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="small-btn"
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>
        )}

        {mode === 'login' && (
          <div className="auth-forgot-row">
            <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>
              Forgot password?
            </button>
          </div>
        )}

        {(mode === 'signup' || mode === 'reset') && (
          <label>
            {mode === 'reset' ? 'Confirm New Password' : 'Confirm Password'}
            <input
              type={showPassword ? 'text' : 'password'}
              minLength={6}
              autoComplete="new-password"
              placeholder="••••••••"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </label>
        )}

        {errorMsg && (
          <div className="auth-inline-error" role="alert">
            {errorMsg}
          </div>
        )}

        <button type="submit" className="primary-btn" disabled={busy}>
          {submitLabel()}
        </button>
      </form>

      <p className="auth-switch-text">
        {mode === 'login' && (
          <>
            Don&apos;t have an account?{' '}
            <button type="button" className="link-btn" onClick={() => switchMode('signup')}>
              Sign Up
            </button>
          </>
        )}
        {mode === 'signup' && (
          <>
            Already have an account?{' '}
            <button type="button" className="link-btn" onClick={() => switchMode('login')}>
              Login
            </button>
          </>
        )}
        {mode === 'forgot' && (
          <button type="button" className="link-btn" onClick={() => switchMode('login')}>
            ← Back to Login
          </button>
        )}
        {mode === 'reset' && (
          <>
            <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>
              Request new code
            </button>
            {' · '}
            <button type="button" className="link-btn" onClick={() => switchMode('login')}>
              Back to Login
            </button>
          </>
        )}
      </p>
    </section>
  );
}
