import { isStaff, requireAdmin, requireSpace, requireStaff, User } from './access';
import { composeTitle, loadFields, notify } from './api';
import { entryStage, onSubmitted } from './pipeline';
import { cleanData, coerce } from './fields';
import { on, parse, str } from './router';
import { audit, body, EMAIL_RE, Env, HttpError, json, now, uid } from './util';

export const FORM_TYPES = ['application', 'evaluation', 'survey', 'registration', 'feedback', 'general'] as const;
export const QUESTION_TYPES = ['section', 'short', 'long', 'number', 'email', 'phone', 'url', 'date', 'single', 'multi', 'dropdown', 'yesno', 'rating', 'score'] as const;
type Q = { id: string; type: typeof QUESTION_TYPES[number]; label: string; help?: string; required?: boolean; options?: string[]; max?: number; map?: string };

/** Cleans a question list sent by the builder. */
function cleanQuestions(list: unknown): Q[] {
  if (!Array.isArray(list) || list.length > 150) throw new HttpError(400, 'A form can have up to 150 questions');
  const seen = new Set<string>();
  return list.map((x: any, i) => {
    let id = str(x.id, 40).replace(/[^a-z0-9_]/gi, '') || `q${i + 1}`;
    while (seen.has(id)) id += '_';
    seen.add(id);
    const type = (QUESTION_TYPES as readonly string[]).includes(x.type) ? x.type : 'short';
    return {
      id, type, label: str(x.label, 300) || 'Untitled question', help: str(x.help, 600) || undefined, required: type !== 'section' && !!x.required,
      options: ['single', 'multi', 'dropdown'].includes(type) ? [...new Set((Array.isArray(x.options) ? x.options : []).map((o: unknown) => str(o, 150)).filter(Boolean))].slice(0, 100) as string[] : undefined,
      max: type === 'score' ? Math.max(1, Math.min(100, Number(x.max) || 10)) : undefined,
      map: str(x.map, 40) || undefined,
    };
  });
}

/** Validates answers against the questions; returns the stored form. */
export function cleanAnswers(qs: Q[], input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const q of qs) {
    if (q.type === 'section') continue;
    let v = input?.[q.id];
    const empty = v == null || v === '' || (Array.isArray(v) && !v.length);
    if (empty) { if (q.required) throw new HttpError(400, `${q.label}: this question is required`); continue; }
    const s = String(v).trim().slice(0, q.type === 'long' ? 10_000 : 1000);
    switch (q.type) {
      case 'number': case 'rating': case 'score': {
        const n = Number(s);
        if (!Number.isFinite(n)) throw new HttpError(400, `${q.label}: enter a number`);
        if (q.type === 'rating' && (n < 1 || n > 5)) throw new HttpError(400, `${q.label}: choose 1 to 5`);
        if (q.type === 'score' && (n < 0 || n > (q.max || 10))) throw new HttpError(400, `${q.label}: score between 0 and ${q.max}`);
        v = n; break;
      }
      case 'email': if (!EMAIL_RE.test(s)) throw new HttpError(400, `${q.label}: enter a valid email address`); v = s.toLowerCase(); break;
      case 'url': v = coerce({ type: 'url', label: q.label } as any, s); break;
      case 'date': v = coerce({ type: 'date', label: q.label } as any, s); break;
      case 'yesno': v = v === true || /^(yes|true)$/i.test(s); break;
      case 'single': case 'dropdown': if (!q.options?.includes(s)) throw new HttpError(400, `${q.label}: choose one of the options`); v = s; break;
      case 'multi': {
        const arr = (Array.isArray(v) ? v : [v]).map(x => String(x));
        if (arr.some(x => !q.options?.includes(x))) throw new HttpError(400, `${q.label}: choose from the options`);
        v = [...new Set(arr)]; break;
      }
      default: v = s;
    }
    out[q.id] = v;
  }
  if (JSON.stringify(out).length > 64_000) throw new HttpError(413, 'This response is too large');
  return out;
}

