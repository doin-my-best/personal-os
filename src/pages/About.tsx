import './about.css';
import { PageHeader } from '../components/PageHeader';

export const HELLO_EMAIL = 'hey@gobiondo.dev';
export const HELLO_LINK = `mailto:${HELLO_EMAIL}?subject=${encodeURIComponent('Hello from Doin’ My Best')}`;

/** About: who made this and why, and a way to say hello. */
export function AboutPage() {
  return (
    <div className="page narrow">
      <PageHeader title="About" back={{ to: '/settings', label: 'Settings' }} />

      <section className="section panel about">
        <p className="about-eyebrow">Go, Biondo!</p>
        <p className="about-quote">
          Software should meet people <em>where they are.</em>
        </p>
        <p>I’m Steven Biondo. I’m always noticing how the tools around us could work a little better for the people using them. On nights and weekends, I build the ones I wish existed.</p>
        <p>
          Most productivity apps assume everyone thinks and focuses the same way. Doin’ My Best is for the rest of us: one calm place for your tasks, notes, people, and calendar that keeps working
          on the hard days. It’s gentle about what slipped and makes room to celebrate what got done, because doing your best counts, even when not everything happens.
        </p>
        <p>It started as something I needed. I hope it helps you too.</p>
        <p className="about-sign">Steven</p>
      </section>

      <section className="section panel about-hello">
        <h2 className="h2">Say hello</h2>
        <p className="muted">Questions, ideas, or just want to share how it’s going? I read every note.</p>
        <a className="btn" href={HELLO_LINK}>
          Email {HELLO_EMAIL}
        </a>
      </section>

      <footer className="about-foot muted">
        <p>
          Doin’ My Best is made by{' '}
          <a href="https://gobiondo.dev" target="_blank" rel="noreferrer">
            Go, Biondo!
          </a>
        </p>
        <p>Calm, thoughtful apps for people who do things their own way. Made in Rhode Island.</p>
        <p className="about-legal">
          <a href="/privacy" target="_blank" rel="noopener">
            Privacy Policy
          </a>
          {' · '}
          <a href="/terms" target="_blank" rel="noopener">
            Terms
          </a>
        </p>
      </footer>
    </div>
  );
}
