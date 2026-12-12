import { supabase } from './supabase';

/** A personal invite to join the church's directory (staff only) */
export interface DirectoryInvite {
  token: string;
  memberId: string;
  contactName: string;
  email: string;
  phone: string;
  sentVia: 'email' | 'text' | 'link';
  createdAt: string;
  acceptedAt?: string;
}

/** What the sign-up form shows for an invite link */
export interface InviteInfo {
  churchId: string;
  churchSlug: string;
  churchName: string;
  listingName: string;
  name: string;
  email: string;
  accepted: boolean;
}

/** Where the invite link is kept between opening it and signing in */
export const PENDING_INVITE_KEY = 'prayerkeeper.pendingInvite';

export const inviteLink = (token: string) => `${window.location.origin}/app?invite=${token}`;

/** The text message, ready to send from the staff member's own phone */
export const inviteTextMessage = (churchName: string, contactName: string, token: string) =>
  `Hi${contactName ? ` ${contactName.split(/\s+/)[0]}` : ''}! ${churchName} has a new online church directory and prayer wall. ` +
  `Create your account here (you'll use your email address and choose a password): ${inviteLink(token)}`;

/** Opens the Messages app with the number and message filled in (works on iPhone, Android and Mac) */
export const smsHref = (phone: string, body: string) => {
  const digits = phone.replace(/[^\d+]/g, '');
  return `sms:${digits}?&body=${encodeURIComponent(body)}`;
};

const fromRow = (r: Record<string, string | null>): DirectoryInvite => ({
  token: r.token!,
  memberId: r.member_id!,
  contactName: r.contact_name || '',
  email: r.email || '',
  phone: r.phone || '',
  sentVia: (r.sent_via as DirectoryInvite['sentVia']) || 'link',
  createdAt: r.created_at!,
  acceptedAt: r.accepted_at || undefined,
});

export const loadInvites = async (churchId: string): Promise<DirectoryInvite[]> => {
  const { data, error } = await supabase
    .from('directory_invites')
    .select('token,member_id,contact_name,email,phone,sent_via,created_at,accepted_at')
    .eq('church_id', churchId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(fromRow);
};

export const createInvites = async (
  churchId: string,
  items: Array<{ memberId: string; contactName: string; email?: string; phone?: string; sentVia: DirectoryInvite['sentVia'] }>
): Promise<DirectoryInvite[]> => {
  if (items.length === 0) return [];
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('directory_invites')
    .insert(
      items.map((i) => ({
        church_id: churchId,
        member_id: i.memberId,
        contact_name: i.contactName,
        email: (i.email || '').trim(),
        phone: (i.phone || '').trim(),
        sent_via: i.sentVia,
        created_by: auth.user?.id ?? null,
      }))
    )
    .select('token,member_id,contact_name,email,phone,sent_via,created_at,accepted_at');
  if (error) throw error;
  return (data || []).map(fromRow);
};

export const deleteInvite = async (token: string) => {
  const { error } = await supabase.from('directory_invites').delete().eq('token', token);
  if (error) throw error;
};

/** Emails the invites (at most 100 per call) through the site's email service */
export const emailInvites = async (tokens: string[]): Promise<{ sent: number; error?: string }> => {
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) return { sent: 0, error: 'Please sign in again.' };
  let sent = 0;
  for (let i = 0; i < tokens.length; i += 100) {
    try {
      const res = await fetch('/.netlify/functions/send-directory-invite', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ tokens: tokens.slice(i, i + 100) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { sent, error: body.error || 'The invite emails could not be sent.' };
      sent += Array.isArray(body.sent) ? body.sent.length : 0;
    } catch {
      return { sent, error: 'The invite emails could not be sent. Check your connection and try again.' };
    }
  }
  return { sent };
};

export const getInviteInfo = async (token: string): Promise<InviteInfo | null> => {
  const { data, error } = await supabase.rpc('directory_invite_info', { invite_token: token });
  if (error || !data) return null;
  return data as InviteInfo;
};

/** For someone already signed in: joins the invite's church and links them to the listing */
export const acceptInvite = async (token: string): Promise<string | null> => {
  const { data, error } = await supabase.rpc('accept_directory_invite', { invite_token: token });
  if (error) return null;
  return (data as string | null) || null;
};

/** The invite opened in this browser, kept until the person has joined */
export interface PendingInvite {
  token: string;
  info: InviteInfo;
}

export const readPendingInvite = (): PendingInvite | null => {
  try {
    const raw = sessionStorage.getItem(PENDING_INVITE_KEY);
    return raw ? (JSON.parse(raw) as PendingInvite) : null;
  } catch {
    return null;
  }
};

export const savePendingInvite = (invite: PendingInvite | null) => {
  try {
    if (invite) sessionStorage.setItem(PENDING_INVITE_KEY, JSON.stringify(invite));
    else sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Private browsing: the invite still works for this page view
  }
};
