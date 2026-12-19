import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowRight, Download, Lock } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { HeroSignalStage3D } from '../components/HeroSignalStage3D';
import { RoiCalculator } from '../components/RoiCalculator';
import { TiltCard3D } from '../components/TiltCard3D';
import { getDeadlineUrgency } from '../lib/matchScore';
import type { Lead, UserProfile, UserTier } from '../lib/types';
import { getLeadVocationTags } from '../lib/vocations';

gsap.registerPlugin(ScrollTrigger);

interface LandingPageProps {
  leads: Lead[];
  user: UserProfile | null;
  navigate: (to: string) => void;
  onOpenAuth: () => void;
  onSelectPlan: (tier: UserTier) => void;
  isInstalled: boolean;
  onOpenInstall: () => void;
}

const HERO_IMAGE_PATH = '/src/assets/images/hero_agency_warroom_1797532034974.jpg';

const SALES_CONTRAST = [
  {
    index: '01.',
    oldWay: '12+ hours/week scraping job boards and cold lists',
    newWay: '8-minute morning review of 65+ scored active buyers',
    impact: 'Reclaim a full workday every week for delivery and closing.',
  },
  {
    index: '02.',
    oldWay: 'Sending generic decks that miss hidden RFP criteria',
    newWay: 'Row-by-row Requirement Coverage Matrix PDF in 90 seconds',
    impact: 'Show decision-makers you read every requirement before competitors reply.',
  },
  {
    index: '03.',
    oldWay: 'Getting ignored with pushy templates on Reddit & LinkedIn',
    newWay: 'Channel-native peer replies, DMs, and 3-day follow-ups',
    impact: 'Start warm conversations where agency buyers already asked for help.',
  },
];

const WORKFLOW_STEPS = [
  {
    index: '01.',
    title: 'Curated Multi-Channel Signal Intake',
    description:
      'Formal RFPs, Upwork scopes, Reddit threads, LinkedIn requests, and local business gap audits fed into SignalDesk are parsed into clean structured records and reviewed before publishing—supporting any vocation or region you source.',
  },
  {
    index: '02.',
    title: 'Weighted 100-Point Opportunity Scoring',
    description:
      'Each opportunity is scored across budget clarity (30 pts), urgency and pain signals (30 pts), scope fit (25 pts), and market quality (15 pts). Noise below 65 points never enters the marketplace, and duplicates are rejected automatically.',
  },
  {
    index: '03.',
    title: 'Daily PWA Push & Live Niche Matching',
    description:
      'Install SignalDesk on mobile or desktop and tap your daily 06:00 America/New_York alert to open the Daily Hub—edit your target niches, locations, or budget on the fly and buy your next 10-lead lot in one tap.',
  },
  {
    index: '04.',
    title: '3-Mode Proposal, Email & Outreach Engine',
    description:
      'Generate client-ready white-label PDF proposals with a Requirement Coverage Matrix, direct Email Pitches (Subject + Body + Follow-Up), or channel-native Reddit/LinkedIn/Upwork scripts in under 90 seconds.',
  },
];

