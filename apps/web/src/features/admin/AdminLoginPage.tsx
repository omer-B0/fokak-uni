import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AdminApiError, adminApiPost } from '../../lib/adminApiClient';
import { useAdminAuth } from '../../stores/adminAuth';

export default function AdminLoginPage() {
  const { state, refresh } = useAdminAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (state.status === 'authenticated') {
    return <Navigate to="/admin/orders" replace />;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await adminApiPost('/admin/login', { email, password });
      await refresh();
      navigate('/admin/orders');
    } catch (err) {
      // Only a real response from the server (AdminApiError) can mean
      // "your credentials were rejected" — a network failure (fetch
      // itself throwing, no response at all) is a different problem and
      // must not be reported as a wrong password. Same distinction
      // PosLoginPage already makes for the POS.
      if (err instanceof AdminApiError) {
        setError(err.status === 429 ? 'Too many attempts. Please wait and try again.' : 'Invalid email or password.');
      } else {
        setError('Could not connect. Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <h1 className="mb-6 text-xl font-semibold text-fokak-navy">FOKAK Admin</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-gray-700">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded border px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-gray-700">Password</span>
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded border px-3 py-2 text-sm"
            />
          </label>
          {error && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-fokak-navy px-4 py-2 text-sm font-medium text-white hover:bg-fokak-navy disabled:opacity-50"
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