const outForm = (f: any) => ({ ...f, questions: parse(f.questions), settings: parse(f.settings) });
const loadForm = async (env: Env, id: string) => {
  const f = await env.DB.prepare('SELECT * FROM forms WHERE id = ?').bind(id).first<any>();
  if (!f) throw new HttpError(404, 'Form not found');
  return outForm(f);
};

/** Evaluation forms attached to a campaign define its scoring criteria (score questions). */
async function syncCriteria(env: Env, form: any) {
  if (form.type !== 'evaluation' || !form.space_id) return;
  const criteria = (form.questions as Q[]).filter(q => q.type === 'score').map(q => ({ key: q.id, label: q.label, max: q.max || 10 }));
  await env.DB.prepare("UPDATE spaces SET settings = json_set(settings, '$.criteria', json(?), '$.evalForm', ?) WHERE id = ?").bind(JSON.stringify(criteria), form.id, form.space_id).run();
}

// ---------------------------------------------------------------------------------------------- team

on('GET', '/api/forms', async ({ env, user }) => {
  requireStaff(user);
  const { results } = await env.DB.prepare(`SELECT f.id, f.title, f.type, f.status, f.program_id, f.space_id, f.updated_at, f.created_at,
    (SELECT COUNT(*) FROM form_responses r WHERE r.form_id = f.id) AS responses FROM forms f ORDER BY f.updated_at DESC`).all();
  return json({ forms: results });
});

on('POST', '/api/forms', async ({ env, req, user }) => {
  requireAdmin(user);
  const b = await body(req);
  const id = uid(), t = now(), type = (FORM_TYPES as readonly string[]).includes(b.type) ? b.type : 'general';
  const questions = b.questions ? cleanQuestions(b.questions) : [{ id: 'q1', type: 'short', label: 'Your name', required: true }, { id: 'q2', type: 'email', label: 'Email', required: true }];
  const settings = { login_required: type === 'application' || type === 'evaluation', one_response: type !== 'general', confirmation: 'Thank you. Your response has been recorded.', ...(b.settings || {}) };
  if (b.space_id) await requireSpace(env, user, str(b.space_id, 40), 'manage');
  await env.DB.prepare('INSERT INTO forms (id,title,type,program_id,space_id,description,questions,settings,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, str(b.title, 200) || 'Untitled form', type, str(b.program_id, 40) || null, str(b.space_id, 40) || null, str(b.description, 4000), JSON.stringify(questions), JSON.stringify(settings), 'draft', user.id, t, t).run();
  await syncCriteria(env, { id, type, space_id: b.space_id, questions });
  await audit(env, req, user.id, 'form.create', str(b.title, 200));
  return json({ id });
});

on('GET', '/api/forms/:id', async ({ env, user, params: [id] }) => {
  requireStaff(user);
  const [form, n] = await Promise.all([loadForm(env, id), env.DB.prepare('SELECT COUNT(*) AS n FROM form_responses WHERE form_id = ?').bind(id).first<{ n: number }>()]);
  return json({ form: { ...form, responses: n?.n ?? 0 } });
});

on('PATCH', '/api/forms/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const f = await loadForm(env, id);
  const b = await body(req);
  const next = {
    title: 'title' in b ? str(b.title, 200) || f.title : f.title,
    type: (FORM_TYPES as readonly string[]).includes(b.type) ? b.type : f.type,
    program_id: 'program_id' in b ? str(b.program_id, 40) || null : f.program_id,
    space_id: 'space_id' in b ? str(b.space_id, 40) || null : f.space_id,
    description: 'description' in b ? str(b.description, 4000) : f.description,
    questions: 'questions' in b ? cleanQuestions(b.questions) : f.questions,
    settings: 'settings' in b && b.settings && typeof b.settings === 'object' ? {
      login_required: !!b.settings.login_required, one_response: !!b.settings.one_response, confirmation: str(b.settings.confirmation, 1000),
      opens_at: str(b.settings.opens_at, 20) || null, closes_at: str(b.settings.closes_at, 20) || null, limit: Number(b.settings.limit) > 0 ? Math.floor(Number(b.settings.limit)) : null,
    } : f.settings,
    status: ['draft', 'open', 'closed'].includes(b.status) ? b.status : f.status,
  };
  if (next.type === 'application' || next.type === 'evaluation') next.settings.login_required = true;   // applicants must be known people
  if (next.space_id && next.space_id !== f.space_id) await requireSpace(env, user, next.space_id, 'manage');
  await env.DB.prepare('UPDATE forms SET title=?, type=?, program_id=?, space_id=?, description=?, questions=?, settings=?, status=?, updated_at=? WHERE id=?')
    .bind(next.title, next.type, next.program_id, next.space_id, next.description, JSON.stringify(next.questions), JSON.stringify(next.settings), next.status, now(), id).run();
  await syncCriteria(env, { ...next, id });
  if (next.status !== f.status) await audit(env, req, user.id, `form.${next.status}`, next.title);
  return json({ ok: true });
});

