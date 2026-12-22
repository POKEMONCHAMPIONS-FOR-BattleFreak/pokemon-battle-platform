import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string) => Promise<{ confirmationRequired: boolean }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const USERNAME_PATTERN = /^[a-z0-9_]{3,24}$/;

function getInternalAuthDomain() {
  const projectUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!projectUrl) return 'localhost';
  try {
    return new URL(projectUrl).hostname;
  } catch {
    return 'localhost';
  }
}

const INTERNAL_AUTH_DOMAIN = getInternalAuthDomain();

function normalizeUsername(value: string) {
  const username = value.trim().toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('選手 ID 必須為 3～24 個英文字母、數字或底線。');
  }
  return username;
}

// Supabase Auth password sign-in uses email or phone. A project-scoped internal
// alias lets the product expose an ID/password form without collecting email addresses.
 // Confirm Email must be disabled so no message is sent to this synthetic address.
function usernameToAuthEmail(value: string) {
  return `${normalizeUsername(value)}@${INTERNAL_AUTH_DOMAIN}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (!error) setUser(data.session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function signIn(username: string, password: string) {
    if (!supabase) throw new Error('尚未設定 Supabase 連線資訊。');
    const email = usernameToAuthEmail(username);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async function signUp(username: string, password: string) {
    if (!supabase) throw new Error('尚未設定 Supabase 連線資訊。');
    const normalizedUsername = normalizeUsername(username);
    const email = usernameToAuthEmail(normalizedUsername);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          username: normalizedUsername,
          display_name: normalizedUsername,
        },
      },
    });
    if (error) throw error;

    // The existing signup trigger creates the profile row. With email confirmation
    // disabled, the new session can safely fill in the unique public player ID.
    if (data.session && data.user) {
      const { error: profileError } = await supabase
        .from('profiles')
        .update({
          username: normalizedUsername,
          display_name: normalizedUsername,
        })
        .eq('id', data.user.id);
      if (profileError) {
        throw new Error(`帳號已建立，但選手資料寫入失敗：${profileError.message}`);
      }
    }

    return { confirmationRequired: !data.session };
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必須在 AuthProvider 內使用。');
  return context;
}
