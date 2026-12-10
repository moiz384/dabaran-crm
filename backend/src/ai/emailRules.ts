/**
 * "Analyse email" without AI: rules written for agency client email. Free, private (nothing
 * leaves the server) and the same for everyone. They read:
 *   - client:   earlier conversations people linked from the same email domain (the CRM learns
 *               from linking), or a client name appearing in the email;
 *   - project:  the linked project, a project named in the email, or the domain's history;
 *   - contact:  the sender, plus phone / job title / company from the signature;
 *   - project details: service keywords → department, "$5,000 budget", dates near "by",
 *               "deadline", "start"…;
 *   - requested work: sentences such as "Can you…", "Please…", "We need…".
 * Anything not found is listed in `caveats`, so people know what to check.
 */
import {
  cleanDate,
  emailDomain,
  htmlToText,
  isCompanyEmail,
  normalized,
  type CRMState,
  type Department,
  type EmailAnalysis,
  type EmailKind,
  type EmailMessage,
  type Priority,
  type SuggestedTask,
  type ThreadSummary,
} from '@dabaran/shared';

export const RULES_MODEL = 'rules';

/** Earlier conversations from the same email domain that someone linked. */
export interface DomainHint {
  clientId: string;
  projectId: string | null;
}

/** Personal email providers: their domain says nothing about the client. */
const FREE_MAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'zoho.com',
]);

const CATEGORY_WORDS: [Department, RegExp][] = [
  [
    'PPC',
    /\b(ppc|google ads|adwords|paid search|paid ads|cpc|meta ads|facebook ads|ad campaigns?|ads campaign)\b/gi,
  ],
  [
    'SEO',
    /\b(seo|search engine|rankings?|organic traffic|backlinks?|google business profile|local search)\b/gi,
  ],
  [
    'Email Marketing',
    /\b(newsletters?|email marketing|mailchimp|klaviyo|email campaigns?|drip campaign)\b/gi,
  ],
  ['UI/UX Design', /\b(design|redesign|ui|ux|mock-?ups?|figma|wireframes?|logo|branding)\b/gi],
  [
    'Development',
    /\b(website|web site|wordpress|shopify|web ?app|development|developer|online ordering|e-?commerce|landing pages?|plugin)\b/gi,
  ],
  ['Content', /\b(blog|content|copywriting|copy|articles?)\b/gi],
  ['Video / Motion Design', /\b(video|animation|motion|reels?|youtube)\b/gi],
];

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthIndex = (m: string) => MONTHS.findIndex(x => x.startsWith(m.toLowerCase().slice(0, 3)));

/** Removes quoted earlier emails ("On … wrote:", "> …") and forwarded headers. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*On .+wrote:\s*$/i.test(line) || /^-{2,}\s*(Original|Forwarded) Message/i.test(line)) {
      break;
    }
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').trim();
}

/** Plain text of a message without quoted history. */
const bodyOf = (m: EmailMessage) => stripQuoted(m.text || htmlToText(m.html));

/** Sentences, roughly (keeps "e.g." and "$1.5k" together well enough for this purpose). */
const sentences = (text: string) =>
  text
    .replace(/\n{2,}/g, '\n')
    .split(/(?<=[.!?])\s+|\n/)
    .map(s => s.trim())
    .filter(s => s.length > 3);

/** The next date (on or after `from`) for a day and month without a year. */
function nextDate(day: number, month: number, from: Date, year?: number): string | null {
  const y = year ?? from.getUTCFullYear();
  let d = new Date(Date.UTC(y, month, day));
  if (
    !year &&
    d < new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()))
  ) {
    d = new Date(Date.UTC(y + 1, month, day));
  }
  return cleanDate(iso(d));
}

