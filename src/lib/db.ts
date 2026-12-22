import { supabase } from './supabase';
import { generateSwissPairings, generateEliminationPairings } from './tournamentEngine';
import rawChampionsCatalog from '../data/champions-md-catalog.json';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type StatPointKey = 'hp'|'atk'|'def'|'spa'|'spd'|'spe';
export type StatPoints = Record<StatPointKey, number>;
export type PokemonSet = {
  species: string;
  form: string;
  nickname: string;
  item: string;
  ability: string;
  nature: string;
  level: 50;
  moves: string[];
  statPoints: StatPoints;
  // Legacy fields remain optional so saved pre-Champions team versions can still be opened.
  teraType?: string;
  evs?: StatPoints;
  ivs?: StatPoints;
};

export type TeamData = { pokemon: PokemonSet[]; notes?: string };
export type TeamRecord = {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  is_public: boolean;
  created_at: string;
  updated_at: string;
};
export type TeamVersion = {
  id: string;
  team_id: string;
  version: number;
  ruleset_id: string | null;
  source: string;
  team_data: TeamData;
  validation_status: string;
  validation_errors: unknown[];
  created_at: string;
};
export type TournamentRecord = {
  id: string;
  organizer_id: string;
  name: string;
  description: string | null;
  ruleset_id: string;
  format: 'single_elimination'|'swiss'|'swiss_then_single_elimination';
  status: string;
  starts_at: string | null;
  registr¶»§q«^