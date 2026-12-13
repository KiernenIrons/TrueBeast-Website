import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle, Send, Star } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { GlassCard } from '@/components/shared/GlassCard';
import SupportTabs from '@/components/support/SupportTabs';
import { StarInput, StarRow } from '@/components/reviews/Stars';
import { FirebaseDB, type Review } from '@/lib/firebase';
import { track } from '@/lib/analytics';

// /reviews, under Tech Support: the review form first, then every approved
// review (Admin → Reviews approves them). Ratings go from 0 to 5 in halves.

const MAX_CHARS = 500;
const INPUT =
  'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500/50';

function ReviewForm() {
  const [name, setName] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (rating === null) { setError('Pick a star rating first (0 is fine too).'); return; }
    setSubmitting(true);
    setError('');
    try {
      await FirebaseDB.saveReview({
        id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: name.trim(),
        rating,
        text: text.trim(),
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      track('review_submit', { value: rating });
      setSubmitted(true);
    } catch (err) {
      console.error('Failed to submit review:', err);
      setError("Your review didn't send. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <GlassCard strong className="rounded-3xl p-8 sm:p-10 text-center space-y-4">
        <CheckCircle className="w-14 h-14 text-green-400 mx-auto" />
        <h2 className="text-2xl font-bold text-white">Thanks for your review!</h2>
        <p className="text-gray-400">It'll show up below once it's approved.</p>
        <button
          type="button"
          onClick={() => { setName(''); setRating(null); setText(''); setSubmitted(false); }}
          className="btn-secondary rounded-xl"
        >
          Write another
        </button>
      </GlassCard>
    );
  }

  return (
    <GlassCard strong className="rounded-3xl p-6 sm:p-10">
      <form onSubmit={handleSubmit} className="space-y-6">
        <h2 className="text-2xl font-bold font-display text-white">Write a review</h2>

        <div className="flex flex-col gap-2">
          <label htmlFor="rv-name" className="text-sm font-medium text-gray-300">Name <span className="text-green-400 ml-1">*</span></label>
          <input id="rv-name" className={INPUT} type="text" required maxLength={60} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-gray-300">Rating <span className="text-green-400 ml-1">*</span></span>
          <StarInput value={rating} onChange={(v) => { setRating(v); setError(''); }} />
          <p className="text-xs text-gray-500">Click the left half of a star for a half star.</p>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="rv-text" className="text-sm font-medium text-gray-300">Review <span className="text-green-400 ml-1">*</span></label>
          <textarea id="rv-text" className={`${INPUT} resize-none`} required rows={5} maxLength={MAX_CHARS} placeholder="Share your experience..." value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-gray-500 text-right">{text.length}/{MAX_CHARS}</p>
        </div>

        {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

        <button type="submit" disabled={submitting} className="btn-primary rounded-xl inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
          <Send className="w-4 h-4" />
          {submitting ? 'Sending...' : 'Submit review'}
        </button>
      </form>
    </GlassCard>
  );
}

function ReviewCard({ review }: { review: Review }) {
  const rated = typeof review.rating === 'number';
  const date = new Date(review.createdAt);
  return (
    <div className="glass rounded-2xl p-5 flex flex-col gap-3 break-inside-avoid mb-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-white font-semibold">{review.name}</p>
        {rated && <StarRow value={review.rating as number} size={15} />}
      </div>
      <p className="text-gray-300 text-sm leading-relaxed whitespace-pre-line">{review.text}</p>
      {!isNaN(date.getTime()) && (
        <p className="text-xs text-gray-500">{date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
      )}
    </div>
  );
}

export default function Reviews() {
  const [reviews, setReviews] = useState<Review[] | null>(null);

  useEffect(() => {
    FirebaseDB.getApprovedReviews(500)
      .then(setReviews)
      .catch((err) => { console.warn('reviews:', (err as Error).message); setReviews([]); });
  }, []);

  const rated = (reviews ?? []).filter((r) => typeof r.rating === 'number');
  const avg = rated.length ? rated.reduce((s, r) => s + (r.rating as number), 0) / rated.length : 0;

  return (
    <PageLayout gradientVariant="green" title="Reviews | TrueBeast">
      <section className="py-10 sm:py-16 lg:py-24">
        <div className="max-w-[72rem] mx-auto px-4 sm:px-6 space-y-12">
          <div className="text-center space-y-6">
            <span className="inline-flex items-center gap-2 glass rounded-full px-4 py-1.5 text-sm text-green-400">
              <Star className="w-4 h-4" />
              Free Tech Support
            </span>
            <h1 className="text-4xl sm:text-5xl font-bold font-display text-white">
              <span className="text-gradient">Reviews</span>
            </h1>
            <p className="text-gray-400 max-w-[36rem] mx-auto leading-relaxed">
              Got help, hung out in the Discord or watched a stream? Tell everyone how it went.
            </p>
            <SupportTabs />
          </div>

          <div className="max-w-[48rem] mx-auto">
            <ReviewForm />
          </div>

          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-2xl font-bold font-display text-white">What people say</h2>
                <p className="text-gray-400">{reviews === null ? 'Loading reviews...' : `${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'}`}</p>
              </div>
              {rated.length > 0 && (
                <div className="flex items-center gap-3">
                  <StarRow value={Math.round(avg * 2) / 2} size={20} />
                  <span className="text-white font-bold text-lg tabular-nums">{avg.toFixed(1)}</span>
                  <span className="text-gray-500 text-sm">from {rated.length} {rated.length === 1 ? 'rating' : 'ratings'}</span>
                </div>
              )}
            </div>

            {reviews !== null && reviews.length === 0 ? (
              <GlassCard className="rounded-2xl p-10 text-center text-gray-400">No reviews yet. Be the first!</GlassCard>
            ) : (
              <div className="columns-1 md:columns-2 lg:columns-3 gap-4">
                {(reviews ?? []).map((r) => <ReviewCard key={r.id} review={r} />)}
              </div>
            )}
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
