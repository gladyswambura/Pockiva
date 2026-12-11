import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function PrivacyScreen() {
  return (
    <div className="ld-page ld-info-page">
      <div className="ld-container">
        <header className="ld-header">
          <div className="ld-header-inner">
            <Link className="ld-logo" to="/" aria-label="Pockiva home"><img src="/logo-horizontal.svg" alt="Pockiva" /></Link>
            <Link className="ld-info-back" to="/"><ArrowLeft size={15} aria-hidden="true" /> Back to Pockiva</Link>
          </div>
        </header>
        <main className="ld-info-main">
          <div className="ld-info-heading">
            <span className="ld-eyebrow">PRIVACY &amp; DATA</span>
            <h1>Privacy policy</h1>
            <p>A clear guide to the information Pockiva handles, how it is protected, and the choices available to you.</p>
            <p className="ld-info-date">Last updated: December 2026</p>
          </div>
          <div className="ld-policy-content">
            {[
              { h: 'What we collect', p: 'Pockiva stores financial records and encrypts envelope names on your device. Journal entries are encrypted and stored only on the device where you write them. Older unassigned journal data may still be unencrypted on that device until you choose to recover or delete it. Some transaction notes are currently stored without device encryption; avoid adding sensitive details. If you enable email recovery, we also store an encrypted copy of your recovery key that our recovery service can decrypt.' },
              { h: 'What we never do', p: 'We never read your M-Pesa messages, SMS, or bank statements. We never sell your data to third parties. We never use your financial data for advertising.' },
              { h: 'Your data, your control', p: 'Settings offers a transaction CSV and a JSON export of your profile, accounts and ledger entries; neither is a complete account backup or includes your journal. You can request account deletion from Settings → Delete account. This removes your account’s journal on the current device, but cannot remove journals from other devices or unassigned older journal data.' },
              { h: 'Encryption and email recovery', p: 'Envelope names are encrypted on your device with a random AES-256 key protected by your PIN. Some transaction notes are not device-encrypted. If you enable email recovery, Pockiva stores the key encrypted with a separate server secret. Our recovery service can decrypt it, so email recovery is not zero-knowledge. After verifying your email you can restore the key on a new device. You can remove the backup in Settings; a lost key without a backup cannot be recovered retroactively.' },
              { h: 'Recovery choices', p: 'New email users can choose email recovery or keep their own recovery code during setup. Existing users can enable or remove email recovery in Settings. Verification codes are sent to the email on your account and recovery requests are rate-limited.' },
              { h: 'Contact', p: 'Questions about privacy? Email us at privacy@pockiva.com or visit our contact page.' },
            ].map(({ h, p }) => (
              <section className="ld-policy-section" key={h}>
                <h2>{h}</h2>
                <p>{p}</p>
              </section>
            ))}
          </div>
        </main>
        <footer className="ld-footer ld-legal-footer">
          <div className="ld-legal-footer-inner">
            <span>A Skydevs Africa product</span>
            <nav aria-label="Legal and support links">
              <Link to="/privacy">Privacy</Link>
              <Link to="/terms">Terms</Link>
              <Link to="/contact">Contact</Link>
            </nav>
          </div>
        </footer>
      </div>
    </div>
  )
}
