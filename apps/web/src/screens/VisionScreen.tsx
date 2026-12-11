import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Landmark, ShieldCheck, Sparkles, Target } from 'lucide-react'

export function VisionScreen() {
  const navigate = useNavigate()

  return (
    <div className="ld-page ld-vision-page">
      <div className="ld-container">
        <header className="ld-header">
          <div className="ld-header-inner">
            <Link className="ld-logo" to="/" aria-label="Pockiva home">
              <img src="/logo-horizontal.svg" alt="Pockiva" />
            </Link>
            <nav className="ld-nav" aria-label="Site navigation">
              <Link to="/">Home</Link>
              <Link to="/#how">How it works</Link>
              <Link to="/#plan">Planning</Link>
              <Link to="/vision" aria-current="page">Our vision</Link>
              <Link to="/#pricing">Pricing</Link>
            </nav>
            <Link className="ld-vision-mobile-home" to="/">Home</Link>
            <button className="ld-btn-primary ld-vision-start" onClick={() => navigate('/welcome')}>
              Get started <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main>
          <section className="ld-vision-hero">
            <img className="ld-vision-hero-image" src="/images/vision-family.jpg" alt="A mother and her two children plan for the future together." width="1152" height="768" />
            <div className="ld-vision-hero-inner">
              <span className="ld-eyebrow ld-eyebrow--light"><Sparkles size={15} aria-hidden="true" /> OUR VISION</span>
              <h1>A clearer money future, built around people.</h1>
              <p>Our vision is to make thoughtful money planning part of everyday life: helping people manage today, build toward tomorrow, and access useful financial services through trusted partners—always with people in control.</p>
              <button className="ld-btn-light" onClick={() => navigate('/welcome')}>
                Start with KSh 50,000 <ArrowRight size={17} aria-hidden="true" />
              </button>
            </div>
          </section>

          <section className="ld-vision-principles">
            <div className="ld-vision-principles-inner">
              <div className="ld-section-heading ld-section-heading--left">
                <span className="ld-eyebrow">OUR VISION, IN PRACTICE</span>
                <h2>Start with personal planning. Grow toward a more connected financial life.</h2>
                <p>Pockiva is being built step by step: first to make everyday money easier to plan, then to help people grow their goals and explore more useful financial tools with trusted partners.</p>
              </div>
              <div className="ld-vision-principle-grid">
                <article>
                  <span><ShieldCheck size={20} aria-hidden="true" />01</span>
                  <h3>Plan the money you have</h3>
                  <p>Give income, everyday spending, and personal priorities a clear place in one plan.</p>
                </article>
                <article>
                  <span><Target size={20} aria-hidden="true" />02</span>
                  <h3>Make progress toward what matters</h3>
                  <p>Build toward personal goals with practical tools that keep the bigger picture in view.</p>
                </article>
                <article>
                  <span><Landmark size={20} aria-hidden="true" />03</span>
                  <h3>Bring trusted services closer</h3>
                  <p>We want to work with banks, SACCOs, and other partners to make financial planning more useful for the communities they serve.</p>
                </article>
              </div>
              <div className="ld-vision-invitations">
                <article className="ld-vision-invitation">
                  <span className="ld-vision-invitation-label">FOR EVERYDAY PLANNERS</span>
                  <h3>Start with your own money story.</h3>
                  <p>Make a plan for what you have today and what you hope to do next.</p>
                  <Link to="/welcome">Start planning <ArrowRight size={16} aria-hidden="true" /></Link>
                </article>
                <article className="ld-vision-invitation ld-vision-invitation--partner">
                  <span className="ld-vision-invitation-label">FOR BANKS, SACCOS &amp; PARTNERS</span>
                  <h3>Help shape what's next.</h3>
                  <p>Let's explore how people-first planning tools can support your customers and communities.</p>
                  <Link to="/contact">Talk with our team <ArrowRight size={16} aria-hidden="true" /></Link>
                </article>
              </div>
            </div>
          </section>
        </main>

        <footer className="ld-vision-footer">
          <Link className="ld-footer-brand" to="/" aria-label="Pockiva home">
            <img src="/logo-reversed.svg" alt="Pockiva" />
          </Link>
          <span>Every shilling has a place. A financial plan for real life.</span>
        </footer>
      </div>
    </div>
  )
}
