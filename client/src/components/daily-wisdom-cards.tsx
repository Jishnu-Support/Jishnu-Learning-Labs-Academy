import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getDailyQuote } from '../data/quotes.js';
import { getDailyThirukural, getThirukuralLines } from '../data/thirukurals.js';

const slideCount = 2;

export function DailyWisdomCards() {
  const quote = getDailyQuote();
  const thirukural = getDailyThirukural();
  const [firstLine, secondLine] = getThirukuralLines(thirukural.kural);
  const [activeSlide, setActiveSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [timerReset, setTimerReset] = useState(0);

  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!preference) return;
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener?.('change', updatePreference);
    return () => preference.removeEventListener?.('change', updatePreference);
  }, []);

  useEffect(() => {
    if (paused || reducedMotion) return;
    const interval = window.setInterval(() => {
      setActiveSlide((current) => (current + 1) % slideCount);
    }, 6000);
    return () => window.clearInterval(interval);
  }, [activeSlide, paused, reducedMotion, timerReset]);

  const showSlide = (slide: number) => {
    setActiveSlide((slide + slideCount) % slideCount);
    setTimerReset((current) => current + 1);
  };

  return <section
    className="daily-wisdom-carousel"
    aria-label="Daily inspiration"
    onPointerEnter={() => setPaused(true)}
    onPointerLeave={() => setPaused(false)}
    onTouchStart={() => setPaused(true)}
    onTouchEnd={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
    }}
  >
    <article className={`daily-wisdom-card card daily-wisdom-slide${activeSlide === 0 ? ' daily-quote-card' : ' daily-kural-card'}`} aria-live="polite">
      {activeSlide === 0
        ? <blockquote className="daily-wisdom-slide-content">
          <p className="eyebrow">Motivation Quote of the Day</p>
          <p className="daily-quote-text">“{quote.text}”</p>
          <cite className="daily-quote-author">{quote.author}</cite>
        </blockquote>
        : <div className="daily-wisdom-slide-content">
          <img className="thiruvalluvar-sticker" src="/images/thiruvalluvar.png" alt="Thiruvalluvar அறிவு sticker" />
          <p className="eyebrow">Thirukural of the Day</p>
          <p className="daily-kural-text" lang="ta" dir="ltr">
            <span className="daily-kural-line">{firstLine}</span>
            <span className="daily-kural-line">{secondLine}</span>
          </p>
          <p className="daily-kural-number">Thirukural #{thirukural.number}</p>
          <p className="daily-kural-meaning">{thirukural.meaning}</p>
        </div>}
      <button className="daily-wisdom-arrow previous" type="button" aria-label="Previous daily inspiration" onClick={() => showSlide(activeSlide - 1)}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button className="daily-wisdom-arrow next" type="button" aria-label="Next daily inspiration" onClick={() => showSlide(activeSlide + 1)}>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </article>
    <div className="daily-wisdom-dots" role="group" aria-label="Choose daily inspiration">
      {[0, 1].map((slide) => <button
        key={slide}
        type="button"
        className={`daily-wisdom-dot${slide === activeSlide ? ' active' : ''}`}
        aria-label={slide === 0 ? 'Show motivation quote' : 'Show Thirukural'}
        aria-pressed={slide === activeSlide}
        onClick={() => showSlide(slide)}
      />)}
    </div>
  </section>;
}
