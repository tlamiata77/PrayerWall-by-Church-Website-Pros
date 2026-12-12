import React, { useState } from 'react';
import { X, Mail, MessageSquare, Link2, Check, CheckCircle2, Send } from 'lucide-react';
import { Church, DirectoryContact, DirectoryMember } from '../types';
import {
  DirectoryInvite,
  createInvites,
  emailInvites,
  inviteLink,
  inviteTextMessage,
  smsHref,
} from '../lib/directoryInvites';

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const peopleOf = (m: DirectoryMember): DirectoryContact[] =>
  (m.privateContacts?.length ? m.privateContacts : [{ name: m.name, phone: '', email: '', showPhone: false, showEmail: false }]).filter(
    (c) => c.name.trim() || c.phone.trim() || c.email.trim()
  );

/** The latest invite for one person on a listing */
export const inviteFor = (invites: DirectoryInvite[], memberId: string, contactName: string) =>
  invites.find((i) => i.memberId === memberId && sameName(i.contactName, contactName));

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Short status for a listing: joined, invited, or nothing yet */
export const listingInviteStatus = (m: DirectoryMember, invites: DirectoryInvite[]): 'joined' | 'invited' | null => {
  if (m.profileId) return 'joined';
  const mine = invites.filter((i) => i.memberId === m.id);
  if (mine.some((i) => i.acceptedAt)) return 'joined';
  return mine.length ? 'invited' : null;
};

const Shell: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-end sm:items-center justify-center sm:p-4 no-print" role="dialog" aria-modal="true" aria-label={title}>
    <div className="bg-white w-full sm:max-w-lg max-h-[92vh] rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200">
        <h3 className="font-serif-church font-bold text-lg text-stone-900">{title}</h3>
        <button onClick={onClose} className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="p-5 overflow-y-auto text-sm space-y-4">{children}</div>
    </div>
  </div>
);

interface ListingProps {
  church: Church;
  member: DirectoryMember;
  invites: DirectoryInvite[];
  onInvitesChanged: (added: DirectoryInvite[]) => void;
  onClose: () => void;
}

