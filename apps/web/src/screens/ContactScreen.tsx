import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, LifeBuoy, Mail, ShieldCheck } from 'lucide-react'

export function ContactScreen() {
  const [feedback, setFeedback] = useState('')
  const contacts = [
    { label: 'General enquiries', value: 'hello@pockiva.com', icon: Mail },
    { label: 'Privacy & data', value: 'privacy@pockiva.com', icon: ShieldCheck },
    { label: 'Support', value: 'support@pockiva.com', icon: LifeBuoy },
  ]

  function openEmailDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get('name') ?? '')
    const email = String(formData.get('email') ?? '')
    const topic = String(formData.get('topic') ?? '')
    const message = String(formData.get('message') ?? '')
    const body = `From: ${name} (${email})\nTopic: ${topic}\n\n${message}`

    window.location.href = `mailto:hello@pockiva.com?subject=${encodeURIComponent(`Pockiva: ${topic}`)}&body=${encodeURIComponent(body)}`
    setFeedback("Your email app should open with your message ready. It won't be sent until you choose to send it.")
  }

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
            <span className="ld-eyebrow">CONTACT</span>
            <h1>Talk to the Pockiva team.</h1>
            <p>Send a note to our team. For privacy questions or account support, you can also reach the dedicated email addresses below.</p>
          </div>
          <div className="ld-contact-layout">
            <form className="ld-contact-form" onSubmit={openEmailDraft}>
              <label>
                Your name
                <input autoComplete="name" name="name" placeholder="e.g. Alex" required />
              </label>
              <label>
                Email address
                <input autoComplete="email" name="email" placeholder="you@example.com" required type="email" />
              </label>
              <label>
                What can we help with?
                <select defaultValue="General question" name="topic">
                  <option>General question</option>
                  <option>Account support</option>
                  <option>Privacy and data</option>
                  <option>Partnerships</option>
                </select>
              </label>
              <label>
                Your message
                <textarea name="message" placeholder="How can we help?" required rows={5} />
              </label>
              <p className="ld-contact-form-note">Please don’t include your PIN, recovery code, or other sensitive account details.</p>
              <button type="submit">Open email draft <ArrowRight size={16} aria-hidden="true" /></button>
              <p className="ld-contact-feedback" aria-live="polite">{feedback}</p>
            </form>
            <aside className="ld-contact-aside">
              <h2>Prefer to email us?</h2>
              <p>Choose an address and write to us directly.</p>
              <div className="ld-contact-grid">
                {contacts.map(({ label, value, icon: Icon }) => (
                  <article className="ld-contact-card" key={label}>
                    <Icon size={20} aria-hidden="true" />
                    <span>{label}</span>
                    <a href={`mailto:${value}`}>{value}<ArrowRight size={15} aria-hidden="true" /></a>
                  </article>
                ))}
              </div>
              <p className="ld-info-note">We aim to reply within one business day.</p>
            </aside>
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
