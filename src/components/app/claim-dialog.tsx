import { useState } from 'react';
import { post } from '@/lib/api';
import { fail, ok } from '@/lib/app';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ResponsiveDialog } from '@/components/app/responsive-dialog';

/** Founder side: claim a listed startup's profile (T:8.14.5). */
export function ClaimDialog({ org, onClose }: { org: { id: string; name: string }; onClose: () => void }) {
  const [v, setV] = useState({ role_title: '', work_email: '', evidence: '' });
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { const r = await post(`/api/organizations/${org.id}/claim`, v); ok(r.domain_match ? 'Claim sent. Your work email matches the company website, so review should be quick.' : 'Claim sent. Staff will review it and you will be told the outcome.'); onClose(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()} title={`Claim ${org.name}`} description="Tell us your role. Nasscom staff check the claim before you can suggest corrections to the profile. Nothing is emailed."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !v.role_title.trim() || !v.work_email.trim()} onClick={send}>Send claim</Button></>}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="cl-role">Your role</FieldLabel><Input id="cl-role" value={v.role_title} maxLength={120} placeholder="Co-founder and CEO" onChange={e => setV({ ...v, role_title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="cl-mail">Work email</FieldLabel><Input id="cl-mail" type="email" value={v.work_email} maxLength={200} onChange={e => setV({ ...v, work_email: e.target.value })} /><FieldDescription>Use the email on the company's own domain where you can.</FieldDescription></Field>
        <Field><FieldLabel htmlFor="cl-ev">Anything that helps us check</FieldLabel><Textarea id="cl-ev" value={v.evidence} maxLength={2000} placeholder="LinkedIn profile, registration details" onChange={e => setV({ ...v, evidence: e.target.value })} /></Field>
      </FieldGroup>
    </ResponsiveDialog>
  );
}
