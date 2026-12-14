import { Cover } from '../components/Cover';
import { Icon } from '../components/Icon';
import { PASS_NAME } from '../config';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatRp } from '../lib/format';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';

interface Summary {
  publishedNotes: number;
  verifiedResources: number;
  courses: number;
  subscriptionPrice: number;
  subscriptionDays: number;
  paymentsEnabled: boolean;
}

const SAMPLE_COVERS = [
  { title: 'Data Structures', courseCode: 'COMP6048', courseName: 'Data Structures', palette: 0, motif: 'programming' as const },
  { title: 'Calculus', courseCode: 'MATH6031', courseName: 'Calculus', palette: 3, motif: 'math' as const },
  { title: 'Database Technology', courseCode: 'COMP6799', courseName: 'Database Technology', palette: 1, motif: 'database' as const },
];

/** Public landing page. Every number shown comes from the live database. */
export function Home() {
  const { me } = useAuth();
  const summary = useQuery('summary', () => api.get<Summary>('/catalog/summary'));
  const s = summary.data;

  return (
    <main id="main" tabIndex={-1}>
      <section className="border-b-2 border-ink bg-paper">
        <div className="container-page grid items-center gap-10 py-14 md:grid-cols-[1.15fr_1fr] md:py-20">
          <div>
            <p className="eyebrow mb-3">Study notes marketplace · BINUS pilot</p>
            <h1 className="text-4xl font-extrabold leading-[1.05] sm:text-5xl lg:text-6xl">
              Your campus knowledge, <span className="underline decoration-coral decoration-[6px] underline-offset-8">all in one place</span>.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-70">
              Original notes written by students, reviewed before they go live, plus free open textbooks and courses from OpenStax, MIT OpenCourseWare and Harvard CS50, organised by your courses.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {me ? (
                <Link to={me.emailVerified ? '/dashboard' : '/verify-email'} className="btn btn-primary btn-lg">
                  Go to my dashboard <Icon name="arrowRight" size={18} />
                </Link>
              ) : (
                <>
                  <Link to="/register" className="btn btn-primary btn-lg">
                    Create a free account <Icon name="arrowRight" size={18} />
                  </Link>
                  <Link to="/login" className="btn btn-outline btn-lg">
                    Log in
                  </Link>
                </>
              )}
            </div>
            {s && (
              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4">
                {[
                  ['Published notes', s.publishedNotes],
                  ['Open resources', s.verifiedResources],
                  ['Courses', s.courses],
                ].map(([k, v]) => (
                  <div key={k as string}>
                    <dt className="eyebrow">{k}</dt>
                    <dd className="mt-1 font-display text-3xl font-extrabold">{v as number}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="relative mx-auto flex w-full max-w-sm items-end justify-center gap-3" aria-hidden="true">
            {SAMPLE_COVERS.map((c, i) => (
              <div key={c.courseCode} className={`w-1/3 ${i === 1 ? '-translate-y-6 rotate-2' : i === 0 ? '-rotate-3' : 'rotate-1'}`} style={{ filter: 'drop-shadow(6px 8px 0 rgba(33,28,69,.2))' }}>
                <Cover note={c} mini />
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container-page py-16">
        <h2 className="text-3xl font-extrabold">How it works</h2>
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            ['Verify your account', 'Sign up with your university, faculty and major, then confirm your email.', 'user'],
            ['Find what your course needs', 'Search by course code, subject or topic. Preview notes before you open them.', 'search'],
            ['Share what you wrote', 'Upload your own PDF, DOCX or PPTX notes. Our team reviews them before they go live.', 'upload'],
          ].map(([t, d, icon], i) => (
            <li key={t} className="card p-5">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-lg border-2 border-ink bg-coral">
                <Icon name={icon} size={20} />
              </span>
              <h3 className="mt-4 text-lg font-bold">
                {i + 1}. {t}
              </h3>
              <p className="mt-1 text-[14px] leading-relaxed text-ink-70">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y-2 border-ink bg-paper-2">
        <div className="container-page grid gap-8 py-14 md:grid-cols-2">
          <div>
            <h2 className="text-3xl font-extrabold">Free and premium, clearly labelled</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-ink-70">
              Free notes and every open resource cost nothing. Premium notes can be bought one at a time, or unlocked together with the {PASS_NAME}. Payments run through Duitku; access is granted only after the payment is confirmed.
            </p>
          </div>
          <div className="card p-6">
            <p className="eyebrow">{PASS_NAME}</p>
            <p className="mt-2 font-display text-4xl font-extrabold">
              {s ? formatRp(s.subscriptionPrice) : '…'}
              <span className="text-base font-bold text-ink-70"> / {s?.subscriptionDays ?? 30} days</span>
            </p>
            <ul className="mt-4 space-y-2 text-[14px]">
              {['Read and download every premium note while active', 'No auto-renew: you choose when to renew', 'Creators earn from every premium sale'].map((x) => (
                <li key={x} className="flex gap-2">
                  <Icon name="check" size={18} className="shrink-0 text-mint-dark" /> {x}
                </li>
              ))}
            </ul>
            {s && !s.paymentsEnabled && <p className="mt-4 text-xs text-ink-70">Payments are being set up and are not available yet.</p>}
          </div>
        </div>
      </section>
    </main>
  );
}
