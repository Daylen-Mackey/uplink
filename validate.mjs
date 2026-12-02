// Usage: node validate.mjs feed/latest.json
// Rejects a feed the app should not show. No dependencies.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const TOPICS = ['ai', 'cs', 'science', 'politics', 'economics', 'cyber', 'tech'];
const MAX_BYTES = 100_000;
const file = process.argv[2];
const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); return ok; };
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const date = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const https = (v) => { try { return new URL(v).protocol === 'https:'; } catch { return false; } };

function fail() {
  console.error(errors.map((e) => `- ${e}`).join('\n'));
  process.exit(1);
}

if (!check(file && existsSync(file), 'feed file not found')) fail();
check(statSync(file).size <= MAX_BYTES, `file is over ${MAX_BYTES} bytes`);
let feed;
try { feed = JSON.parse(readFileSync(file, 'utf8')); } catch { check(false, 'not valid JSON'); fail(); }

check(feed?.version === 1, 'version must be 1');
check(date(feed?.date), 'date must be yyyy-mm-dd');
const articles = Array.isArray(feed?.articles) ? feed.articles : [];
const quiz = Array.isArray(feed?.quiz) ? feed.quiz : [];
check(articles.length >= 4 && articles.length <= 8, 'need 4 to 8 articles');
check(quiz.length === 5, 'need 5 quiz questions');
for (const a of articles) check(TOPICS.includes(a?.topic), `article ${a?.id}: unknown topic`);
for (const t of TOPICS) check(articles.filter((a) => a?.topic === t).length <= 3, `more than 3 "${t}" articles`);

const unique = (list, label) => check(new Set(list).size === list.length, `duplicate ${label}`);
unique(articles.map((a) => a?.id), 'article ids');
unique(articles.map((a) => a?.url), 'article urls');
unique(quiz.map((q) => q?.id), 'question ids');
const used = quiz.map((q) => q?.articleId);
check(new Set(used).size >= 3, 'quiz must draw on at least 3 articles');
check(used.every((id) => used.filter((x) => x === id).length <= 2), 'at most 2 questions per article');
check(new Set(quiz.map((q) => q?.answer)).size >= 3, 'correct choice must use at least 3 positions');

for (const a of articles) {
  const at = `article ${a?.id}`;
  check(text(a?.id, 20) && text(a?.title, 200) && text(a?.source, 100), `${at}: id, title or source missing or too long`);
  check(https(a?.url), `${at}: url must be https`);
  check(date(a?.publishedOn), `${at}: publishedOn must be yyyy-mm-dd`);
  const words = typeof a?.summary === 'string' ? a.summary.trim().split(/\s+/).length : 0;
  check(words >= 80 && words <= 150, `${at}: summary is ${words} words, need 80 to 150`);
  check(text(a?.whyItMatters, 400), `${at}: whyItMatters missing or too long`);
}

for (const q of quiz) {
  const at = `question ${q?.id}`;
  check(text(q?.id, 20) && text(q?.question, 300) && text(q?.explanation, 600), `${at}: id, question or explanation missing or too long`);
  check(articles.some((a) => a?.id === q?.articleId), `${at}: unknown articleId`);
  check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(q?.conceptId ?? ''), `${at}: bad conceptId`);
  const c = Array.isArray(q?.choices) ? q.choices : [];
  check(c.length === 4 && c.every((x) => text(x, 200)) && new Set(c.map((x) => String(x).trim().toLowerCase())).size === 4, `${at}: need 4 distinct choices`);
  check(Number.isInteger(q?.answer) && q.answer >= 0 && q.answer <= 3, `${at}: answer must be 0 to 3`);
}

// Length must not give the answer away.
const lengths = quiz.map((q) => {
  const c = Array.isArray(q?.choices) ? q.choices.map((x) => String(x).length) : [];
  return { id: q?.id, right: c[q?.answer], wrong: c.filter((_, i) => i !== q?.answer) };
});
for (const { id, right, wrong } of lengths) check(!(right > 1.2 * Math.max(...wrong)), `question ${id}: correct choice is over 20% longer than every wrong one`);
check(lengths.filter((l) => l.right > Math.max(...l.wrong)).length <= 2, 'correct choice is the longest in more than 2 questions');
check(lengths.filter((l) => l.right < Math.min(...l.wrong)).length <= 2, 'correct choice is the shortest in more than 2 questions');

// No story repeated from the previous 14 dated feeds.
const dir = dirname(file);
const earlier = readdirSync(dir)
  .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f < `${feed?.date}.json`)
  .sort()
  .slice(-14);
for (const f of earlier) {
  let old;
  try { old = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { continue; }
  for (const a of articles) check(!old.articles?.some((o) => o.url === a?.url), `article ${a?.id}: url already published in ${f}`);
}

if (errors.length) fail();
console.log('feed ok');
