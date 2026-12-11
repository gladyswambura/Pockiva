import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Home, ShoppingCart, Bus, AlertCircle, GraduationCap, Plus, Layers, Wallet, MoreHorizontal, PiggyBank, ShieldCheck, Target, Landmark, Sparkles, Play } from 'lucide-react'
import { useStore } from '@/store'
import { ExplainerVideoDialog } from '@/components/ExplainerVideoDialog'
import './LandingRefresh.css'

const CURRENT_YEAR = new Date().getFullYear()

function getClockLabel() {
  const now = new Date()
  const h = now.getHours(), m = now.getMinutes().toString().padStart(2, '0')
  return `${h % 12 || 12}:${m}`
}

const ROADMAP = [
  {
    number: '01',
    status: 'POPULAR',
    title: 'Pockiva Personal',
    description: 'Plan income, organise it into digital envelopes, record spending, and track personal savings goals.',
    caption: 'A simple place to start with your money.',
    icon: Wallet,
    available: true,
  },
  {
    number: '02',
    status: 'GROWING YOUR GOALS',
    title: 'Goal-led saving',
    description: 'Keep personal goals in view, with more ways to build toward them over time.',
    caption: 'Make steady progress toward what matters.',
    icon: PiggyBank,
    available: false,
  },
  {
    number: '03',
    status: 'COMING SOON',
    title: 'Pockiva Connect',
    description: 'With your permission, connect supported bank, SACCO, or M-Pesa accounts. Use supported transaction data to match spending to envelopes and help keep your plan current.',
    caption: 'Your accounts, connected only with your consent.',
    icon: Landmark,
    available: false,
  },
  {
    number: '04',
    status: 'IN THE HORIZON',
    title: 'Pockiva Embedded',
    description: 'A more seamless way to keep your plans close is on the horizon.',
    caption: 'A new chapter in personal financial planning.',
    icon: Sparkles,
    available: false,
  },
] as const