const PLANS: Array<{
  tier: UserTier;
  name: string;
  headline: string;
  subhead: string;
  price: string;
  cadence: string;
  limits: string[];
  footnote: string;
  cta: string;
  featured?: boolean;
}> = [
  {
    tier: 'Free',
    name: 'Free Preview',
    headline: 'Preview & Match',
    subhead: 'Explore the feed and see how SignalDesk scores opportunities before you subscribe.',
    price: '$0',
    cadence: 'forever',
    limits: [
      'Browse currently published opportunities in the directory (with identifying fields redacted on locked leads)',
      'View 1 complete free sample lead',
      'Test the interactive ROI calculator',
    ],
    footnote: 'No credit card required.',
    cta: 'Start Free Account',
  },
  {
    tier: 'Solo',
    name: 'Solo Studio',
    headline: 'Marketplace & AI Pitch Studio',
    subhead:
      'Built for independent consultants and specialists pitching leads from the marketplace or their own pipeline.',
    price: '$79',
    cadence: '/ month',
    limits: [
      'Full access to published marketplace leads, Match Scores, and pipeline tracking (Watching, Drafting, Pitched, Won, Pass)',
      'Unlimited Email Pitches and Outreach Scripts',
      'Up to 20 AI Proposal PDFs per month (idempotent per unique proposal; scripts and emails never use PDF allowance)',
    ],
    footnote:
      'Includes workspace & AI generation; dedicated 10-lead packs ($300) are sold separately.',
    cta: 'Choose Solo Studio',
    featured: true,
  },
  {
    tier: 'Agency',
    name: 'Agency Studio (BYOK)',
    headline: 'White-Label Agency & BYOK',
    subhead:
      'Built for agencies and multi-service teams wanting custom branding and their own Gemini API key.',
    price: '$197',
    cadence: '/ month',
    limits: [
      'Everything in Solo Studio',
      'Bring Your Own Key (BYOK) Gemini support for high-volume proposal generation',
      'White-label PDF proposals with your agency name, WebP logo, and saved portfolio/case studies',
    ],
    footnote:
      'Requires your own server-side Gemini API key; dedicated 10-lead packs ($300) are optional add-ons.',
    cta: 'Choose Agency Studio',
  },
];

