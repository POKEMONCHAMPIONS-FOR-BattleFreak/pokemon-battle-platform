import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ClipboardCheck, Flag, Plus, RefreshCw, Swords, Trophy, Users } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { createNextRound, createTournament, explainDbError, getDb, loadRulesets, loadTeams, loadTournamentBundle, loadTournaments, registerForTournament, reportMatchResult, resolveMatchReport, type TeamData, type TournamentRecord } from '../lib/db';

type Detail = Awaited<ReturnType<typeof loadTournamentBundle>>;
type Round = {id:string;round_number:number;status:string;stage_id:string};
type Pairing = {id:string;round_id:string;match_id:string|null;entry_a:string|null;entry_b:string|null;pairing_status:string;pairing_order:number|null};
type Snapshot = {entry_id:string;team_data:TeamData};
type OverrideRow = {entry_a:string|null;entry_b:string|null;pairing_status:'paired'|'bye'};
type Report = {id:string;match_id:string;reported_by:string;reported_winner_entry_id:string|null;reported_score_a:number|null;reported_score_b:number|null;report_note:string|null;status:string};
const formatName:Record<string,string>={single_elimination:'單淘汰',swiss:'瑞士輪',swiss_then_single_elimination:'瑞士輪＋淘汰賽'};
const statusName:Record<string,string>={draft:'草稿',registration:'報名中',check_in:'報到中',ongoing:'進行中',completed:'已結束',cancelled:'已取消',archived:'已封存'};

export function Tournaments() {
  const {user}=us���q�^