export function LandingScreen() {
  const navigate = useNavigate()
  const accessToken = useStore(s => s.accessToken)
  const [clock, setClock] = useState(getClockLabel)
  const [menuOpen, setMenuOpen] = useState(false)
  const [videoOpen, setVideoOpen] = useState(false)

  useEffect(() => { if (accessToken) navigate('/app/', { replace: true }) }, [accessToken, navigate])
  useEffect(() => { const id = setInterval(() => setClock(getClockLabel()), 60_000); return () => clearInterval(id) }, [])
  useEffect(() => {
    const items = document.querySelectorAll<HTMLElement>('.ld-reveal')
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      items.forEach(item => item.classList.add('is-visible'))
      return
    }

    const observer = new IntersectionObserver((entries, activeObserver) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          activeObserver.unobserve(entry.target)
        }
      })
    }, { threshold: 0.12, rootMargin: '0px 0px -32px 0px' })

    items.forEach(item => observer.observe(item))
    return () => observer.disconnect()
  }, [])

  return (
    <div className="ld-page">
      <div className="ld-container">

        {/* ── Header ── */}
        <header className="ld-header">
          <div className="ld-header-inner">
            <a className="ld-logo" href="/" aria-label="Pockiva home">
              <img src="/logo-horizontal.svg" alt="Pockiva" />
            </a>
            <nav className="ld-nav" aria-label="Site navigation">
              <a href="#top" aria-current="page">Home</a>
              <a href="#how">How it works</a>
              <a href="#plan">Planning</a>
              <Link to="/vision">Our vision</Link>
              <a href="#pricing">Pricing</a>
            </nav>
            <button className="ld-btn-ghost ld-signin-btn" onClick={() => navigate('/welcome?signin=1')}>Sign in</button>
            <button className="ld-hamburger" onClick={() => setMenuOpen(o => !o)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}>
              {menuOpen ? '✕' : '☰'}
            </button>
          </div>
          {menuOpen && (
            <div className="ld-mobile-menu" id="ld-mobile-menu" onClick={() => setMenuOpen(false)}>
              <a href="#top" aria-current="page">Home</a>
              <a href="#how">How it works</a>
              <a href="#plan">Planning</a>
              <Link to="/vision">Our vision</Link>
              <a href="#pricing">Pricing</a>
              <button className="ld-btn-ghost" onClick={() => navigate('/welcome?signin=1')}>Sign in</button>
            </div>
          )}
        </header>

        {/* ── Hero ── */}
        <section className="ld-hero" id="top">
          <div className="ld-hero-inner">
            <div className="ld-hero-copy">
              <span className="ld-eyebrow"><Sparkles size={15} aria-hidden="true" /> THE MOMENT WE ALL KNOW</span>
              <h1 className="ld-headline">Payday felt like yesterday.<br /><span className="ld-hero-question">Where did it all go?</span></h1>
              <p className="ld-subhead">
                Rent, matatu fare, groceries, airtime, family, a little something for yourself. Money rarely disappears in one big purchase; it slips away in the everyday.
              </p>
              <p className="ld-hero-support">Give your income a plan, keep everyday spending in view, and make room for what matters to you.</p>
              <div className="ld-ctas">
                <button className="ld-btn-primary" onClick={() => navigate('/welcome')}>Get started, 7 days free <ArrowRight size={17} aria-hidden="true" /></button>
                <button className="ld-btn-ghost" onClick={() => setVideoOpen(true)}><Play size={16} aria-hidden="true" /> Watch the 90-second demo</button>
              </div>
              <p className="ld-hero-note"><ShieldCheck size={16} aria-hidden="true" /> Your money stays in your accounts. Pockiva helps you plan it.</p>
            </div>

            {/* Phone mockup */}
            <div className="lp-phone" role="group" aria-label="Pockiva mobile app preview">
              <div className="lp-status">
                <span>{clock}</span>
                <div className="lp-status-icons" aria-hidden="true">
                  <span className="lp-dot" /><span className="lp-dot" /><span className="lp-dot" />
                  <span className="lp-battery"><span className="lp-battery-fill" /></span>
                </div>
              </div>
              <div className="lp-content" role="region" aria-label="Home screen preview, scroll for recent activity" tabIndex={0}>
                <div className="lp-greeting">
                  <div>
                    <span className="lp-greeting-sub">Good morning</span>
                    <span className="lp-greeting-name">Hello, Amina</span>
                  </div>
                  <div className="lp-avatar">A</div>
                </div>
                <div className="lp-balance-card">
                  <span className="lp-balance-label">BANK BALANCE</span>
                  <strong className="lp-balance-amount">KES 50,000</strong>
                  <div className="lp-balance-tiles">
                    <div className="lp-tile"><small>Unallocated</small><b>KES 0</b></div>
                    <div className="lp-tile"><small>Savings</small><b>KES 15,000</b></div>
                    <div className="lp-tile"><small>Owed</small><b>KES 0</b></div>
                  </div>
                </div>
                <div className="lp-cheer">Little by little fills the measure.</div>
                <div className="lp-section-row">
                  <span className="lp-section-title">Needs attention</span>
                  <span className="lp-section-link">See all</span>
                </div>
                <div className="lp-attention-card">
                  <div className="lp-attention-icon lp-icon-alert"><AlertCircle size={14} strokeWidth={2} /></div>
                  <div className="lp-attention-body"><b>School fees</b><small>Due this month</small></div>
                  <strong>5,000</strong>
                </div>
                <div className="lp-attention-card">
                  <div className="lp-attention-icon lp-icon-goal"><GraduationCap size={14} strokeWidth={2} /></div>
                  <div className="lp-attention-body"><b>Emergency fund</b><small>Keep building steadily</small></div>
                  <strong>2,000</strong>
                </div>
                <div className="lp-section-row">
                  <span className="lp-section-title">My envelopes</span>
                  <span className="lp-section-link">Open</span>
                </div>
                <div className="lp-envelope-strip">
                  <div className="lp-env-card" style={{ borderTopColor: '#176B45' }}>
                    <div className="lp-env-icon" style={{ background: '#E8F2EA', color: '#176B45' }}><Home size={13} strokeWidth={2} /></div>
                    <strong className="lp-env-amount">15,000</strong>
                  </div>
                  <div className="lp-env-card" style={{ borderTopColor: '#16833B' }}>
                    <div className="lp-env-icon" style={{ background: '#E2F1E6', color: '#16833B' }}><ShoppingCart size={13} strokeWidth={2} /></div>
                    <strong className="lp-env-amount">12,000</strong>
                  </div>
                  <div className="lp-env-card" style={{ borderTopColor: '#D97706' }}>
                    <div className="lp-env-icon" style={{ background: '#FBE8DC', color: '#D97706' }}><Bus size={13} strokeWidth={2} /></div>
                    <strong className="lp-env-amount">8,000</strong>
                  </div>
                </div>
                <div className="lp-section-row">
                  <span className="lp-section-title">Recent activity</span>
                  <span className="lp-section-link">See all</span>
                </div>
                <div className="lp-activity-card">
                  <div className="lp-activity-icon lp-activity-food"><ShoppingCart size={13} strokeWidth={2} /></div>
                  <div className="lp-activity-body"><b>Market groceries</b><small>Food · Today</small></div>
                  <strong>-KES 1,350</strong>
                </div>
                <div className="lp-activity-card">
                  <div className="lp-activity-icon lp-activity-travel"><Bus size={13} strokeWidth={2} /></div>
                  <div className="lp-activity-body"><b>Matatu fare</b><small>Transport · Today</small></div>
                  <strong>-KES 250</strong>
                </div>
                <div className="lp-activity-card">
                  <div className="lp-activity-icon lp-activity-airtime"><Wallet size={13} strokeWidth={2} /></div>
                  <div className="lp-activity-body"><b>Airtime</b><small>Personal · Yesterday</small></div>
                  <strong>-KES 300</strong>
                </div>
              </div>
              <div className="lp-nav" aria-hidden="true">
                <div className="lp-nav-item lp-nav-active"><Home size={14} strokeWidth={2} /><span>Home</span></div>
                <div className="lp-nav-item"><Layers size={14} strokeWidth={2} /><span>Envelopes</span></div>
                <div className="lp-nav-plus"><Plus size={16} strokeWidth={2.5} /></div>
                <div className="lp-nav-item"><Wallet size={14} strokeWidth={2} /><span>Money</span></div>
                <div className="lp-nav-item"><MoreHorizontal size={14} strokeWidth={2} /><span>More</span></div>
              </div>
            </div>
          </div>
        </section>

        <section className="ld-proof" aria-label="Pockiva at a glance">
          <div className="ld-proof-inner">
            <span><Wallet size={19} aria-hidden="true" /><b>Plan before you spend</b></span>
            <span><Layers size={19} aria-hidden="true" /><b>Flexible digital envelopes</b></span>
            <span><PiggyBank size={19} aria-hidden="true" /><b>Make room for saving</b></span>
            <span><ShieldCheck size={19} aria-hidden="true" /><b>Your money remains yours</b></span>
          </div>
        </section>

        <section className="ld-why ld-story" id="why">
          <div className="ld-section-inner ld-reveal">
            <figure className="ld-story-photo">
              <img src="/images/landing-payday.jpg" alt="A woman considers rent, fuel, groceries, school fees and savings while planning her money." loading="lazy" decoding="async" width="768" height="768" />
              <figcaption>Everyday costs, all part of the picture.</figcaption>
            </figure>
            <div className="ld-story-copy">
              <span className="ld-eyebrow">A LITTLE MORE CLARITY, EVERY PAYDAY</span>
              <h2>Every shilling has a place.</h2>
              <p>Build a plan around real life, from the bills due now to the goals you are growing toward.</p>
              <p>Pockiva is a financial-planning layer, not a bank or wallet. It helps you decide what your money is for; your funds remain with the financial institutions that hold them.</p>
              <a className="ld-story-link" href="#how">See how the plan works <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
        </section>

        {/* ── How it works ── */}
        <section className="ld-how" id="how">
          <div className="ld-how-inner ld-reveal">
            <div className="ld-section-heading ld-section-heading--left">
              <span className="ld-eyebrow">A SIMPLE FIRST STEP</span>
              <h2>From payday to a plan you can follow.</h2>
              <p>Start with the money you have today. You stay in control of every allocation.</p>
            </div>
            <div className="ld-how-promise">
              <ShieldCheck size={23} aria-hidden="true" />
              <div><strong>Your money stays in your accounts. Pockiva helps you plan it.</strong><span>Digital envelopes are virtual allocations—not separate accounts or money held by Pockiva.</span></div>
            </div>
            <div className="ld-steps">
              {[
                { n: '01', title: 'Bring in your income', desc: 'Add the income you receive, whether it is a salary, business income or a side hustle.' },
                { n: '02', title: 'Set up your envelopes', desc: 'Choose what matters — rent, food, transport, school fees, savings and more.' },
                { n: '03', title: 'Track and adjust', desc: 'Record a spend, see the envelope update, and make changes when life does.' },
              ].map(s => (
                <div key={s.n} className="ld-step-card ld-reveal">
                  <span className="ld-step-num">{s.n}</span>
                  <span className="ld-step-rule" aria-hidden="true" />
                  <strong className="ld-step-title">{s.title}</strong>
                  <p className="ld-step-desc">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="ld-plan" id="plan">
          <div className="ld-plan-inner ld-reveal">
            <div className="ld-plan-copy">
              <span className="ld-eyebrow ld-eyebrow--light">A PLAN FOR REAL LIFE</span>
              <h2>Spending today.<br />Saving for tomorrow.</h2>
              <p>One plan can hold all of it. Set aside money for the month you are in, while keeping the bigger things you are working towards in view.</p>
              <ul className="ld-check-list">
                <li><Check size={17} aria-hidden="true" /> Everyday spending and regular bills</li>
                <li><Check size={17} aria-hidden="true" /> Savings and personal goals</li>
                <li><Check size={17} aria-hidden="true" /> Family commitments and future plans</li>
              </ul>
              <button className="ld-btn-light" onClick={() => navigate('/welcome')}>Start with KSh 50,000 <ArrowRight size={17} aria-hidden="true" /></button>
            </div>
            <div className="ld-allocation-card" aria-label="Example monthly budget allocation">
              <div className="ld-allocation-top">
                <div><span>ILLUSTRATIVE MONTHLY INCOME</span><strong>KSh 50,000</strong></div>
                <span className="ld-allocation-badge">KSh 2,000 flexible</span>
              </div>
              <div className="ld-allocation-row"><span><i className="ld-allocation-dot ld-dot--blue" />Rent</span><b>KSh 15,000</b></div>
              <div className="ld-allocation-row"><span><i className="ld-allocation-dot ld-dot--green" />Food &amp; groceries</span><b>KSh 8,000</b></div>
              <div className="ld-allocation-row"><span><i className="ld-allocation-dot ld-dot--coral" />Transport &amp; fuel</span><b>KSh 6,000</b></div>
              <div className="ld-allocation-row"><span><i className="ld-allocation-dot ld-dot--violet" />Family support</span><b>KSh 5,000</b></div>
              <div className="ld-allocation-row"><span><i className="ld-allocation-dot ld-dot--gold" />Savings</span><b>KSh 10,000</b></div>
              <div className="ld-allocation-row"><span><i className="ld-allocation-dot ld-dot--green" />Personal spending</span><b>KSh 4,000</b></div>
              <div className="ld-allocation-total"><span>Allocated · Unallocated</span><b>KSh 48,000 · 2,000</b></div>
              <p>Illustration only. Envelopes are virtual allocations, not separate bank accounts.</p>
            </div>
          </div>
        </section>

        <section className="ld-people ld-life" id="goals">
          <div className="ld-section-inner ld-life-inner ld-reveal">
            <div className="ld-life-copy">
              <span className="ld-eyebrow">SPENDING WITH A REASON TO SAVE</span>
              <h2>For the home you're building.<br /><span>And the work you're growing.</span></h2>
              <p>Give everyday spending a plan, then make steady room for the bigger things: a home, education, a business or a safety net.</p>
              <div className="ld-goal-tags" aria-label="Example savings goals">
                <span>Home</span><span>Education</span><span>Emergency fund</span><span>Business</span>
              </div>
              <p className="ld-life-note">Track goal progress alongside your spending. Shared goals, reminders and automatic contributions can grow through supported partners—with your permission. Pockiva does not hold your savings.</p>
              <Link className="ld-story-link" to="/vision">Our Vision <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <div className="ld-goal-collage">
              <img src="/images/landing-goals.jpg" alt="Two overlapping photos show a couple planning their home finances and a shopkeeper accepting a digital payment, with the message: one plan, over time." loading="lazy" decoding="async" width="1152" height="768" />
            </div>
          </div>
        </section>

        <section className="ld-future" id="future">
          <div className="ld-section-inner ld-reveal ld-roadmap-inner">
            <div className="ld-section-heading">
              <span className="ld-eyebrow">BUILT IN LAYERS, NOT BOLTED ON LATER</span>
              <h2>A roadmap from personal planning to trusted connections.</h2>
              <p>Start with a clearer plan for everyday money, then keep building toward personal goals and a future with more useful financial tools.</p>
            </div>
            <div className="ld-roadmap">
              <svg className="ld-road-svg ld-road-svg--desktop" viewBox="0 0 1000 800" preserveAspectRatio="none" aria-hidden="true">
                <path className="ld-road-shadow" pathLength="1000" d="M 390 72 C 610 75 650 210 560 235 C 450 260 330 330 390 420 C 470 510 680 525 595 620 C 520 700 420 710 520 720" />
                <path className="ld-road-edge" pathLength="1000" d="M 390 72 C 610 75 650 210 560 235 C 450 260 330 330 390 420 C 470 510 680 525 595 620 C 520 700 420 710 520 720" />
                <path className="ld-road-surface" pathLength="1000" d="M 390 72 C 610 75 650 210 560 235 C 450 260 330 330 390 420 C 470 510 680 525 595 620 C 520 700 420 710 520 720" />
                <path className="ld-road-center" pathLength="1000" d="M 390 72 C 610 75 650 210 560 235 C 450 260 330 330 390 420 C 470 510 680 525 595 620 C 520 700 420 710 520 720" />
              </svg>
              <svg className="ld-road-svg ld-road-svg--mobile" viewBox="0 0 80 900" preserveAspectRatio="none" aria-hidden="true">
                <path className="ld-road-shadow" pathLength="1000" d="M 40 110 C 68 165 22 265 40 330 S 22 490 40 550 S 22 710 40 770" />
                <path className="ld-road-edge" pathLength="1000" d="M 40 110 C 68 165 22 265 40 330 S 22 490 40 550 S 22 710 40 770" />
                <path className="ld-road-surface" pathLength="1000" d="M 40 110 C 68 165 22 265 40 330 S 22 490 40 550 S 22 710 40 770" />
                <path className="ld-road-center" pathLength="1000" d="M 40 110 C 68 165 22 265 40 330 S 22 490 40 550 S 22 710 40 770" />
              </svg>
              <ol className="ld-roadmap-steps" aria-label="Pockiva's journey">
                {ROADMAP.map(step => {
                  const Icon = step.icon
                  return (
                    <li key={step.number} className={`ld-road-step ld-road-step--${step.number}`}>
                      <span className={`ld-road-marker${step.available ? ' ld-road-marker--available' : ''}`} aria-hidden="true">{step.number}</span>
                      <article className={`ld-road-panel${step.available ? ' ld-road-panel--available' : ''}`}>
                        <span className={`ld-road-status${step.available ? ' ld-road-status--available' : ''}`}>
                          {step.status}
                        </span>
                        <h3><Icon size={19} aria-hidden="true" />{step.title}</h3>
                        <p>{step.description}</p>
                        <span className="ld-road-caption">{step.caption}</span>
                      </article>
                    </li>
                  )
                })}
              </ol>
            </div>
          </div>
        </section>

        {/* ── Privacy and trust ── */}
        <section className="ld-privacy" id="privacy">
          <div className="ld-privacy-inner ld-reveal">
            <div className="ld-privacy-left">
              <span className="ld-eyebrow">BUILT ON TRUST</span>
              <h2 className="ld-privacy-h2">A planning tool, not another place your money has to go.</h2>
              <p className="ld-privacy-p">
                Pockiva helps you decide what your money is for. Your envelopes organise the plan, while your actual money stays in the financial accounts you already use.
              </p>
            </div>
            <div className="ld-trust-grid">
              <div className="ld-trust-card"><ShieldCheck size={19} aria-hidden="true" /><span><b>Private by design</b><small>Your financial plan is personal.</small></span></div>
              <div className="ld-trust-card"><Wallet size={19} aria-hidden="true" /><span><b>You stay in control</b><small>Record and adjust your plan yourself.</small></span></div>
              <div className="ld-trust-card"><Landmark size={19} aria-hidden="true" /><span><b>No money held here</b><small>Pockiva is not a bank or wallet.</small></span></div>
              <div className="ld-trust-card"><Target size={19} aria-hidden="true" /><span><b>Goals meet everyday life</b><small>Make saving part of your plan.</small></span></div>
            </div>
          </div>
        </section>

        {/* ── Pricing and CTA ── */}
        <section className="ld-pricing" id="pricing">
          <div className="ld-pricing-inner ld-reveal">
            <span className="ld-eyebrow">PLANS FOR EVERY STAGE</span>
            <h2 className="ld-pricing-h2">More clarity at every stage.</h2>
            <p className="ld-pricing-p">Start with everyday planning, then make more room for the goals and possibilities ahead.</p>
            <div className="ld-pricing-grid">
              <article className="ld-price-card">
                <span className="ld-price-tier">POCKIVA STARTER</span>
                <h3>Organise your everyday</h3>
                <p className="ld-price-amount"><strong>KSh 199</strong><span>/ month</span></p>
                <p className="ld-price-desc">For building a clear, practical plan for your money.</p>
                <ul>
                  <li><Check size={15} aria-hidden="true" /> Income and digital envelopes</li>
                  <li><Check size={15} aria-hidden="true" /> Manual expense tracking</li>
                  <li><Check size={15} aria-hidden="true" /> Everyday budget summaries</li>
                </ul>
                <button className="ld-price-action" onClick={() => navigate('/welcome')}>Get started <ArrowRight size={15} aria-hidden="true" /></button>
              </article>
              <article className="ld-price-card ld-price-card--featured">
                <span className="ld-price-tier">POCKIVA CONNECT</span>
                <h3>Plan a little further</h3>
                <p className="ld-price-amount"><strong>KSh 499</strong><span>/ month</span></p>
                <p className="ld-price-desc">For turning long-term goals and everyday transactions into a clearer plan.</p>
                <ul>
                  <li><Check size={15} aria-hidden="true" /> Everything in Starter</li>
                  <li><Check size={15} aria-hidden="true" /> Savings goals and progress</li>
                  <li><Check size={15} aria-hidden="true" /> Advanced reports and reminders</li>
                  <li><Check size={15} aria-hidden="true" /> With your consent, connect a supported bank, SACCO, or M-Pesa account</li>
                  <li><Check size={15} aria-hidden="true" /> Match supported transactions to envelopes and keep your plan current</li>
                </ul>
                <button className="ld-price-action" disabled>Upgrade</button>
              </article>
              <article className="ld-price-card">
                <span className="ld-price-tier">POCKIVA EMBEDDED</span>
                <h3>A little more Pockiva, right where you need it.</h3>
                <p className="ld-price-desc">A fresh way to keep your plans close, thoughtfully made to fit into everyday life.</p>
                <ul>
                  <li><Check size={15} aria-hidden="true" /> A familiar, seamless experience</li>
                  <li><Check size={15} aria-hidden="true" /> Your plans, closer to everyday life</li>
                  <li><Check size={15} aria-hidden="true" /> Made to feel right at home</li>
                </ul>
                <span className="ld-price-future">On the horizon</span>
              </article>
            </div>
            <p className="ld-pricing-p ld-pricing-followup">Want to see how the planning experience works?</p>
            <div className="ld-pricing-actions">
              <button className="ld-btn-primary" onClick={() => navigate('/welcome')}>Get started, 7 days free <ArrowRight size={17} aria-hidden="true" /></button>
              <button className="ld-btn-ghost" onClick={() => setVideoOpen(true)}><Play size={16} aria-hidden="true" /> Watch the 90-second demo</button>
            </div>
            <small className="ld-pricing-note">No bank connection needed to start planning.</small>
          </div>
        </section>

        {/* ── Footer ── */}
        <footer className="ld-footer">
          <div className="ld-footer-inner">
            <div className="ld-footer-main">
              <div className="ld-footer-about">
                <a className="ld-footer-brand" href="/" aria-label="Pockiva home"><img src="/logo-reversed.svg" alt="Pockiva" /></a>
                <p>Every shilling has a place.<br />A financial plan for real life.</p>
                <span className="ld-footer-product">A Skydevs Africa product</span>
              </div>
              <div className="ld-footer-links">
                <div><b>Explore</b><a href="#how">How it works</a><a href="#plan">Spending &amp; saving</a><Link to="/vision">Our vision</Link></div>
                <div><b>Your account</b><a href="/welcome">Get started</a><a href="/welcome?signin=1">Sign in</a><a href="/demo">Explore the demo</a></div>
                <div><b>Good to know</b><a href="#privacy">Privacy &amp; trust</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/contact">Contact</a></div>
              </div>
            </div>
            <div className="ld-footer-bottom">
              <span>© {CURRENT_YEAR} Pockiva · Built with care in Kenya</span>
              <span>Plan your money. Keep your choices.</span>
            </div>
          </div>
        </footer>

      </div>
      {videoOpen && (
        <ExplainerVideoDialog
          src={import.meta.env.VITE_EXPLAINER_VIDEO_URL}
          onClose={() => setVideoOpen(false)}
          onExploreDemo={() => navigate('/demo')}
          onGetStarted={() => navigate('/welcome')}
        />
      )}
    </div>
  )
}
