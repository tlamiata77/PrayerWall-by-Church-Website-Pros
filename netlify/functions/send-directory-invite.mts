/**
 * Emails personal directory invites.
 *
 * Called by the app with the signed-in staff member's Supabase token. The invites are read
 * back through Supabase with that token, so Row Level Security only returns invites from the
 * caller's own church; anything else is skipped. Netlify environment variables:
 *   RESEND_API_KEY   Resend API key with sending access (already used for new-church alerts)
 *   EMAIL_FROM       sender address (optional)
 */

const DEFAULT_FROM_ADDRESS = 'team@prayers.churchwebsitepros.com';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://jkkbgazlcjsnzevvkomn.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_DzZa8Bg7DuTraOICuPv3XA_8BFuhU-m';
const MAX_PER_CALL = 100;

interface InviteRow {
  token: string;
  email: string;
  contact_name: string;
  churches: { name: string; slug: string; contact_email: string | null; primary_color: string | null } | null;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: 'Sign in first' }, 401);

  let tokens: string[] = [];
  try {
    const body = await req.json();
    tokens = Array.isArray(body?.tokens) ? body.tokens.filter((t: unknown) => typeof t === 'string' && /^[a-f0-9]{32,64}$/.test(t)) : [];
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  if (tokens.length === 0) return json({ error: 'No invites to send' }, 400);
  if (tokens.length > MAX_PER_CALL) return json({ error: `Send at most ${MAX_PER_CALL} at a time` }, 400);

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return json({ error: 'Email is not set up yet (RESEND_API_KEY is missing in Netlify)' }, 500);

  // Read the invites as the caller: RLS returns only their own church's invites
  const query = new URLSearchParams({
    select: 'token,email,contact_name,churches(name,slug,contact_email,primary_color)',
    token: `in.(${tokens.join(',')})`,
  });
  const r = await fetch(`${SUPABASE_URL}/rest/v1/directory_invites?${query}`, {
    headers: { apikey: SUPABASE_KEY, authorization: auth },
  });
  if (!r.ok) return json({ error: 'Could not read the invites' }, 403);
  const invites = ((await r.json()) as InviteRow[]).filter((i) => i.email && i.churches);
  if (invites.length === 0) return json({ error: 'No invites with an email address were found' }, 404);

  const siteUrl = (process.env.URL || new URL(req.url).origin).replace(/\/$/, '');
  const fromAddress = process.env.EMAIL_FROM || DEFAULT_FROM_ADDRESS;

  const emails = invites.map((i) => {
    const church = i.churches!;
    const link = `${siteUrl}/app?invite=${i.token}`;
    const color = /^#[0-9a-f]{6}$/i.test(church.primary_color || '') ? church.primary_color! : '#1f2937';
    const hello = i.contact_name ? `Hi ${i.contact_name.split(/\s+/)[0]},` : 'Hello,';
    const senderName = church.name.replace(/["<>\r\n]/g, '').slice(0, 60);
    const intro = `${church.name} has a new online church directory and prayer wall, and you're invited to join.`;
    const how = 'Use the button below to create your account. Your username is this email address, and you choose your own password.';
    return {
      from: `${senderName} <${fromAddress.replace(/^.*<|>.*$/g, '')}>`,
      to: [i.email],
      ...(church.contact_email ? { reply_to: church.contact_email } : {}),
      subject: `You're invited to the ${church.name} church directory`,
      text: `${hello}\n\n${intro}\n\n${how.replace('the button below', 'this link')}\n\nCreate your account: ${link}\n\nThis link is just for you, so please don't share it.\n`,
      html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#1f2937;line-height:1.5">
  <p>${escapeHtml(hello)}</p>
  <p>${escapeHtml(intro)}</p>
  <p>${escapeHtml(how)}</p>
  <p style="margin:28px 0"><a href="${escapeHtml(link)}" style="background:${color};color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold;display:inline-block">Create my account</a></p>
  <p style="color:#6b7280;font-size:13px">Or copy this link into your browser:<br>${escapeHtml(link)}</p>
  <p style="color:#6b7280;font-size:13px">This link is just for you, so please don't share it.</p>
</div>`,
    };
  });

  const send = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(emails),
  });
  if (!send.ok) {
    const detail = await send.text();
    console.error('Resend error', send.status, detail);
    return json({ error: 'The email service refused the invites. Please try again later.' }, 502);
  }

  return json({ sent: invites.map((i) => i.token) });
};
