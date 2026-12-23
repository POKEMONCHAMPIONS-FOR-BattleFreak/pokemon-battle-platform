import { useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from './AuthProvider';

type AuthDialogProps = { onClose: () => void };

export function AuthDialog({ onClose }: AuthDialogProps) {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');

    try {
      if (mode === 'signin') {
        await signIn(username, password);
        onClose();
      } else {
        if (!displayName.trim()) throw new Error('請輸入公開顯示暱稱。');
        const result = await signUp(username, password, displayName.trim());
        if (result.confirmationRequired) {
          setNotice('帳號已建立，但目前 Supabase 仍要求 Email 確認。請先關閉 Authentication 的 Confirm Email；由於本平台不收集信箱，這個尚未確認的帳號需要在 Supabase Auth → Users 刪除後重新註冊。');
        } else {
          setNotice('註冊成功，已自動登入。');
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗，請稍後再試。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-8" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="auth-title" className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">VGC ARENA ACCOUNT</p>
            <h2 id="auth-title" className="mt-2 text-2xl font-black">{mode === 'signin' ? '選手登入' : '建立選手帳號'}</h2>
            <p className="mt-2 text-sm text-slate-400">只需要選手 ID 和密碼，不需要電子郵件。</p>
          </div>
          <button type="button" aria-label="關閉" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X size={20} /></button>
        </div>

        {!isSupabaseConfigured && (
          <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">
            尚未設定 Supabase 環境變數。請先設定 VITE_SUPABASE_URL 與 VITE_SUPABASE_PUBLISHABLE_KEY。
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-sm text-slate-300">
            選手 ID
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value.toLowerCase())}
              required
              minLength={3}
              maxLength={24}
              pattern="[a-zA-Z0-9_]{3,24}"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              className="mt-2 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-3 text-white outline-none focus:border-cyan-300"
              placeholder="例如：trainer_001"
            />
            <span className="mt-2 block text-xs text-slate-500">3～24 個英文字母、數字或底線；不區分大小寫。</span>
          </label>
          {mode === 'signup' && <label className="block text-sm text-slate-300">
            公開顯示暱稱
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} required minLength={1} maxLength={24} autoComplete="nickname" className="mt-2 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-3 text-white outline-none focus:border-cyan-300" placeholder="例如：寶可夢訓練家" />
            <span className="mt-2 block text-xs text-slate-500">可使用中文、英文及數字，最多 24 個字元；其他選手會看到這個名稱。</span>
          </label>}
          <label className="block text-sm text-slate-300">
            密碼
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="mt-2 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-3 text-white outline-none focus:border-cyan-300" placeholder="至少 8 個字元" />
          </label>

          {error && <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
          {notice && <p role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}

          <button type="submit" disabled={busy || !isSupabaseConfigured} className="w-full rounded-xl bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? '處理中…' : mode === 'signin' ? '登入' : '註冊'}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-400">
          {mode === 'signin' ? '還沒有帳號？' : '已經有帳號？'}
          <button type="button" onClick={() => {
            setMode(mode === 'signin' ? 'signup' : 'signin');
            setError('');
            setNotice('');
          }} className="ml-2 font-semibold text-cyan-300 hover:text-cyan-200">
            {mode === 'signin' ? '立即註冊' : '返回登入'}
          </button>
        </p>
      </section>
    </div>
  );
}