/** The first date in a piece of text, read relative to when the email was sent. */
export function findDate(text: string, sentAt: Date): string | null {
  const t = text.toLowerCase();
  let m = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) return cleanDate(`${m[1]}-${m[2]}-${m[3]}`);
  m = t.match(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?,?(?:\\s+(20\\d{2}))?\\b`),
  );
  if (m) return nextDate(Number(m[1]), monthIndex(m[2]), sentAt, m[3] ? Number(m[3]) : undefined);
  m = t.match(new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?(?:\\s+(20\\d{2}))?\\b`));
  if (m) return nextDate(Number(m[2]), monthIndex(m[1]), sentAt, m[3] ? Number(m[3]) : undefined);
  m = t.match(new RegExp(`\\bend of (?:the )?(month|${MONTH})\\b`));
  if (m) {
    const month = m[1] === 'month' ? sentAt.getUTCMonth() : monthIndex(m[1]);
    let year = sentAt.getUTCFullYear();
    if (month < sentAt.getUTCMonth()) year++;
    return iso(new Date(Date.UTC(year, month + 1, 0)));
  }
  m = t.match(/\b(next|this)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (m) {
    const target = WEEKDAYS.indexOf(m[2]);
    // "next Monday" = that day in the following week (Mon–Sun); "Friday" = the coming one.
    const days =
      m[1] === 'next'
        ? ((1 - sentAt.getUTCDay() + 7) % 7 || 7) + ((target + 6) % 7)
        : (target - sentAt.getUTCDay() + 7) % 7 || 7;
    return iso(new Date(sentAt.getTime() + days * 864e5));
  }
  if (/\bnext week\b/.test(t)) return iso(new Date(sentAt.getTime() + 7 * 864e5));
  if (/\btomorrow\b/.test(t)) return iso(new Date(sentAt.getTime() + 864e5));
  return null;
}

/** A date mentioned next to one of `keywords` ("by", "deadline"…). */
function dateNear(text: string, keywords: RegExp, sentAt: Date): string | null {
  for (const s of sentences(text)) {
    if (keywords.test(s)) {
      const found = findDate(s.slice(s.search(keywords)), sentAt);
      if (found) return found;
    }
  }
  return null;
}

/** "$5,000", "USD 12k", "5000 dollars" near budget words; other currencies kept as a note. */
export function findBudget(text: string): { usd: number | null; note: string | null } {
  const money =
    /(?:(\$|usd|us\$|£|gbp|€|eur|pkr|rs\.?|aed)\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m)?|(\d[\d,]*(?:\.\d+)?)\s?(k|m)?\s?(usd|dollars|gbp|pounds|eur|euros|pkr|aed))/gi;
  const context =
    /\b(budget|spend|pay|price|pricing|cost|quote|retainer|invest|fee|per month|monthly)\b/i;
  for (const s of sentences(text)) {
    if (!context.test(s)) continue;
    const hit = money.exec(s);
    money.lastIndex = 0;
    if (!hit) continue;
    const symbol = (hit[1] ?? hit[6] ?? '').toLowerCase();
    const amount = Number((hit[2] ?? hit[4]).replace(/,/g, ''));
    const scale = (hit[3] ?? hit[5] ?? '').toLowerCase();
    const value = amount * (scale === 'k' ? 1_000 : scale === 'm' ? 1_000_000 : 1);
    const monthly = /\b(per month|monthly|\/\s?mo(nth)?|a month)\b/i.test(s);
    const isUsd = ['$', 'usd', 'us$', 'dollars'].includes(symbol);
    const written = hit[0].trim() + (monthly ? ' per month' : '');
    if (isUsd && !monthly && Number.isFinite(value)) return { usd: value, note: null };
    return { usd: null, note: written };
  }
  return { usd: null, note: null };
}