on('POST', '/api/forms/:id/duplicate', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const f = await loadForm(env, id), nid = uid(), t = now();
  await env.DB.prepare('INSERT INTO forms (id,title,type,program_id,space_id,description,questions,settings,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(nid, `${f.title} (copy)`, f.type, f.program_id, null, f.description, JSON.stringify(f.questions), JSON.stringify(f.settings), 'draft', user.id, t, t).run();
  await audit(env, req, user.id, 'form.duplicate', f.title);
  return json({ id: nid });
});

on('DELETE', '/api/forms/:id', async ({ env, req, user, params: [id] }) => {
  requireAdmin(user);
  const f = await loadForm(env, id);
  await env.DB.prepare('DELETE FROM forms WHERE id = ?').bind(id).run();
  if (f.type === 'evaluation' && f.space_id) await env.DB.prepare("UPDATE spaces SET settings = json_remove(settings, '$.evalForm') WHERE id = ?").bind(f.space_id).run();
  await audit(env, req, user.id, 'form.delete', f.title);
  return json({ ok: true });
});

// Keyset page, newest first (docs/ENGINEERING.md A5): `after` is the last row's [created_at, id].
on('GET', '/api/forms/:id/responses', async ({ env, req, user, params: [id] }) => {
  requireStaff(user);
  const q = new URL(req.url).searchParams, limit = Math.max(1, Math.min(200, Number(q.get('limit')) || 100));
  let after: unknown[] | null = null;
  try { const a = q.get('after'); after = a ? JSON.parse(decodeURIComponent(escape(atob(a)))) : null; } catch { after = null; }
  const keyset = Array.isArray(after) && after.length === 2 ? 'AND (r.created_at < ? OR (r.created_at = ? AND r.id < ?))' : '';
  const binds = keyset ? [id, after![0], after![0], after![1]] : [id];
  const [{ results }, total] = await Promise.all([
    env.DB.prepare(`SELECT r.*, u.name AS user_name FROM form_responses r LEFT JOIN users u ON u.id = r.user_id WHERE r.form_id = ? ${keyset} ORDER BY r.created_at DESC, r.id DESC LIMIT ?`).bind(...binds, limit + 1).all<any>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM form_responses WHERE form_id = ?').bind(id).first<{ n: number }>(),
  ]);
  const more = results.length > limit, rows = results.slice(0, limit).map(r => ({ ...r, data: parse(r.data) })), last = rows[rows.length - 1];
  return json({ rows, total: total?.n ?? 0, next: more && last ? btoa(unescape(encodeURIComponent(JSON.stringify([last.created_at, last.id])))) : null });
});

// ---------------------------------------------------------------------------------------------- public

function openState(f: any) {
  const today = new Date().toISOString().slice(0, 10);
  if (f.status !== 'open') return 'This form is not accepting responses.';
  if (f.settings.opens_at && today < f.settings.opens_at) return `This form opens on ${f.settings.opens_at}.`;
  if (f.settings.closes_at && today > f.settings.closes_at) return 'This form has closed.';
  return '';
}

