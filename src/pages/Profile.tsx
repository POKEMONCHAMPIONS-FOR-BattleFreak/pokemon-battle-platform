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
      finally���q�^