export function LandingPage({
  leads,
  user,
  navigate,
  onOpenAuth,
  onSelectPlan,
  isInstalled,
  onOpenInstall,
}: LandingPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);

  const sampleLead = leads.find((l) => l.is_free_sample) || leads[0];
  const previewLeads = leads.slice(0, 4);

  useLayoutEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || !pageRef.current) return;

    const ctx = gsap.context(() => {
      // Hero 3D perspective entrance choreography (compositor-only: transform + opacity)
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.from('.hero-kicker', { y: 16, opacity: 0, duration: 0.45 })
        .from(
          '.hero-headline',
          {
            y: 28,
            rotateX: 12,
            opacity: 0,
            transformPerspective: 1100,
            transformOrigin: '50% 100%',
            duration: 0.72,
          },
          '-=0.26'
        )
        .from('.hero-subcopy', { y: 18, opacity: 0, duration: 0.5 }, '-=0.42')
        .from('.hero-roi-callout', { y: 14, opacity: 0, duration: 0.45 }, '-=0.32')
        .from('.hero-cta-row', { y: 14, opacity: 0, duration: 0.45 }, '-=0.28')
        .from(
          '.hero-media-frame',
          {
            y: 26,
            rotateY: -6,
            scale: 0.96,
            opacity: 0,
            transformPerspective: 1200,
            duration: 0.85,
          },
          '-=0.58'
        )
        .from(
          '.hero-stat-item',
          { y: 16, opacity: 0, stagger: 0.08, duration: 0.45 },
          '-=0.42'
        );

      // Subtle scroll-scrubbed 3D depth parallax on the hero stage
      gsap.to('.hero-media-frame', {
        y: -18,
        rotateX: 3,
        transformPerspective: 1200,
        ease: 'none',
        scrollTrigger: {
          trigger: '.hero-stage-section',
          start: 'top top',
          end: 'bottom top',
          scrub: 0.65,
        },
      });

      // Scroll-triggered 3D perspective reveals across page bands
      gsap.from('.sales-contrast-item', {
        y: 30,
        rotateX: 11,
        opacity: 0,
        transformPerspective: 1100,
        transformOrigin: '50% 0%',
        stagger: 0.11,
        duration: 0.65,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: '.sales-contrast-section',
          start: 'top 82%',
          once: true,
        },
      });

      gsap.from('.workflow-step-item', {
        y: 24,
        rotateX: 8,
        opacity: 0,
        transformPerspective: 1000,
        stagger: 0.09,
        duration: 0.58,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: '.workflow-section',
          start: 'top 82%',
          once: true,
        },
      });

      gsap.from('.snapshot-lead-row', {
        y: 20,
        opacity: 0,
        stagger: 0.08,
        duration: 0.5,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: '.snapshot-feed-section',
          start: 'top 82%',
          once: true,
        },
      });

      gsap.from('.pricing-tier-card', {
        y: 32,
        rotateX: 10,
        opacity: 0,
        transformPerspective: 1100,
        transformOrigin: '50% 0%',
        stagger: 0.11,
        duration: 0.65,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: '.pricing-section',
          start: 'top 82%',
          once: true,
        },
      });

      gsap.from('.lead-pack-callout', {
        y: 26,
        rotateX: 7,
        opacity: 0,
        transformPerspective: 1200,
        duration: 0.65,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: '.lead-pack-callout',
          start: 'top 88%',
          once: true,
        },
      });
    }, pageRef);

    return () => ctx.revert();
  }, []);

  return (
    <div ref={pageRef} className="bg-[#F8F9FA] text-slate-950">
      {/* 1. GSAP-ANIMATED HIGH-CONVERTING 3D SALES INTRO HERO */}
      <section className="hero-stage-section border-b border-slate-200 bg-white overflow-x-clip">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-16 lg:pt-20 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Sales Proposition */}
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <p className="hero-kicker text-xs font-semibold text-blue-700 mb-4">
                  Global Niches &amp; Local Markets · Agencies, Trades, Consultants &amp; AI Studios
                </p>
                <h1
                  className="hero-headline font-display font-bold tracking-tight text-slate-950 leading-[1.06]"
                  style={{
                    fontSize: 'clamp(2.25rem, 4.1vw, 3.6rem)',
                    textWrap: 'balance',
                  }}
                >
                  Stop chasing cold prospects. Pitch verified buyers ready to hire this week.
                </h1>
                <p className="hero-subcopy mt-5 text-base text-slate-600 leading-relaxed max-w-[60ch]">
                  Review curated RFPs, local audit briefs, freelance scopes, and social buyer posts
                  published to SignalDesk—then draft your editable Email Pitch, Outreach Script, or
                  white-label PDF proposal in under 90 seconds.
                </p>

                <p className="hero-roi-callout mt-4 text-sm font-medium text-slate-900">
                  Close one <span className="font-mono font-semibold tabular-nums">$4,500</span>{' '}
                  retainer and cover nearly five years of Solo access—or order targeted{' '}
                  <span className="font-mono font-semibold tabular-nums">$30/lead</span> packs on
                  demand.
                </p>
              </div>

              <div className="hero-cta-row mt-8 flex flex-wrap items-center gap-5">
                <button
                  type="button"
                  onClick={() =>
                    navigate(sampleLead ? `/leads/${sampleLead.id}` : '/leads')
                  }
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                >
                  Preview Free Sample Lead
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="/leads"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/leads');
                  }}
                  className="text-sm font-semibold text-slate-800 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Browse {leads.length} Active Leads
                </a>
                {!isInstalled && (
                  <button
                    type="button"
                    onClick={onOpenInstall}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Install App
                  </button>
                )}
              </div>
            </div>

            {/* Right Dominant Interactive 3D Global Signal Stage */}
            <div className="lg:col-span-6">
              <div className="hero-media-frame w-full h-full">
                <HeroSignalStage3D
                  leads={leads}
                  onSelectLead={(leadId) => navigate(`/leads/${leadId}`)}
                  fallbackImagePath={HERO_IMAGE_PATH}
                />
              </div>
            </div>
          </div>

          {/* Full-width Quantitative Proof Strip below the Hero Split */}
          <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="hero-stat-item">
              <div className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">6</div>
              <div className="mt-1 text-xs text-slate-600">
                Supported intake formats (RFPs, Upwork, Reddit, X, LinkedIn, Audits)
              </div>
            </div>
            <div className="hero-stat-item">
              <div className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                65+ / 100
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Minimum AI opportunity score required for marketplace ingestion
              </div>
            </div>
            <div className="hero-stat-item">
              <div className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                &lt; 90 sec
              </div>
              <div className="mt-1 text-xs text-slate-600">
                From open brief to editable Requirement Coverage Matrix PDF
              </div>
            </div>
            <div className="hero-stat-item">
              <div className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">
                06:00 America/New_York
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Daily PWA push dispatch &amp; digest summarizing verified global leads
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. SALES CONTRAST BAND (WHY AGENCIES SWITCH) */}
      <section className="sales-contrast-section border-b border-slate-200 bg-[#0F172A] text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-blue-400">Why agencies replace cold outbound</p>
            <h2
              className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Be the first agency in the inbox with a scoped answer, not a generic pitch.
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6 pt-8 border-t border-slate-800">
            {SALES_CONTRAST.map((item) => (
              <div key={item.index} className="sales-contrast-item h-full">
                <TiltCard3D
                  tone="dark"
                  maxTiltDeg={5.5}
                  className="h-full rounded-lg border border-slate-800 bg-slate-900/65 p-6 space-y-3"
                >
                  <div className="font-mono text-xs font-semibold text-blue-400 tabular-nums">
                    {item.index}
                  </div>
                  <p className="text-xs text-slate-400 line-through">{item.oldWay}</p>
                  <h3 className="font-display text-lg font-semibold text-white leading-snug">
                    {item.newWay}
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">{item.impact}</p>
                </TiltCard3D>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* INTERACTIVE ROI ESTIMATOR */}
      <RoiCalculator
        onStartFree={() => navigate(sampleLead ? `/leads/${sampleLead.id}` : '/leads')}
      />

      {/* 3. 4-STEP WORKFLOW */}
      <section
        id="how-it-works"
        className="workflow-section scroll-mt-20 max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20"
      >
        <div className="max-w-2xl">
          <h2
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950"
            style={{ textWrap: 'balance' }}
          >
            From raw market signal to client-ready pitch in four steps.
          </h2>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">
            Built for lean consultancies and multi-service agencies tired of scraping job boards
            and rewriting boilerplate proposals from scratch.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-10 border-t border-slate-200 pt-10">
          {WORKFLOW_STEPS.map((step) => (
            <div key={step.index} className="workflow-step-item space-y-2.5">
              <div className="font-mono text-sm font-semibold text-blue-700 tabular-nums">
                {step.index}
              </div>
              <h3 className="font-display text-lg font-semibold text-slate-950">{step.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. LIVE FEED PREVIEW (UNLOCKED SAMPLE + BLURRED SUBSCRIBER LEADS) */}
      <section className="snapshot-feed-section border-y border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-slate-200">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                Live marketplace snapshot
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Inspect the unlocked sample RFP in full, or browse the complete scored feed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/leads')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              View all {leads.length} active opportunities
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {previewLeads.map((lead) => {
              const urgency = getDeadlineUrgency(lead.deadline);
              const locked = Boolean(lead.is_locked);
              return (
                <div
                  key={lead.id}
                  className="snapshot-lead-row py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">{lead.source_type}</span>
                      <span aria-hidden="true">·</span>
                      <span>{lead.location}</span>
                      <span aria-hidden="true">·</span>
                      <span>{urgency.label}</span>
                      {lead.is_free_sample && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-blue-700">Free Sample Unlocked</span>
                        </>
                      )}
                    </div>

                    <h3 className="mt-1.5 font-display text-lg font-semibold text-slate-950">
                      <a
                        href={`/leads/${lead.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/leads/${lead.id}`);
                        }}
                        className="hover:text-blue-700 transition-colors"
                      >
                        {lead.title}
                      </a>
                    </h3>

                    <div className="mt-1 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {locked ? (
                        <span className="inline-flex items-center gap-1 text-slate-500 select-none">
                          <Lock className="w-3.5 h-3.5" />
                          <span className="blur-[3px]">{lead.company}</span>
                          <span className="text-slate-500 ml-1">(Solo / Agency)</span>
                        </span>
                      ) : (
                        <span className="font-medium text-slate-800">{lead.company}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{getLeadVocationTags(lead).join(' / ')}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 shrink-0">
                    <div className="text-left lg:text-right">
                      <div className="text-xs text-slate-500">Budget</div>
                      <div className="font-mono text-sm font-medium text-slate-900 tabular-nums">
                        {lead.budget_range}
                      </div>
                    </div>
                    <div className="text-left lg:text-right">
                      <div className="text-xs text-slate-500">AI Score</div>
                      <div className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                        {lead.opportunity_score}/100
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/leads/${lead.id}`)}
                      className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        lead.is_free_sample || !locked
                          ? 'bg-slate-900 text-white hover:bg-slate-800'
                          : 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {lead.is_free_sample ? 'Open Sample' : locked ? 'Preview Brief' : 'Open Brief'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. PRICING & TIERS */}
      <section
        id="pricing"
        className="pricing-section scroll-mt-20 max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20"
      >
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-blue-700">
            Workspace Subscriptions vs. Dedicated Lead Packs
          </p>
          <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Monthly AI studio plans, plus optional $30/lead packs
          </h2>
          <p className="mt-2 text-base text-slate-600">
            Monthly Studio plans cover marketplace access and AI pitch generation. Dedicated
            10-lead packs ($300) are sold separately when you want targeted leads delivered to your
            exact niche and city.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLANS.map((plan) => {
            const isCurrent = user?.tier === plan.tier;
            return (
              <div key={plan.tier} className="pricing-tier-card h-full">
                <TiltCard3D
                  tone="light"
                  maxTiltDeg={5.5}
                  className={`h-full p-6 rounded-lg bg-white flex flex-col justify-between border ${
                    plan.featured ? 'border-blue-700 shadow-sm' : 'border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-xs font-semibold text-blue-700">{plan.name}</span>
                      <div className="text-right whitespace-nowrap">
                        <span className="font-mono text-2xl font-bold text-slate-950 tabular-nums">
                          {plan.price}
                        </span>
                        <span className="ml-1 text-xs text-slate-500">{plan.cadence}</span>
                      </div>
                    </div>

                    <h3 className="mt-2 font-display text-lg font-bold text-slate-950 leading-snug">
                      {plan.headline}
                    </h3>
                    <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{plan.subhead}</p>

                    <ul className="mt-5 pt-5 border-t border-slate-100 space-y-2.5 text-sm text-slate-700 list-disc pl-4">
                      {plan.limits.map((line) => (
                        <li key={line} className="leading-snug">
                          {line}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-7 pt-4 border-t border-slate-100 space-y-3">
                    <p className="text-[11px] text-slate-500 italic leading-relaxed">
                      {plan.footnote}
                    </p>
                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => {
                        if (!user) {
                          onOpenAuth();
                        } else {
                          onSelectPlan(plan.tier);
                        }
                      }}
                      className={`w-full py-2.5 px-4 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                        isCurrent
                          ? 'bg-slate-100 text-slate-500 cursor-default'
                          : plan.featured
                            ? 'bg-blue-700 text-white hover:bg-blue-800'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      {isCurrent ? 'Current Plan' : plan.cta}
                    </button>
                  </div>
                </TiltCard3D>
              </div>
            );
          })}
        </div>

        {/* Dedicated Lead Pack ($300 · $30/lead · 10 Qualified Leads) */}
        <div className="lead-pack-callout mt-8">
          <TiltCard3D
            tone="dark"
            maxTiltDeg={3}
            className="bg-[#0F172A] text-white rounded-lg border border-slate-800 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-8"
          >
            <div className="space-y-3 max-w-3xl">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-xs font-semibold text-blue-400">
                  Dedicated Lead Pack · $30 / lead · 10 Qualified Leads
                </p>
                <span className="font-mono text-base font-bold text-white tabular-nums">$300</span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
                30-Day Qualified Lead Pack
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Targeted leads matching your requested niche and location, delivered over up to 30
                days.
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
                <li>
                  <strong className="text-white">10 qualified leads</strong> tailored to your target
                  niche and location ($30 per lead)
                </li>
                <li>
                  <strong className="text-white">60-day make-good window</strong> (or pro-rated
                  credit/refund if fewer than 10 qualifying leads are delivered within 30 days)
                </li>
                <li>Ready to pair with AI proposals, email pitches, or outreach scripts</li>
              </ul>
              <p className="pt-1 text-[11px] text-slate-400 italic leading-relaxed">
                Buyer is responsible for outreach, follow-up, and closing sales; lead-to-sale
                conversion rates vary and can be low. General business terms—have a lawyer review
                before publishing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/daily-hub')}
              className="px-5 py-3 text-xs font-semibold text-slate-950 bg-white rounded-md hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Order Lead Pack in Daily Hub
            </button>
          </TiltCard3D>
        </div>
      </section>
    </div>
  );
}
