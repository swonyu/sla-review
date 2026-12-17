export type Outcome = 'on_time' | 'late' | 'cancelled';
export type Decision = 'acknowledged' | 'flagged';

export interface Summary {
  period: string; // YYYY-MM
  total: number;
  onTime: number;
  late: number;
  cancelled: number;
  eligible: number;
  targetPct: number;
  reportedPct: number | null;
  adjustedPct: number | null;
  meetsTarget: boolean | null;
  revision: number;
}

export interface Quarter {
  quarter: string; // YYYY-Qn
  periods: string[]; // Observed months in ascending order
  total: number;
  onTime: number;
  late: number;
  cancelled: number;
  eligible: number;
  adjustedPct: number | null;
  targetPct: number | null;
  meetsTarget: boolean | null;
  recoveredNeeded: number | null;
  additionalNeeded: number | null;
  recoveredPct: number | null;
  additionalPct: number | null;
  oneAddedPct: number | null;
}

export interface Ticket {
  id: string;
  openedAt: string;
  closedAt: string;
  limitMinutes: number;
  elapsedMinutes: number;
  cancelled: boolean;
  outcome: Outcome;
}

export interface FollowUp {
  team: 'reporting' | 'operations' | 'quality';
  task: 'exclusions' | 'deadlines' | 'timestamps';
  dueOn: string; // Calendar day (YYYY-MM-DD)
}

export interface Review {
  revision: number;
  decision: Decision;
  note: string;
  createdAt: string;
  followUp?: FollowUp | null;
}

export interface Report {
  summary: Summary;
  tickets: Ticket[];
  reviews: Review[];
}

export interface Submission {
  period: string;
  expectedRevision: number;
  decision: Decision;
  note: string;
  followUp?: FollowUp | 'complete';
}
