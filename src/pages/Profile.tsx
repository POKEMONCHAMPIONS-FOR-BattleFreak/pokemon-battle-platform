import { useEffect, useState } from 'react';
import { LockKeyhole, Save, UserRound } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { explainDbError, getDb } from '../lib/db';
import { supabase } from '../lib/supabase';

export function Profile() {
  const {user}=useAuth();
  const [username,setUsername]=useState('');
  const [displayName,setDisplayName]=useState('');
  const [bio,setBio]=useState('');
  const [avatarUrl,setAvatarUrl]=useState('');
  const [isPublic,setIsPublic]=useState(true);
  const [password,setPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    if(!user)return;
    let active=true;
    (async()=>{
      try{
        const {data,error}=await getDb().from('profiles').select('username,display_name,bio,avatar_url,is_public').eq('id',user.id).single();
        if(error)throw new Error(explainDbError(error));
        if(!active)return;
        setUsername(String(data.username||user.user_metadata?.username||''));
        setDisplayName(String(data.display_name||''));
        setBio(String(data.bio||''));
        setAvatarUrl(String(data.avatar_url||''));
        setIsPublic(Boolean(data.is_public));
      }catch(e){if(active)setError(e instanceof Error?e.message:'無法載入個人資料。');}
      finally{if(active)setLoading(false);}
    })();
    return ()=>{active=false;};
  },[user?.id]);

  async function saveProfile(){
    if(!user)return;
    if(!displayName.trim()){setError('顯示名稱不能為空。');return;}
    setSaving(true);setError('');setNotice('');
    try{
      const {error}=await getDb().from('profiles').update({
        display_name:displayName.trim(),
        bio:bio.trim()||null,
        avatar_url:avatarUrl.trim()||null,
        is_public:isPublic,
        updated_at:new Date().toISOString(),
      }).eq('id',user.id);
      if(error)throw new Error(explainDbError(error));
      setNotice('個人資料已儲存。');
    }catch(e){setError(e instanceof Error?e.message:'儲存失敗。');}
    finally{setSaving(false);}
  }

  async function changePassword(){
    if(!supabase){setError('Supabase 尚未設定。');return;}
    if(password.length<8){setError('新密碼至少需要 8 個字元。');return;}
    if(password!==confirmPassword){setError('兩次輸入的新密碼不一致。');return;}
    setSaving(true);setError('');setNotice('');
    try{
      const {error}=await supabase.auth.updateUser({password});
      if(error)throw error;
      setPassword('');setConfirmPassword('');
      setNotice('密碼已更新。請使用新密碼登入其他裝置。');
    }catch(e){setError(e instanceof Error?e.message:'密碼更新失敗。');}
    finally{setSaving(false);}
  }

  if(!user)return <section className="rounded-2xl border border-white/10 bg-slate-900 p-8"><h1 className="text-3xl font-black">帳號設定</h1><p className="mt-3 text-slate-400">請先登入。</p></section>;

  return <div className="mx-auto max-w-3xl space-y-6">
    <div><p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">PLAYER ACCOUNT</p><h1 className="mt-2 text-3xl font-black">個人中心</h1><p className="mt-2 text-sm text-slate-400">管理帳戶暱稱、公開資料及登入密碼。</p></div>
    {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}
    <section className="rounded-2xl border border-white/10 bg-slate-900 p-5">
      <div className="flex items-center gap-2"><UserRound size={19} className="text-cyan-300"/><h2 className="font-bold">個人資料</h2></div>
      {loading?<p className="mt-4 text-sm text-slate-500">載入中…</p>:<div className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-400">選手 ID<input value={username} readOnly className="mt-1.5 w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2.5 text-slate-500"/></label>
          <label className="text-sm text-slate-400">帳戶暱稱<input value={displayName} onChange={e=>setDisplayName(e.target.value)} maxLength={40} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
        </div>
        <label className="block text-sm text-slate-400">頭像網址（選填）<input value={avatarUrl} onChange={e=>setAvatarUrl(e.target.value)} placeholder="https://..." className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
        <label className="block text-sm text-slate-400">個人簡介<textarea rows={3} value={bio} onChange={e=>setBio(e.target.value)} maxLength={300} placeholder="介紹你的對戰風格或常用隊伍…" className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
        <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={isPublic} onChange={e=>setIsPublic(e.target.checked)}/> 公開個人資料</label>
        <div className="flex justify-end"><button onClick={saveProfile} disabled={saving||loading} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50"><Save size={16}/> 儲存資料</button></div>
      </div>}
    </section>
    <section className="rounded-2xl border border-white/10 bg-slate-900 p-5">
      <div className="flex items-center gap-2"><LockKeyhole size={19} className="text-cyan-300"/><h2 className="font-bold">變更密碼</h2></div>
      <p className="mt-2 text-sm leading-6 text-slate-400">至少 8 個字元。此平台不綁定電子郵件或手機，忘記密碼時無法自行重設，請妥善保存。</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-400">新密碼<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} autoComplete="new-password" className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
        <label className="text-sm text-slate-400">再次輸入新密碼<input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} minLength={8} autoComplete="new-password" className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
      </div>
      <div className="mt-4 flex justify-end"><button onClick={changePassword} disabled={saving||!password||!confirmPassword} className="rounded-lg border border-cyan-300/30 px-4 py-2.5 text-sm font-semibold text-cyan-200 disabled:opacity-40">更新密碼</button></div>
    </section>
  </div>;
}
