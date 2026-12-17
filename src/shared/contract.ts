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

export interface Ticket {
  id: string;
  openedAt: string;
  closedAt: string;
  limitMinutes: number;
  elapsedMinutes: number;
  cancelled: boolean;
  outcome: Outcome;
}

export interface Review {
  revision: number;
  decision: Decision;
  note: string;
  createdAt: string;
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
}
