// One person, one address: variants of the same mailbox must collapse to one key, and
// throwaway mailboxes are refused.

/**
 * Canonical key of a mailbox: lower case, "+tag" sub-addresses dropped (Gmail, Outlook, iCloud,
 * Proton, Fastmail… all deliver them to the same box), and for Gmail the dots too.
 */
export function emailKey(email: string) {
  const e = email.trim().toLowerCase()
  const at = e.lastIndexOf('@')
  if (at < 1) return e
  let local = e.slice(0, at)
  let domain = e.slice(at + 1)
  if (domain === 'googlemail.com') domain = 'gmail.com'
  local = local.split('+')[0] || local
  if (domain === 'gmail.com') local = local.replace(/\./g, '')
  return `${local}@${domain}`
}

/**
 * Test addresses (env `UNLIMITED_EMAILS`, comma or space separated): no play limits, several
 * gifts, and no phone binding, on every campaign. Kept out of the code, the repository is public.
 */
export function isUnlimited(email: string) {
  const list = (process.env.UNLIMITED_EMAILS ?? '').split(/[\s,;]+/).filter(Boolean)
  if (!list.length || !email) return false
  const key = emailKey(email)
  return list.some(e => emailKey(e) === key)
}

// Disposable-mail services commonly used to sign up twice (yopmail first, in France).
const DISPOSABLE = new Set([
  'yopmail.com', 'yopmail.fr', 'yopmail.net', 'cool.fr.nf', 'jetable.fr.nf', 'courriel.fr.nf', 'moncourrier.fr.nf',
  'monemail.fr.nf', 'monmail.fr.nf', 'nospam.ze.tc', 'nomail.xl.cx', 'mega.zik.dj', 'speed.1s.fr',
  'jetable.org', 'jetable.com', 'jetable.net', 'jetable.fr', 'trashmail.com', 'trashmail.fr', 'trashmail.net',
  'trashmail.de', 'trashmail.me', 'mailinator.com', 'mailinator.net', 'guerrillamail.com', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamail.biz', 'guerrillamail.de', 'sharklasers.com', 'grr.la', 'spam4.me',
  '10minutemail.com', '10minutemail.net', '10minutemail.fr', 'temp-mail.org', 'temp-mail.io', 'tempmail.com',
  'tempmail.net', 'tempmailo.com', 'tempr.email', 'tmpmail.org', 'tmpmail.net', 'tmail.ws', 'mohmal.com',
  'getnada.com', 'nada.email', 'dispostable.com', 'maildrop.cc', 'mailnesia.com', 'mintemail.com',
  'mytemp.email', 'fakeinbox.com', 'throwawaymail.com', 'emailondeck.com', 'mailcatch.com', 'spamgourmet.com',
  'spambox.us', 'discard.email', 'discardmail.com', 'burnermail.io', 'inboxkitten.com', 'mail.tm',
  'emailfake.com', 'fakemail.net', 'crazymailing.com', 'byom.de', 'mailpoof.com', 'moakt.com', 'luxusmail.org',
  'harakirimail.com', 'linshiyouxiang.net', 'mvrht.net', 'mailforspam.com', 'wegwerfmail.de', 'einrot.com',
  'trbvm.com', 'yomail.info', 'armyspy.com', 'cuvox.de', 'dayrep.com', 'einrot.de', 'fleckens.hu',
  'gustr.com', 'jourrapide.com', 'rhyta.com', 'superrito.com', 'teleworm.us', 'fexpost.com', 'fexbox.org',
  'minuteinbox.com', 'emltmp.com', 'tempmailaddress.com', 'tempinbox.com', 'anonbox.net', 'incognitomail.org',
])

export function isDisposable(email: string) {
  const domain = email.trim().toLowerCase().split('@').pop() ?? ''
  const parts = domain.split('.')
  // Also catches sub-domains (x.yopmail.com).
  for (let i = 0; i < parts.length - 1; i++) if (DISPOSABLE.has(parts.slice(i).join('.'))) return true
  return false
}
