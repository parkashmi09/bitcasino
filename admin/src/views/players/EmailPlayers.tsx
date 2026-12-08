'use client'

import { useState, type ReactNode } from 'react'

import { SendIcon } from 'lucide-react'

import FormDialog from '@/components/shared/FormDialog'
import { TextAreaField, TextField } from '@/components/shared/FormField'
import PageHeader from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useApiMutation } from '@/hooks/use-api'
import { api } from '@/lib/api/client'
import { check, type FieldErrors } from '@/lib/validate'

/**
 * Staff → player email, from the site's own sending address.
 *
 *   POST admin/user/email/send   one player in the caller's tree (users:write)
 *   POST admin/user/email/bulk   up to 500 players (users:write + Super Admin level, 5 sends an hour)
 *
 * Every recipient must be a registered player; the backend refuses anything else.
 */

type Message = { subject: string; title: string; content: string; ctaLink: string; ctaText: string }

type BulkResult = { sent: number; failed: number; results: { to: string; sent: boolean; error?: string }[] }

const EMPTY: Message = { subject: '', title: '', content: '', ctaLink: '', ctaText: '' }

/** Only the keys the strict validator takes, blanks left out. */
const body = (m: Message) => ({
  subject: m.subject.trim(),
  content: m.content,
  ...(m.title.trim() && { title: m.title.trim() }),
  ...(m.ctaLink.trim() && { ctaLink: m.ctaLink.trim() }),
  ...(m.ctaText.trim() && { ctaText: m.ctaText.trim() })
})

const messageErrors = (m: Message): FieldErrors => ({
  subject: check.required(m.subject, 'Subject') || check.length(m.subject, 'Subject', { max: 200 }),
  title: check.length(m.title, 'Heading', { max: 200 }),
  content: check.required(m.content, 'Message') || check.length(m.content, 'Message', { max: 50_000 }),
  ctaLink: check.url(m.ctaLink, 'Button link', true),
  ctaText: check.length(m.ctaText, 'Button text', { max: 80 })
})

const MessageFields = ({ m, setM, prefix }: { m: Message; setM: (m: Message) => void; prefix: string }) => (
  <>
    <TextField id={`${prefix}-subject`} name='subject' label='Subject' required maxLength={200} value={m.subject} onChange={e => setM({ ...m, subject: e.target.value })} />
    <TextField id={`${prefix}-title`} name='title' label='Heading' hint='Defaults to the subject' maxLength={200} value={m.title} onChange={e => setM({ ...m, title: e.target.value })} />
    <TextAreaField id={`${prefix}-content`} name='content' label='Message' required rows={8} hint='HTML allowed' value={m.content} onChange={e => setM({ ...m, content: e.target.value })} />
    <div className='grid gap-4 sm:grid-cols-2'>
      <TextField id={`${prefix}-cta-link`} name='ctaLink' label='Button link' type='url' placeholder='https://' value={m.ctaLink} onChange={e => setM({ ...m, ctaLink: e.target.value })} />
      <TextField id={`${prefix}-cta-text`} name='ctaText' label='Button text' hint='Defaults to "Open"' maxLength={80} value={m.ctaText} onChange={e => setM({ ...m, ctaText: e.target.value })} />
    </div>
  </>
)

/** Player detail → Email: one message to this player (`admin/user/email/send`). */
export const EmailPlayerDialog = ({ email, trigger }: { email: string; trigger: ReactNode }) => {
  const [m, setM] = useState(EMPTY)

  const send = useApiMutation({
    fn: () => api.post('admin/user/email/send', { to: email, ...body(m) }),
    success: `Email sent to ${email}`
  })

  return (
    <FormDialog
      trigger={trigger}
      wide
      title='Email this player'
      description={`To ${email}, from the site's sending address.`}
      submitLabel='Send'
      onOpenChange={o => o && setM(EMPTY)}
      validate={() => messageErrors(m)}
      onSubmit={() => send.mutateAsync()}
    >
      <MessageFields m={m} setM={setM} prefix='pe' />
    </FormDialog>
  )
}

const parseEmails = (raw: string) => [...new Set(raw.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))]

/** Content → Email players: one message to a list of players (`admin/user/email/bulk`). */
const EmailPlayers = () => {
  const [recipients, setRecipients] = useState('')
  const [m, setM] = useState(EMPTY)
  const [result, setResult] = useState<BulkResult | null>(null)
  const emails = parseEmails(recipients)

  const send = useApiMutation({
    fn: () => api.post<BulkResult>('admin/user/email/bulk', { emails, ...body(m) }),
    success: r => `Sent ${r.sent}, failed ${r.failed}`,
    onSuccess: r => setResult(r)
  })

  const errors = (): FieldErrors | null => {
    const bad = emails.find(e => check.email(e, 'Email'))

    const all: FieldErrors = {
      recipients: !emails.length ? 'Add at least one email' : emails.length > 500 ? `At most 500 recipients (${emails.length} given)` : bad ? `Not an email: ${bad}` : undefined,
      ...messageErrors(m)
    }

    return Object.values(all).some(Boolean) ? all : null
  }

  const failed = result?.results.filter(r => !r.sent) ?? []

  return (
    <div>
      <PageHeader title='Email players' description='Send one message to a list of registered players from the site’s own address. Super Admin only; at most 500 recipients and 5 sends an hour.' />

      <Card className='shadow-none'>
        <CardContent className='flex flex-col gap-4 pt-6'>
          <TextAreaField
            id='be-recipients'
            name='recipients'
            label='Recipients'
            required
            rows={4}
            hint={`Player emails, separated by commas, spaces or new lines · ${emails.length} / 500`}
            value={recipients}
            onChange={e => setRecipients(e.target.value)}
          />
          <MessageFields m={m} setM={setM} prefix='be' />
          <div>
            <FormDialog
              trigger={
                <Button disabled={!!errors()}>
                  <SendIcon /> Send
                </Button>
              }
              title={`Send to ${emails.length} player${emails.length === 1 ? '' : 's'}?`}
              description='Every recipient must be a registered player. Mail cannot be recalled once sent.'
              submitLabel='Send'
              validate={errors}
              onSubmit={() => send.mutateAsync()}
            >
              <p className='text-sm'>
                <span className='text-muted-foreground'>Subject:</span> {m.subject}
              </p>
            </FormDialog>
          </div>
        </CardContent>
      </Card>

      {result && (
        <Card className='mt-4 shadow-none'>
          <CardContent className='pt-6 text-sm'>
            <p className='font-semibold'>
              Sent {result.sent} · failed {result.failed}
            </p>
            {failed.length > 0 && (
              <ul className='text-danger mt-2 list-disc pl-5'>
                {failed.map(f => (
                  <li key={f.to}>
                    {f.to}
                    {f.error ? ` — ${f.error}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

export default EmailPlayers
