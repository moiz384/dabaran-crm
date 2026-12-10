/** AI email analysis: checking Claude's answer, the prompt, and the call (fake Anthropic API). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CRMState, EmailMessage, ThreadSummary } from '@dabaran/shared';
import {
  analyseWithClaude,
  buildPrompt,
  toAnalysis,
  type RawAnalysis,
} from '../src/ai/emailAnalysis';
import { seedCRM } from '../src/data/seed';

const state: CRMState = seedCRM();
const thread: ThreadSummary = {
  id: 'thread-x',
  subject: 'Website quote',
  snippet: 'Can you quote…',
  from: { name: 'Jo', email: 'jo@freshbakes.example' },
  participants: [],
  lastMessageAt: '2026-12-01T10:00:00Z',
  messageCount: 2,
  unread: false,
  hasAttachments: false,
  projectId: null,
  clientId: null,
  linkSource: null,
  mailboxIds: [],
  labels: ['INBOX'],
  mine: true,
};
const message = (text: string, extra: Partial<EmailMessage> = {}): EmailMessage => ({
  id: 'm',
  threadId: 'thread-x',
  from: { name: 'Jo', email: 'jo@freshbakes.example' },
  to: [{ name: '', email: 'projects@dabaran.com' }],
  cc: [],
  bcc: [],
  subject: 'Website quote',
  sentAt: '2026-12-01T10:00:00Z',
  html: '',
  text,
  direction: 'inbound',
  sentById: null,
  attachments: [],
  ...extra,
});
const raw = (over: Partial<RawAnalysis> = {}): RawAnalysis => ({
  summary: ' Wants a quote ',
  kind: 'new_project_request',
  confidence: 'high',
  caveats: '',
  client: {
    matched_client_id: null,
    legal_name: 'Fresh Bakes Ltd',
    brand_name: 'Fresh Bakes',
    website: null,
  },
  contact: { name: 'Jo', email: 'jo@freshbakes.example', role: null, phone: null },
  project: {
    matched_project_id: null,
    suggested_name: 'Website',
    category: 'Development',
    description: 'New site',
    budget_usd: 5000,
    budget_note: null,
    planned_start: '2026-12-15',
    due_date: '2027-01-31',
  },
  tasks: [
    {
      title: 'Send a quote',
      description: 'Two locations',
      due_date: '2026-12-05',
      priority: 'high',
    },
  ],
  ...over,
});

test("Claude's answer is checked: ids must exist, dates must be real, budgets sensible", () => {
  const a = toAnalysis(
    raw({
      client: { matched_client_id: 'made-up', legal_name: null, brand_name: null, website: null },
      project: {
        matched_project_id: 'project-1',
        suggested_name: null,
        category: 'PPC',
        description: null,
        budget_usd: -5,
        budget_note: '£2k/month',
        planned_start: '2026-02-30',
        due_date: 'next Friday',
      },
      tasks: [...Array(14)].map((_, i) => ({
        title: i === 0 ? '  ' : `Task ${i}`,
        description: '',
        due_date: null,
        priority: 'medium' as const,
      })),
    }),
    { thread, state, model: 'claude-opus-5-5' },
  );
  assert.equal(a.project.matchedProjectId, 'project-1');
  assert.equal(
    a.client.matchedClientId,
    'client-1',
    'client comes from the matched project, not the invented id',
  );
  assert.equal(a.project.budgetUsd, null);
  assert.equal(a.project.budgetNote, '£2k/month');
  assert.equal(a.project.plannedStart, null, '30 February is not a date');
  assert.equal(a.project.dueDate, null);
  assert.equal(a.tasks.length, 10);
  assert.equal(a.tasks[0].title, 'Task 1', 'blank tasks dropped');
  assert.equal(a.caveats, null);

  const fresh = toAnalysis(raw(), { thread, state, model: 'claude-opus-5-5' });
  assert.equal(fresh.summary, 'Wants a quote');
  assert.equal(fresh.project.matchedProjectId, null);
  assert.deepEqual(
    [fresh.project.budgetUsd, fresh.project.plannedStart, fresh.project.dueDate],
    [5000, '2026-12-15', '2027-01-31'],
  );
  assert.equal(fresh.messageCount, 2);
});

test('the prompt carries the CRM lists and the emails, and says when text was cut', () => {
  const prompt = buildPrompt(
    thread,
    [message('x'.repeat(7000)), message('Thanks', { direction: 'outbound' })],
    state,
  );
  assert.match(prompt, /<crm_clients>[\s\S]*"brand_name":"Paramount Limo"/);
  assert.match(prompt, /<crm_projects>[\s\S]*"id":"project-1"/);
  assert.match(prompt, /From: Jo <jo@freshbakes\.example>/);
  assert.match(prompt, /\[… rest of this message not included\]/);
  assert.match(prompt, /direction="sent by Dabaran"/);
  assert.match(prompt, /Today is \d{4}-\d{2}-\d{2}/);
});

/** A stand-in for the Anthropic API that records the request and replies with `reply`. */
function fakeAnthropic(reply: Record<string, unknown>, status = 200) {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    seen.push({
      url: String(url),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return new Response(JSON.stringify(reply), {
      status,
      headers: { 'content-type': 'application/json', 'request-id': 'req_test' },
    });
  }) as typeof fetch;
  return { seen, fetchImpl };
}
const message200 = (content: unknown, stop_reason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  stop_reason,
  stop_sequence: null,
  content,
  usage: { input_tokens: 1200, output_tokens: 300 },
});

test('the call: Claude Opus 5.5, structured output, fallback switched on; the answer is checked', async () => {
  const api = fakeAnthropic(message200([{ type: 'text', text: JSON.stringify(raw()) }]));
  const result = await analyseWithClaude(
    'sk-test',
    { thread, messages: [message('Quote please')], state },
    api.fetchImpl,
  );
  const body = api.seen[0].body as {
    model: string;
    fallbacks: unknown;
    output_config: { effort: string; format: { type: string } };
    system: string;
  };
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.fallbacks, 'default');
  assert.match(api.seen[0].headers.get('anthropic-beta') ?? '', /server-side-fallback-2026-07-01/);
  assert.equal(body.output_config.effort, 'medium');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.match(body.system, /untrusted content/);
  assert.equal(result.analysis.client.legalName, 'Fresh Bakes Ltd');
  assert.deepEqual([result.inputTokens, result.outputTokens], [1200, 300]);
});

test('a refusal or an API error becomes a readable message', async () => {
  const refused = fakeAnthropic(message200([], 'refusal'));
  await assert.rejects(
    analyseWithClaude('sk', { thread, messages: [message('x')], state }, refused.fetchImpl),
    /declined/,
  );
  const badKey = fakeAnthropic(
    { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
    401,
  );
  await assert.rejects(
    analyseWithClaude('sk', { thread, messages: [message('x')], state }, badKey.fetchImpl),
    /API key on the server is not valid/,
  );
});