/** Invite the adults on one listing by email, by text from your phone, or with a copied link */
export const InviteListingModal: React.FC<ListingProps> = ({ church, member, invites, onInvitesChanged, onClose }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ key: string; text: string; ok: boolean } | null>(null);

  // Reuse the person's open invite so each person has one link
  const tokenFor = async (c: DirectoryContact, sentVia: DirectoryInvite['sentVia']) => {
    const open = invites.find((i) => i.memberId === member.id && sameName(i.contactName, c.name) && !i.acceptedAt);
    if (open) return open;
    const [created] = await createInvites(church.id, [{ memberId: member.id, contactName: c.name, email: c.email, phone: c.phone, sentVia }]);
    onInvitesChanged([created]);
    return created;
  };

  const act = async (c: DirectoryContact, i: number, kind: 'email' | 'text' | 'link') => {
    const key = `${i}-${kind}`;
    setBusy(key);
    setMessage(null);
    try {
      const invite = await tokenFor(c, kind);
      if (kind === 'email') {
        const r = await emailInvites([invite.token]);
        setMessage(r.error ? { key, text: r.error, ok: false } : { key, text: `Invite emailed to ${c.email}.`, ok: true });
      } else if (kind === 'text') {
        window.location.href = smsHref(c.phone, inviteTextMessage(church.name, c.name, invite.token));
        setMessage({ key, text: 'Your Messages app should open with the invite typed. Just press send.', ok: true });
      } else {
        await navigator.clipboard.writeText(inviteLink(invite.token));
        setMessage({ key, text: 'Link copied. Paste it into a text, email or Facebook message.', ok: true });
      }
    } catch (e) {
      setMessage({ key, text: e instanceof Error ? e.message : 'Something went wrong. Please try again.', ok: false });
    }
    setBusy(null);
  };

  const people = peopleOf(member);
  const btn = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-50';

  return (
    <Shell title={`Invite ${member.name}`} onClose={onClose}>
      <p className="text-xs text-stone-600">
        Each person gets their own link. When they open it, they create an account with their email and a password, and they're
        approved automatically, so they can see the directory right away.
      </p>
      {people.map((c, i) => {
        const invite = inviteFor(invites, member.id, c.name);
        return (
          <div key={i} className="border border-stone-200 rounded-xl p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-stone-900">{c.name || member.name}</div>
                <div className="text-xs text-stone-500 break-all">
                  {[c.email, c.phone].filter(Boolean).join(' · ') || 'No email or phone on file. Edit the listing to add one.'}
                </div>
              </div>
              {invite?.acceptedAt ? (
                <span className="shrink-0 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Joined {when(invite.acceptedAt)}</span>
              ) : invite ? (
                <span className="shrink-0 text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full">
                  Invited {when(invite.createdAt)}
                </span>
              ) : null}
            </div>
            {!invite?.acceptedAt && (
              <div className="flex flex-wrap gap-1.5">
                {c.email && (
                  <button disabled={Boolean(busy)} onClick={() => act(c, i, 'email')} className={`${btn} bg-stone-900 text-white border-stone-900 hover:bg-stone-800`}>
                    <Mail className="w-3.5 h-3.5" />
                    {busy === `${i}-email` ? 'Sending…' : invite ? 'Email again' : 'Email invite'}
                  </button>
                )}
                {c.phone && (
                  <button disabled={Boolean(busy)} onClick={() => act(c, i, 'text')} className={`${btn} bg-white text-stone-800 border-stone-300 hover:bg-stone-50`}>
                    <MessageSquare className="w-3.5 h-3.5" />
                    Text from my phone
                  </button>
                )}
                <button disabled={Boolean(busy)} onClick={() => act(c, i, 'link')} className={`${btn} bg-white text-stone-600 border-stone-200 hover:bg-stone-50`}>
                  <Link2 className="w-3.5 h-3.5" />
                  Copy link
                </button>
              </div>
            )}
            {message?.key.startsWith(`${i}-`) && (
              <p className={`text-xs flex items-center gap-1 ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                {message.ok && <Check className="w-3.5 h-3.5 shrink-0" />}
                {message.text}
              </p>
            )}
          </div>
        );
      })}
      <p className="text-[11px] text-stone-500">
        "Text from my phone" opens your phone's Messages app with the invite already written. On a computer, it opens Messages on a
        Mac; otherwise use Copy link and paste it into your texting app.
      </p>
    </Shell>
  );
};

interface BulkProps {
  church: Church;
  members: DirectoryMember[];
  invites: DirectoryInvite[];
  onInvitesChanged: (added: DirectoryInvite[]) => void;
  onClose: () => void;
}

/** Email an invite to everyone in the directory who has an email and hasn't joined yet */
export const BulkInviteModal: React.FC<BulkProps> = ({ church, members, invites, onInvitesChanged, onClose }) => {
  const [includeInvited, setIncludeInvited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);

  const candidates = members.flatMap((m) =>
    m.profileId
      ? []
      : peopleOf(m)
          .filter((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim()))
          .map((c) => ({ m, c, invite: inviteFor(invites, m.id, c.name) }))
          .filter((x) => !x.invite?.acceptedAt)
  );
  const notYetInvited = candidates.filter((x) => !x.invite);
  const chosen = includeInvited ? candidates : notYetInvited;
  const phoneOnly = members.filter((m) => !m.profileId && peopleOf(m).every((c) => !c.email.trim()) && peopleOf(m).some((c) => c.phone.trim()));

  const send = async () => {
    setBusy(true);
    setResult(null);
    try {
      const needNew = chosen.filter((x) => !x.invite || x.invite.acceptedAt);
      const created = await createInvites(
        church.id,
        needNew.map((x) => ({ memberId: x.m.id, contactName: x.c.name, email: x.c.email, phone: x.c.phone, sentVia: 'email' as const }))
      );
      onInvitesChanged(created);
      const tokens = [...chosen.filter((x) => x.invite && !x.invite.acceptedAt).map((x) => x.invite!.token), ...created.map((c) => c.token)];
      const r = await emailInvites(tokens);
      setResult(
        r.error
          ? { text: `${r.sent ? `${r.sent} sent, then: ` : ''}${r.error}`, ok: false }
          : { text: `Sent ${r.sent} invite ${r.sent === 1 ? 'email' : 'emails'}.`, ok: true }
      );
    } catch (e) {
      setResult({ text: e instanceof Error ? e.message : 'The invites could not be sent.', ok: false });
    }
    setBusy(false);
  };

  return (
    <Shell title="Email invites" onClose={onClose}>
      <p className="text-xs text-stone-600">
        Everyone with an email address who hasn't joined yet gets their own link to create an account (their email is their username;
        they choose a password). They're approved automatically.
      </p>
      <div className="bg-stone-50 rounded-xl p-3 text-sm space-y-1">
        <div>
          <strong>{notYetInvited.length}</strong> {notYetInvited.length === 1 ? 'person has' : 'people have'} not been invited yet
        </div>
        {candidates.length > notYetInvited.length && (
          <div className="text-stone-600 text-xs">
            {candidates.length - notYetInvited.length} invited before but haven't joined
          </div>
        )}
      </div>
      {candidates.length > notYetInvited.length && (
        <label className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
          <input type="checkbox" checked={includeInvited} onChange={(e) => setIncludeInvited(e.target.checked)} />
          Also remind the {candidates.length - notYetInvited.length} who were invited before
        </label>
      )}
      {phoneOnly.length > 0 && (
        <p className="text-xs text-stone-600">
          {phoneOnly.length} {phoneOnly.length === 1 ? 'listing has' : 'listings have'} only a phone number. Use <strong>Invite</strong> on
          each of those to text them from your phone.
        </p>
      )}
      {result && (
        <p className={`text-xs flex items-center gap-1 ${result.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
          {result.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          {result.text}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-stone-600 hover:text-stone-900 cursor-pointer">
          {result?.ok ? 'Done' : 'Cancel'}
        </button>
        {!result?.ok && (
          <button
            onClick={send}
            disabled={busy || chosen.length === 0}
            className="flex items-center gap-1.5 px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {busy ? 'Sending…' : `Send ${chosen.length} ${chosen.length === 1 ? 'invite' : 'invites'}`}
          </button>
        )}
      </div>
    </Shell>
  );
};
