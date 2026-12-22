import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {AdminSessionContext} from '../utils/adminSession';

export function AdminGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'locked' | 'open'>('checking');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const expire = useCallback((message = 'Sesi admin berakhir. Masukkan PIN kembali.') => {
    setPin('');
    setError(message);
    setStatus('locked');
  }, []);
  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Workspace-Client': 'tester' } });
    } catch {
      // Tetap kunci UI lokal meskipun jaringan gagal.
    } finally {
      setPin('');
      setError('');
      setBusy(false);
      setStatus('locked');
    }
  }, []);
  const session = useMemo(() => ({ logout, expire }), [logout, expire]);

  useEffect(() => {
    let alive = true;
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { authenticated?: boolean }) => {
        if (alive) setStatus(data.authenticated ? 'open' : 'locked');
      })
      .catch(() => {
        if (alive) setStatus('locked');
      });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !pin.trim()) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Workspace-Client': 'tester' },
        body: JSON.stringify({ pin: pin.trim() }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'PIN admin salah.');
      setPin('');
      setStatus('open');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN admin salah.');
    } finally {
      setBusy(false);
    }
  };

  if (status === 'open') return <AdminSessionContext.Provider value={session}>{children}</AdminSessionContext.Provider>;
  if (status === 'checking') {
    return <div className="flex min-h-screen items-center justify-center bg-[#F2F6F5] text-sm text-[#52616E]">Memeriksa sesi...</div>;
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F2F6F5] p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-lg border border-[#DCE2E7] bg-white p-5">
        <div>
          <h1 className="text-xl font-semibold text-[#202D35]">Masuk Admin</h1>
          <p className="mt-1 text-sm text-[#52616E]">Masukkan PIN admin untuk membuka halaman ini.</p>
        </div>
        <label className="block text-sm font-medium text-[#202D35]">
          PIN admin
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            required
            aria-label="PIN admin"
            value={pin}
            onChange={(event) => setPin(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-md border border-[#BCC8D1] px-3 text-base outline-none focus:border-[#216B57]"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-md border border-[#DFA4A4] bg-[#FFF1F1] p-3 text-sm text-[#9B2C2C]">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !pin.trim()}
          className="min-h-11 w-full rounded-md bg-[#216B57] text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Memeriksa...' : 'Masuk'}
        </button>
      </form>
    </div>
  );
}
