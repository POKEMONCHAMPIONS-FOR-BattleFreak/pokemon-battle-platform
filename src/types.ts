export type TournamentFormat =
  | 'single_elimination'
  | 'swiss'
  | 'swiss_then_single_elimination';

export type TournamentStatus =
  | 'draft'
  | 'registration'
  | 'check_in'
  | 'ongoing'
  | 'completed'
  | 'cancelled'
  | 'archived';
