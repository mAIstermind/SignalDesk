import { ArrowLeft, Download } from 'lucide-react';

interface LegalAndGuidePageProps {
  page: 'privacy' | 'terms' | 'manual';
  navigate: (to: string) => void;
  isInstalled: boolean;
  onOpenInstall: () => void;
}

export function LegalAndGuidePage({
  page,
  navigate,
  isInstalled,
  onOpenInstall,
}: LegalAndGuidePageProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Overview
        </button>

        {/* Sub-page Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['manual', 'User Manual', '/manual'],
              ['privacy', 'Privacy Policy', '/privacy'],
              ['terms', 'Terms of Service', '/terms'],
            ] as const
          ).map(([key, label, path]) => (
            <button
              key={key}
              type="button"
              onClick={() => navigate(path)}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                page === key
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* ================================================================= */}
      {/* USER MANUAL                                                       */}
      {/* ================================================================= */}
      {page === 'manual' && (
        <article className="mt-8 bg-white border border-slate-200 rounded-lg p-6 sm:p-10 space-y-8">
          <header className="pb-6 border-b border-slate-200">
            <p className="text-xs font-medium text-blue-700">SignalDesk Playbook</p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-950">
              User Manual &amp; Operations Guide
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Everything you need to evaluate leads, calibrate your Personalized Match Score,
              export white-label PDF proposals, run the internal Admin console, and install
              SignalDesk as a Progressive Web App.
            </p>
          </header>

          <section className="space-y-2.5">
            <h2 className="font-display text-xl font-bold text-slate-950">
              01. Exploring the Marketplace &amp; Free Sample Lead
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Start on the Marketplace (<code className="font-mono text-xs">/leads</code>) to
              browse active B2B opportunities across six channels: Formal RFPs, Upwork, Reddit, X /
              Twitter, LinkedIn Hiring, and Local Audits. Every account—including signed-out
              visitors—can open the unlocked <strong>Free Sample Lead</strong> in full to inspect
              itemized requirements, AI Opportunity Analysis, and the original brief text.
            </p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Subscriber leads display their budget, services, and AI score publicly while masking
              client company names and source links until you upgrade to the Solo or Agency tier.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-xl font-bold text-slate-950">
              02. Opportunity Score vs. Personalized Match Score
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Every lead displays two 0–100 metrics side by side:
            </p>
            <ul className="list-disc pl-5 space-y-2 text-sm text-slate-700 leading-relaxed">
              <li>
                <strong>AI Opportunity Score (0–100):</strong> Objective lead quality scored during
                ingestion across Budget Clarity (30 pts), Intent &amp; Urgency (30 pts), Scope Fit
                (25 pts), and Market Quality (15 pts). Automated webhooks only publish leads scoring
                65 or above.
              </li>
              <li>
                <strong>Personalized Match Score (0–100):</strong> Calculated live against your
                saved Agency Profile (<code className="font-mono text-xs">/profile</code>)—weighing
                overlap with your selected services (55 pts), alignment with your minimum project
                budget floor (25 pts), and overall lead score (20 pts).
              </li>
            </ul>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-xl font-bold text-slate-950">
              03. Setting Up Your Agency Profile &amp; White-Label Logo
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Sign in with your email using a 6-digit passwordless verification code, then open{' '}
              <strong>Agency Profile</strong>. Enter your agency name, core services, minimum
              project budget, and a concise portfolio proof summary. When you upload your agency
              logo, SignalDesk automatically resizes and converts it to optimized WebP in your
              browser before saving—so exported proposals render crisp white-label headers with
              minimal file size.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-xl font-bold text-slate-950">
              04. 3-Mode AI Proposals, Email Pitches &amp; Daily Hub
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              From any unlocked lead brief or directly inside the mobile-first{' '}
              <strong>Daily Hub</strong> (<code className="font-mono text-xs">/daily-hub</code>),
              choose the deliverable that fits your prospect:
            </p>
            <ul className="list-disc pl-5 space-y-2 text-sm text-slate-700 leading-relaxed">
              <li>
                <strong>Generate PDF Proposal:</strong> Produces an editable Executive Summary,
                Project Understanding, Proposed Architecture, Timeline table, Pricing table, and a
                row-by-row <strong>Requirement Coverage Matrix</strong>. Click{' '}
                <strong>Save Changes</strong> to persist edits, then click{' '}
                <strong>Download PDF</strong> to print cleanly via native{' '}
                <code className="font-mono text-xs">@media print</code> CSS.
              </li>
              <li>
                <strong>Generate Email Pitch:</strong> Drafts a sharp Subject Line, concise Email
                Body referencing specific local/digital audit gaps, and a 3-Day Follow-Up Email
                you can edit in-place and copy with one click. Never consumes PDF quota.
              </li>
              <li>
                <strong>Generate Outreach Script:</strong> Produces three channel-native copy-paste
                scripts (Public Reply, Direct Message, and 3-Day Follow-Up). Never consumes PDF
                quota.
              </li>
            </ul>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-xl font-bold text-slate-950">
              05. Admin Console, Private Leads &amp; Webhook Ingestion
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Navigate to <code className="font-mono text-xs">/admin</code> to claim your admin
              passcode on first run (or authenticate against <code className="font-mono text-xs">ADMIN_PASSCODE</code>).
              Inside the console you can paste raw RFP or social text into the{' '}
              <strong>Quick-Add Lead</strong> analyzer, toggle <strong>Internal Only</strong> to
              reserve flagship opportunities exclusively for your own agency team (strictly hidden
              from public and subscriber routes), and run or review the morning{' '}
              <strong>Daily Lead Report</strong>.
            </p>
          </section>

          <section className="space-y-3 pt-4 border-t border-slate-200">
            <h2 className="font-display text-xl font-bold text-slate-950">
              06. Installing SignalDesk as a Progressive Web App (PWA)
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              SignalDesk works as an installable standalone app on iOS, Android, macOS, and Windows
              with cached lead feeds when you step offline.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={onOpenInstall}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Install SignalDesk App
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/leads')}
                className="px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Open Marketplace
              </button>
            </div>
          </section>
        </article>
      )}

      {/* ================================================================= */}
      {/* PRIVACY POLICY                                                    */}
      {/* ================================================================= */}
      {page === 'privacy' && (
        <article className="mt-8 bg-white border border-slate-200 rounded-lg p-6 sm:p-10 space-y-7">
          <header className="pb-6 border-b border-slate-200">
            <p className="text-xs font-medium text-slate-500 font-mono tabular-nums">
              Last updated: December 17, 2026
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-950">
              Privacy Policy
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              SignalDesk is designed with strict data minimization, server-side secret isolation,
              and clear boundaries between public marketplace data, subscriber workspace records,
              and internal agency leads.
            </p>
          </header>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              1. Information We Collect
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 leading-relaxed">
              <li>
                <strong>Account Credentials:</strong> Your work email address used to deliver
                passwordless 6-digit verification codes. We do not collect or store social-login
                passwords.
              </li>
              <li>
                <strong>Agency Profile Data:</strong> Your display name, agency name, WebP-optimized
                agency logo, selected service stack, minimum project budget, and portfolio summary.
              </li>
              <li>
                <strong>Generated Deliverables:</strong> Proposals and outreach scripts you generate
                and edit inside your private workspace, scoped strictly to your authenticated user
                account.
              </li>
              <li>
                <strong>Billing Metadata:</strong> Subscription tier and Stripe customer identifiers
                when Stripe Checkout is enabled. Payment card numbers are processed exclusively by
                Stripe and never touch SignalDesk servers.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              2. How AI Processing Works
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Lead analysis and proposal generation run strictly on server-side routes using the
              Google Gemini API with stateless single-turn requests (<code className="font-mono text-xs">store: false</code>)
              so your agency portfolio and client briefs are not retained in stateful model
              sessions. Only the selected lead brief and your saved Agency Profile summary are sent
              to generate the requested deliverable.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              3. Infrastructure &amp; Sub-Processors
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Depending on your deployment configuration, SignalDesk connects server-side to Teable
              (structured workspace records), Google Gemini API (lead scoring and proposal
              drafting), Resend (transactional OTP emails and admin daily digests), and Stripe
              (subscription checkout). We never sell subscriber email addresses, agency profiles,
              or generated proposals to third-party brokers or advertisers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              4. Sessions, Local Caching &amp; PWA Storage
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Authenticated session tokens are held strictly in active browser memory rather than
              persistent <code className="font-mono text-xs">localStorage</code>. When installed as
              a Progressive Web App, the service worker caches static application assets, fonts, and
              public marketplace responses locally on your device solely to support fast loading and
              offline viewing.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              5. Your Rights &amp; Data Deletion
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              You may edit or clear your agency profile and logo at any time from{' '}
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="text-blue-700 font-semibold hover:underline"
              >
                Agency Profile
              </button>
              . To request complete removal of your account record and saved proposals from the
              workspace database, contact your SignalDesk workspace administrator.
            </p>
          </section>
        </article>
      )}

      {/* ================================================================= */}
      {/* TERMS OF SERVICE                                                  */}
      {/* ================================================================= */}
      {page === 'terms' && (
        <article className="mt-8 bg-white border border-slate-200 rounded-lg p-6 sm:p-10 space-y-7">
          <header className="pb-6 border-b border-slate-200">
            <p className="text-xs font-medium text-slate-500 font-mono tabular-nums">
              Effective: December 17, 2026
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-950">
              Terms of Service
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              These Terms govern your access to the SignalDesk B2B Lead Marketplace, AI Proposal
              Generator, and Progressive Web App.
            </p>
          </header>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              1. Subscription Tiers &amp; Usage Quotas
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 leading-relaxed">
              <li>
                <strong>Free Preview ($0):</strong> Grants full inspection of 1 complete free sample
                lead, server-redacted preview of marketplace opportunities, live match scoring, and
                the interactive ROI calculator. No credit card required.
              </li>
              <li>
                <strong>Solo Studio ($79/month):</strong> Marketplace &amp; AI Pitch Studio. Grants
                full access to published marketplace leads, Match Scores, pipeline tracking,
                unlimited Email Pitches and Outreach Scripts, and up to 20 idempotently counted AI
                Proposal PDFs per monthly billing period (scripts and emails never use PDF
                allowance). Dedicated 10-lead packs ($300) are sold separately.
              </li>
              <li>
                <strong>Agency Studio — BYOK ($197/month):</strong> White-Label Agency &amp; BYOK.
                Includes everything in Solo Studio plus Bring Your Own Key (BYOK) server-side Gemini
                API support for high-volume proposal generation, custom WebP agency logo, and saved
                portfolio/case studies. Dedicated 10-lead packs ($300) are optional add-ons.
              </li>
              <li>
                <strong>Dedicated Lead Pack ($300 for 10 Qualified Leads / up to 30 Days — $30/lead):</strong>{' '}
                Targeted leads matching your requested niche and location, delivered over up to 30
                days. Backed by a <strong>60-day make-good window</strong> (or pro-rated
                credit/refund if fewer than 10 qualifying leads are delivered within 30 days). Buyer
                is responsible for outreach, follow-up, and closing sales; lead-to-sale conversion
                rates vary and can be low. General business terms—have a lawyer review before
                publishing.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              2. Ownership of White-Label Proposals &amp; Scripts
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              You retain full commercial rights to edit, brand, export, and submit any PDF proposal
              or outreach script generated for your agency through SignalDesk. You remain solely
              responsible for reviewing pricing figures, timelines, legal commitments, and technical
              claims before sending any document to a prospective client.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              3. Acceptable Use of Marketplace Leads
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Marketplace opportunities are compiled from public RFPs, job boards, and business
              signals for legitimate B2B agency pitching. You agree not to scrape, resell, or
              syndicate SignalDesk lead feeds, bypass tier visibility restrictions, or use outreach
              scripts for unlawful spam or harassment on Reddit, X, LinkedIn, Upwork, or email.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              4. Conversion Disclaimer &amp; No Guarantee of Contract Award
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Opportunity Scores and Match Scores are decision-support estimates based on source
              text available at ingestion time. Whether you use a subscription tier or a $30/lead
              pack, <strong>you own outreach, follow-up, and closing</strong>; third-party buyer
              conversion rates vary significantly by industry, offer, and speed and can be low.
              SignalDesk does not guarantee client responsiveness, project budgets, or closed
              contracts.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-950">
              5. Billing, Cancellation &amp; Availability
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Paid subscriptions renew monthly via Stripe until cancelled. You may downgrade or
              cancel at any time prior to your next billing cycle. We strive for reliable daily
              ingestion and uptime, and provide offline shell caching via our PWA, while offering
              the service on an &ldquo;as-available&rdquo; basis.
            </p>
          </section>
        </article>
      )}
    </div>
  );
}
