import { Logo } from '../components/Logo';
import { Icon } from '../components/Icons';
import { Link } from '../lib/router';

export function Privacy() {
  return (
    <div className="legal">
      <header className="landing-nav">
        <Link to="/" className="landing-nav__brand" ariaLabel="SokeriCycle home">
          <Logo size={28} />
        </Link>
        <nav className="landing-nav__links" aria-label="Primary">
          <Link to="/">Overview</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/app" className="btn btn--primary btn--sm">
            Open app
          </Link>
        </nav>
      </header>

      <main className="legal__body">
        <span className="eyebrow eyebrow--accent">Privacy architecture</span>
        <h1>Your reproductive data stays in your browser.</h1>
        <p className="legal__lede">
          SokeriCycle has no backend, no account system, no analytics and no sync. The application is a static
          bundle of HTML, CSS and JavaScript. When you open it, nothing about your cycle is sent anywhere.
        </p>

        <section>
          <h2>What is stored</h2>
          <p>
            Cycle start dates, CGM readings, insulin doses, your profile and your preferences are stored in
            IndexedDB under the origin that served this page. Passphrases are never stored in plaintext or
            transmitted. A random salt and a small encrypted verifier are stored so the app can tell a correct
            passphrase from an incorrect one.
          </p>
          <p>
            If you choose the experimental passkey quick unlock, the passphrase is also stored sealed under a key
            derived from a device passkey. That binding is optional, listed in Settings, and can be removed; the
            vault key itself stays non-extractable either way.
          </p>
        </section>

        <section>
          <h2>How it is encrypted</h2>
          <ul className="legal__list">
            <li><strong>PBKDF2-SHA256</strong> derives a 256-bit key from your passphrase with 310,000 iterations and a 128-bit random salt.</li>
            <li><strong>AES-256-GCM</strong> encrypts every record independently with a fresh 96-bit IV.</li>
            <li><strong>Glucose history</strong> is chunked by week, so a single record can be rewritten without leaving stale ciphertext behind.</li>
            <li><strong>The key</strong> lives only in memory, is non-extractable, and is discarded when the vault locks.</li>
          </ul>
        </section>

        <section>
          <h2>What leaves this device</h2>
          <p>
            Only what you explicitly export: the CSV sample, a printable clinician report, an .ics calendar file,
            a plain JSON backup, an encrypted <code>.sokericycle</code> transfer file, or a FHIR R4 handoff
            bundle. Each of those actions is started by you and writes a local file; the encrypted transfer file
            is sealed with its own passphrase. There is no automatic upload, background request, error report or
            usage metric.
          </p>
          <p>
            The page loads its fonts from Google Fonts. That request reveals that a browser loaded this site,
            but never reveals cycle, glucose or insulin data. If you prefer no external requests at all, use the
            built-in system font stack by blocking the font request; the interface remains fully usable.
          </p>
        </section>

        <section>
          <h2>Threat model</h2>
          <p>
            Encryption protects stored records if someone reads the browser profile files without knowing the
            passphrase. It does not protect against malware running in the same browser, a compromised device,
            a malicious extension with page access, or someone who knows the passphrase. When the vault is
            unlocked, the decrypted data is in page memory by necessity.
          </p>
        </section>

        <section>
          <h2>Verify the claim</h2>
          <p>
            Open your browser's developer tools, switch to the Network panel, unlock the vault and use the app.
            You will see no requests carrying glucose, insulin or cycle data. The source is public on GitHub, so
            the claim can be audited instead of trusted.
          </p>
        </section>

        <section>
          <h2>Not a medical device</h2>
          <p>
            SokeriCycle is an educational correlation tool. Findings are associations, not dosing advice.
            Always confirm therapy changes with your diabetes care team.
          </p>
        </section>

        <div className="legal__actions">
          <Link to="/app" className="btn btn--primary">
            Open the encrypted app
          </Link>
          <Link to="/" className="btn btn--ghost">
            Back to overview
          </Link>
        </div>
      </main>

      <footer className="landing-footer landing-footer--compact">
        <div className="landing-footer__bottom">
          <span>© {new Date().getFullYear()} SokeriCycle. Local-first by design.</span>
          <a href="https://github.com/ErdalBirinci/SokeriCycle" target="_blank" rel="noreferrer">
            <Icon name="arrow" size={14} /> GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
