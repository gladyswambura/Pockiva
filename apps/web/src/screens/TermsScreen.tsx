import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function TermsScreen() {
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
            <span className="ld-eyebrow">USING POCKIVA</span>
            <h1>Terms of service</h1>
            <p>The terms that apply when you use Pockiva, in plain language.</p>
            <p className="ld-info-date">Last updated: December 2026</p>
          </div>
          <div className="ld-policy-content">
            {[
              { h: 'Acceptance', p: 'By using Pockiva you agree to these terms. If you do not agree, please do not use the service.' },
              { h: 'The service', p: 'Pockiva is a personal budgeting tool. It helps you plan and track your own money. It is not a bank, payment service, or financial advisor.' },
              { h: 'Your account', p: 'You are responsible for keeping your PIN and recovery code secure. Email recovery is optional. If you enable it, Pockiva stores an encrypted recovery-key backup that its recovery service can decrypt to send to your account email. If you do not enable email recovery and lose both your PIN and recovery code, encrypted names and notes cannot be recovered.' },
              { h: 'Subscriptions', p: 'Any subscription price, billing schedule, and cancellation details will be shown clearly before you choose a paid plan.' },
              { h: 'Limitation of liability', p: 'Pockiva is provided as-is. We are not liable for any financial decisions you make based on data in the app. Always verify important figures independently.' },
              { h: 'Changes', p: 'We may update these terms from time to time. Continued use of the service after changes constitutes acceptance of the new terms.' },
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