export async function publicForm(env: Env, id: string, user: User | null) {
  const f = await loadForm(env, id);
  if (f.status === 'draft' && !(user && isStaff(user))) throw new HttpError(404, 'Form not found');
  const mine = user ? await env.DB.prepare('SELECT created_at FROM form_responses WHERE form_id = ? AND user_id = ? LIMIT 1').bind(id, user.id).first<any>() : null;
  return json({
    id: f.id, title: f.title, type: f.type, description: f.description, questions: f.questions,
    settings: { login_required: !!f.settings.login_required, one_response: !!f.settings.one_response, closes_at: f.settings.closes_at || null },
    closed: openState(f), preview: f.status === 'draft', submitted: mine?.created_at ?? null,
  });
}

export async function submitForm(env: Env, req: Request, id: string, user: User | null) {
  const f = await loadForm(env, id);
  const closed = openState(f);
  if (closed) throw new HttpError(403, closed);
  if (f.settings.login_required && !user) throw new HttpError(401, 'Please sign in to fill in this form');
  if (f.type === 'evaluation' && !(user && isStaff(user))) throw new HttpError(403, 'Evaluation forms are for the Nasscom team');
  if (f.settings.one_response && user && await env.DB.prepare('SELECT 1 FROM form_responses WHERE form_id = ? AND user_id = ?').bind(id, user.id).first())
    throw new HttpError(409, 'You have already responded to this form');
  if (f.settings.limit && (await env.DB.prepare('SELECT COUNT(*) AS n FROM form_responses WHERE form_id = ?').bind(id).first<any>())!.n >= f.settings.limit)
    throw new HttpError(403, 'This form has reached its response limit');
  const answers = cleanAnswers(f.questions, (await body(req)).answers || {});
  const email = (f.questions as Q[]).filter(q => q.type === 'email').map(q => answers[q.id]).find(Boolean) as string | undefined;
  const rid = uid(), t = now();
  let itemId: string | null = null;

  // Application forms feed the campaign pipeline: mapped answers become the application record.
  if (f.type === 'application' && f.space_id && user) {
    const space = await env.DB.prepare('SELECT * FROM spaces WHERE id = ? AND archived = 0').bind(f.space_id).first<any>();
    if (!space) throw new HttpError(404, 'This campaign is no longer running');
    if (await env.DB.prepare('SELECT 1 FROM items WHERE space_id = ? AND applicant_id = ?').bind(space.id, user.id).first()) throw new HttpError(409, 'You have already applied');
    const fields = await loadFields(env, space.id);
    const mapped: Record<string, unknown> = {};
    for (const q of f.questions as Q[]) if (q.map && answers[q.id] != null) mapped[q.map] = answers[q.id];
    const data = cleanData(fields.filter(x => x.type !== 'link' && x.type !== 'user'), mapped);
    const stage = await entryStage(env, space.id);
    const title = (composeTitle(space, fields, data, {}) || user.name || user.email).slice(0, 300);
    const seq = (await env.DB.prepare('UPDATE spaces SET seq = seq + 1 WHERE id = ? RETURNING seq').bind(space.id).first<any>())!.seq;
    itemId = uid();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO items (id,space_id,seq,title,stage_id,data,position,applicant_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(itemId, space.id, seq, title, stage?.id ?? null, JSON.stringify(data), t, user.id, user.id, t, t),
      env.DB.prepare('INSERT INTO history (item_id,user_id,at,field,before,after) VALUES (?,?,?,?,?,?)').bind(itemId, user.id, t, 'applied', null, JSON.stringify(title)),
    ]);
    await onSubmitted(env, user, space.id, itemId, stage?.id ?? null);
    await notify(env, space.id, { t: 'item', id: itemId });
  }
  await env.DB.prepare('INSERT INTO form_responses (id,form_id,user_id,email,item_id,data,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(rid, id, user?.id ?? null, email ?? user?.email ?? null, itemId, JSON.stringify(answers), t).run();
  await audit(env, req, user?.id ?? null, 'form.submit', f.title);
  return json({ ok: true, confirmation: f.settings.confirmation || 'Thank you. Your response has been recorded.' });
}
