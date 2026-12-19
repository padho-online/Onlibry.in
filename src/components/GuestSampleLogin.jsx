import { Link, useLocation } from 'react-router-dom';

const labels = { book: 'book', pdf: 'PDF', mock: 'mock test', quiz: 'quiz' };

export default function GuestSampleLogin({ kind }) {
  const { pathname, search, hash } = useLocation();
  const from = { pathname: pathname + search + hash };
  return <section className="mx-auto max-w-lg px-5 py-12 text-center">
    <h1 className="mb-3 text-xl font-semibold">Sign in to continue</h1>
    <p className="mb-5">You have used your one guest {labels[kind]}.</p>
    <Link className="inline-block rounded-lg bg-green-700 px-5 py-2 text-white" to="/login" state={{ from }}>
      Sign in
    </Link>
  </section>;
}
