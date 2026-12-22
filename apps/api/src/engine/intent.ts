import type { Intent } from '../types.ts';

const TRANSACTIONAL = /\b(buy|order|purchase|price|prices|pricing|cost|costs|cheap|cheapest|affordable|deal|deals|discount|coupon|sale|for sale|hire|quote|quotes|book|booking|appointment|near me|nearby|in my area|open now|same day|24 hour|24\/7|emergency|delivery|rent|rental|install|installation|repair|replacement|service|services|company|companies|contractor|contractors|agency|agencies|consultant|shop|store|supplier|suppliers|wholesale|free trial|demo|download|subscribe|sign up)\b/;
const COMMERCIAL = /\b(best|top|review|reviews|rated|vs|versus|compare|comparison|compared|alternative|alternatives|worth it|pros and cons|cheaper than|better than|recommended|ranking|rankings|brands?)\b/;
const NAVIGATIONAL = /\b(login|log in|sign in|contact|phone number|address|hours|customer service|support number|careers|jobs at)\b/;
const INFORMATIONAL = /^(what|how|why|when|where|who|which|can|does|do|is|are|should|will)\b|\b(guide|tutorial|tips|ideas|examples?|meaning|definition|explained|benefits|types of|causes|symptoms|signs|history|statistics|checklist|template|diy|learn|step by step)\b/;

export function classifyIntent(kw: string): Intent {
  const k = kw.toLowerCase();
  if (INFORMATIONAL.test(k) && !/\b(buy|price|pricing|cost|near me)\b/.test(k)) return 'informational';
  if (COMMERCIAL.test(k)) return 'commercial';
  if (TRANSACTIONAL.test(k)) return 'transactional';
  if (NAVIGATIONAL.test(k)) return 'navigational';
  return 'informational';
}

export function pageTypeFor(kw: string, intent: Intent, isHub: boolean): string {
  const k = kw.toLowerCase();
  if (/\b(vs|versus|compare|comparison|alternative|alternatives)\b/.test(k)) return 'Comparison page';
  if (/\b(best|top|rated|review|reviews)\b/.test(k)) return 'Best-of / review page';
  if (/\b(price|prices|pricing|cost|costs|how much)\b/.test(k)) return 'Pricing / cost guide';
  if (/\bnear me\b|\bin [a-z]+(?: [a-z]+)?$/.test(k) && intent !== 'informational') return 'Location / service-area page';
  if (/^(how to|how do|how can)\b/.test(k)) return 'How-to guide';
  if (/^(what|why|when|where|who|which|can|does|do|is|are|should)\b/.test(k)) return 'Question / explainer article';
  if (isHub) return intent === 'informational' ? 'Pillar guide (hub)' : 'Category / service hub';
  if (intent === 'transactional') return 'Service / product page';
  if (intent === 'commercial') return 'Buying guide';
  if (intent === 'navigational') return 'Utility page';
  return 'Article';
}

/** Commercial value of an intent for prioritising, 0..1. */
export function intentValue(intent: Intent): number {
  return intent === 'transactional' ? 1 : intent === 'commercial' ? 0.8 : intent === 'informational' ? 0.45 : 0.2;
}