/** The department whose keywords appear most. */
export function findCategory(text: string): Department | null {
  let best: Department | null = null;
  let bestCount = 0;
  for (const [category, words] of CATEGORY_WORDS) {
    const count = text.match(words)?.length ?? 0;
    if (count > bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}

const REQUEST =
  /^(?:hi|hello|dear)?[^.?!]*?\b(can you|could you|would you|please|we need|i need|need you to|we'd like|we would like|i'd like|i would like|we want|looking for|kindly)\b/i;
const URGENT = /\b(urgent|asap|as soon as possible|immediately|today|right away)\b/i;

/** "Can you provide a quote for …?" → "Provide a quote for …" */
function taskTitle(sentence: string): string {
  let t = sentence
    .replace(/^(hi|hello|dear)[^,]*,\s*/i, '')
    .replace(
      /^(also,?\s*)?(can you|could you|would you|please|kindly|we need you to|i need you to|need you to|we'd like you to|we would like you to)\s+(please\s+)?/i,
      '',
    )
    .replace(/[?.!]+$/, '')
    .trim();
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t.length > 90 ? `${t.slice(0, 87).trimEnd()}…` : t;
}

/** Requests in the newest client email. */
export function findTasks(text: string, sentAt: Date): SuggestedTask[] {
  const tasks: SuggestedTask[] = [];
  for (const s of sentences(text)) {
    if (!REQUEST.test(s) || s.length < 12) continue;
    const priority: Priority = URGENT.test(s) ? 'urgent' : 'medium';
    tasks.push({ title: taskTitle(s), description: s, dueDate: findDate(s, sentAt), priority });
    if (tasks.length === 5) break;
  }
  return tasks;
}

/** Name, role, phone, company and website from the sender and their signature. */
function contactFrom(m: EmailMessage, internal: (email: string) => boolean) {
  const text = bodyOf(m);
  const lines = text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const tail = lines.slice(-10);
  const phone =
    tail
      .join('\n')
      .match(/(\+?\d[\d\s().-]{7,}\d)/)?.[1]
      ?.trim() ?? null;
  const roleLine = tail.find(l =>
    /\b(manager|director|ceo|cto|cmo|founder|owner|lead|head|coordinator|president|partner|marketing|officer)\b/i.test(
      l,
    ),
  );
  const domain = emailDomain(m.from.email);
  const label = domain.split('.')[0];
  // A signature line that spells the domain ("Fresh Bakes" for freshbakes.com) is the company.
  const company =
    tail.find(
      l => label.length > 2 && l.length <= 60 && normalized(l).replace(/ /g, '') === label,
    ) ??
    tail.find(
      l => /\b(ltd|llc|inc|co\.|company|group|studio|agency|gmbh|pvt)\b/i.test(l) && l.length <= 60,
    ) ??
    null;
  const website =
    text.match(/\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+\.[a-z.]{2,})(?:\/\S*)?/i)?.[0] ??
    (domain && !FREE_MAIL.has(domain) && !internal(m.from.email) ? domain : null);
  return {
    name: m.from.name || null,
    email: m.from.email || null,
    // "Marketing Lead · Paramount Limo" → "Marketing Lead"
    role: roleLine && roleLine.length <= 60 ? roleLine.split(/\s[|·•–—-]\s|,/)[0].trim() : null,
    phone,
    company: company ? company.replace(/[|·•]/g, ' ').trim() : null,
    website,
  };
}

/** The client's email domain in a conversation (null for internal mail or Gmail-style senders). */
export function clientDomain(messages: EmailMessage[], internalDomains: string[]): string | null {
  const outside = [...messages]
    .reverse()
    .find(
      m => !isCompanyEmail(m.from.email) && !internalDomains.includes(emailDomain(m.from.email)),
    );
  const domain = outside ? emailDomain(outside.from.email) : '';
  return domain && !FREE_MAIL.has(domain) ? domain : null;
}

const titleCase = (s: string) => s.replace(/(^|[\s-])\w/g, c => c.toUpperCase());

export function analyseWithRules(input: {
  thread: ThreadSummary;
  messages: EmailMessage[];
  state: CRMState;
  /** Linked conversations from the sender's domain. */
  hints: DomainHint[];
  /** Domains that belong to the company (its own mailboxes), besides the Workspace ones. */
  internalDomains: string[];
}): EmailAnalysis {
  const { thread, messages, state, hints } = input;
  const internal = (email: string) =>
    isCompanyEmail(email) || input.internalDomains.includes(emailDomain(email));
  const fromClient = messages.filter(m => !internal(m.from.email));
  const latest = fromClient[fromClient.length - 1] ?? messages[messages.length - 1];
  const sentAt = new Date(latest?.sentAt ?? Date.now());
  const allText = [thread.subject, ...fromClient.map(bodyOf)].join('\n');
  const latestText = latest ? bodyOf(latest) : '';
  const words = normalized(allText);
  const contact = latest ? contactFrom(latest, internal) : null;

  // Client: the linked one, the sender's domain history, or a client named in the email.
  const domain = latest ? emailDomain(latest.from.email) : '';
  const hintCounts = new Map<string, number>();
  for (const h of hints) hintCounts.set(h.clientId, (hintCounts.get(h.clientId) ?? 0) + 1);
  const fromHistory = [...hintCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const byName = state.clients.find(c =>
    [c.brandName, c.legalName].some(n => {
      const key = normalized(n);
      return (
        key.length > 2 &&
        (words.includes(key) ||
          normalized(domain).replace(/ /g, '').includes(key.replace(/ /g, '')))
      );
    }),
  );
  const clientId = thread.clientId ?? fromHistory ?? byName?.id ?? null;

  // Project: the linked one, one named in the email, or the domain's most common project.
  const clientProjects = state.projects.filter(p => p.clientId === clientId);
  const named = clientProjects.find(p => {
    const key = normalized(p.name);
    return key.length > 2 && words.includes(key);
  });
  const historyProject = hints
    .filter(h => h.clientId === clientId && h.projectId)
    .map(h => h.projectId!)
    .find(id => clientProjects.some(p => p.id === id));
  const projectId =
    thread.projectId ??
    named?.id ??
    historyProject ??
    (clientProjects.length === 1 ? clientProjects[0].id : null);

  const allInternal = fromClient.length === 0;
  const lower = allText.toLowerCase();
  const kind: EmailKind = allInternal
    ? 'not_client_related'
    : /\b(invoice|receipt|payment|paid|billing|overdue)\b/.test(lower)
      ? 'invoice_or_payment'
      : /\b(quote|proposal|estimate|new project|interested in|looking for|get started|pricing)\b/.test(
            lower,
          ) &&
          !thread.projectId &&
          !named
        ? 'new_project_request'
        : projectId
          ? 'existing_project_update'
          : 'question_or_support';

  const budget = findBudget(allText);
  const dueDate = dateNear(
    allText,
    /\b(by|before|deadline|due|launch|go live|ready|until)\b/i,
    sentAt,
  );
  const plannedStart = dateNear(allText, /\b(start|begin|kick ?off|from)\b/i, sentAt);
  const tasks = findTasks(latestText, sentAt);
  const category = findCategory(allText);
  const request = sentences(latestText).find(s => REQUEST.test(s)) ?? sentences(latestText)[0];
  const who = contact?.name ?? contact?.email ?? 'The sender';
  const company =
    contact?.company ??
    (domain && !FREE_MAIL.has(domain) && !internal(latest?.from.email ?? '')
      ? titleCase(domain.split('.')[0])
      : null);

  const caveats = [
    !clientId && !company && 'Client not recognised.',
    kind === 'new_project_request' && budget.usd === null && !budget.note && 'No budget mentioned.',
    kind === 'new_project_request' && !dueDate && 'No deadline mentioned.',
  ].filter(Boolean);

  const matchedEverything = Boolean(clientId && projectId);
  return {
    threadId: thread.id,
    analysedAt: new Date().toISOString(),
    model: RULES_MODEL,
    messageCount: thread.messageCount,
    summary: request
      ? `${who}${company && !clientId ? ` (${company})` : ''}: “${request.length > 200 ? `${request.slice(0, 197)}…` : request}”`
      : `${who} wrote about “${thread.subject}”.`,
    kind,
    confidence: matchedEverything ? 'high' : clientId || tasks.length ? 'medium' : 'low',
    caveats: caveats.join(' ') || null,
    client: {
      matchedClientId: clientId,
      legalName: clientId ? null : company,
      brandName: clientId ? null : company,
      website: contact?.website ?? null,
    },
    contact: {
      name: contact?.name ?? null,
      email: contact?.email ?? null,
      role: contact?.role ?? null,
      phone: contact?.phone ?? null,
    },
    project: {
      matchedProjectId: projectId,
      suggestedName: projectId
        ? null
        : category
          ? `${company ? `${company} ` : ''}${category === 'Development' ? 'Website' : category}`.trim()
          : thread.subject,
      category,
      description: projectId ? null : (request ?? null),
      budgetUsd: budget.usd,
      budgetNote: budget.note,
      plannedStart,
      dueDate,
    },
    tasks,
  };
}
