import { useState } from 'react';
import { Lock, ShieldCheck, Store } from 'lucide-react';
import type { AuthUser } from '../types';
import { apiRequest, setAuthToken } from '../utils/apiClient';

interface AuthScreenProps {
  needsSetup: boolean;
  businessName: string;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({ needsSetup, businessName, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'setup' | 'login'>(needsSetup ? 'setup' : 'login');
  const [username, setUsername] = useState('superadmin');
  const [email, setEmail] = useState('lavloam02@gmail.com');
  const [fullName, setFullName] = useState('System Super Admin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ username, email, fullName, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-emerald-700 font-semibold text-sm">
            <Store className="w-5 h-5" />
            <span>{businessName}</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">
            {mode === 'setup' ? 'Claim Super Admin Account' : 'Sign in to Alpha POS'}
          </h1>
          <p className="text-sm text-slate-600">
            {mode === 'setup'
              ? 'First-run security setup: configure your primary Super Admin credentials to unlock the store terminal.'
              : 'Enter your staff username or email and password to access your authorized workspace.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 text-sm bg-red-50 border border-red-200 text-red-700 rounded-lg">
            {error}
          </div>
        )}

        {mode === 'setup' ? (
          <form onSubmit={handleSetup} className="space-y-4">
            <div>
              <label htmlFor="setup-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="setup-fullname"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="setup-username" className="block text-xs font-medium text-slate-700 mb-1">
                  Username
                </label>
                <input
                  id="setup-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label htmlFor="setup-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Admin Email
                </label>
                <input
                  id="setup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
            <div>
              <label htmlFor="setup-password" className="block text-xs font-medium text-slate-700 mb-1">
                Create Password (min 6 characters)
              </label>
              <input
                id="setup-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Choose a strong password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label htmlFor="setup-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                Confirm Password
              </label>
              <input
                id="setup-confirm"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? 'Securing Account...' : 'Activate Super Admin & Enter'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-identifier" className="block text-xs font-medium text-slate-700 mb-1">
                Username or Email
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="superadmin or email@company.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-60"
            >
              <Lock className="w-4 h-4" />
              {loading ? 'Verifying...' : 'Sign In'}
            </button>
            {needsSetup && (
              <button
                type="button"
                onClick={() => setMode('setup')}
                className="w-full text-xs text-slate-600 hover:text-slate-900 underline"
              >
                First-time setup? Claim Super Admin account
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
