/**
 * AI analysis of a client email conversation (Claude reads it on request and suggests CRM
 * changes). Suggestions only: nothing is created, linked or assigned until a person clicks.
 */
import type { Department, Priority } from './domain';

export type EmailKind =
  | 'new_project_request'
  | 'existing_project_update'
  | 'question_or_support'
  | 'invoice_or_payment'
  | 'not_client_related';

export const EMAIL_KIND_LABEL: Record<EmailKind, string> = {
  new_project_request: 'New project request',
  existing_project_update: 'Update on an existing project',
  question_or_support: 'Question or support',
  invoice_or_payment: 'Invoice or payment',
  not_client_related: 'Not client-related',
};

export interface SuggestedTask {
  title: string;
  description: string;
  /** YYYY-MM-DD, or null when the email gives no date. */
  dueDate: string | null;
  priority: Priority;
}

export interface EmailAnalysis {
  threadId: string;
  analysedAt: string;
  /** e.g. claude-opus-5-5, or demo-sample in demo mode. */
  model: string;
  /** How many messages the conversation had when analysed (newer mail → analyse again). */
  messageCount: number;
  summary: string;
  kind: EmailKind;
  confidence: 'high' | 'medium' | 'low';
  /** Anything unclear or worth double-checking. */
  caveats: string | null;
  client: {
    /** An existing CRM client this is from/about (checked to exist), else null. */
    matchedClientId: string | null;
    legalName: string | null;
    brandName: string | null;
    website: string | null;
  };
  contact: {
    name: string | null;
    email: string | null;
    role: string | null;
    phone: string | null;
  };
  project: {
    /** An existing CRM project this is about (checked to exist), else null. */
    matchedProjectId: string | null;
    suggestedName: string | null;
    category: Department | null;
    description: string | null;
    budgetUsd: number | null;
    /** Budget as written (currency, monthly…), when it isn't a plain USD amount. */
    budgetNote: string | null;
    plannedStart: string | null;
    dueDate: string | null;
  };
  tasks: SuggestedTask[];
}

export interface AnalysisResponse {
  /** null when the conversation hasn't been analysed yet. */
  analysis: EmailAnalysis | null;
  /** The conversation has new messages since this analysis. */
  outdated: boolean;
}

export interface AnalyseRequest {
  /** Analyse again even if a current analysis exists. */
  refresh?: boolean;
}

/** YYYY-MM-DD that is a real date, else null. */
export const cleanDate = (value: string | null | undefined): string | null => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : value;
};
