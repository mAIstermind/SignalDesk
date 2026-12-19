import { GoogleGenAI } from '@google/genai';
import {
  type BidVault,
  type DualModeProposalContent,
  type Lead,
  type LeadAnalysisResult,
  type ProposalOutputType,
  type SourceType,
  type UserProfile,
} from '../src/lib/types';

function getGeminiClient(overrideApiKey?: string | null): GoogleGenAI {
  const apiKey = overrideApiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets.'
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;
      const isTransient = status === 500 || status === 502 || status === 503 || status === 504;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

const LEAD_EXTRACTOR_SYSTEM_INSTRUCTION = `You are a global B2B lead qualification and market-signal analyst.
Analyze raw text from an RFP, job board, Upwork post, Reddit/X discussion, LinkedIn hiring post, local business listing/audit, or manual note across ANY industry or location worldwide (for example: yoga studios in Playa del Carmen, bathroom fitters in Edinburgh, copywriters in France, furniture repair in Bali, or B2B SEO, AEO/GEO, AI receptionists, booking chatbots, and web design).

Score opportunity_score (0-100):
- Commercial Intent & Budget Clarity (0-30 pts): Clear willingness to pay, stated budget, active hiring, or clear buying signal = 22-30.
- Urgency & Timing (0-25 pts): Near-term deadline, active pain point, or fresh request = 18-25.
- Scope & Deliverable Clarity (0-25 pts): Specific requirements or observable service/digital/booking/visibility gap = 18-25.
- Market & Reachability (0-20 pts): Specific location/market and clear public source or contact path = 14-20.

Rules:
- Do NOT force leads into fixed agency tags; extract 2-5 concise niche_tags matching the actual niche/service (e.g., ["Yoga Studio", "Local Marketing", "Booking"]).
- Never invent a company name, price, or deadline if absent; use "Not disclosed" for company, "Budget not stated" for budget_range, and "" for deadline where unknown.
- Identify concrete gap_signals (missing website, slow booking flow, unanswered calls, AI/search visibility drop, or operational bottlenecks) whenever observable.
- Write ai_analysis as 2 crisp, practical sentences explaining why this opportunity is or isn't worth pursuing right now.
- Return ONLY valid JSON matching the schema.`;

const LEAD_EXTRACTOR_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    company: { type: 'string' },
    location: { type: 'string' },
    budget_range: { type: 'string' },
    deadline: { type: 'string', description: 'YYYY-MM-DD or empty string if unknown' },
    difficulty: { type: 'string', enum: ['Low', 'Moderate', 'High'] },
    niche_tags: {
      type: 'array',
      items: { type: 'string' },
    },
    requirements: { type: 'array', items: { type: 'string' } },
    gap_signals: { type: 'array', items: { type: 'string' } },
    opportunity_score: { type: 'integer' },
    ai_analysis: { type: 'string' },
    recommended_output_type: {
      type: 'string',
      enum: ['PDF Proposal', 'Outreach Script', 'Email Pitch'],
    },
  },
  required: [
    'title',
    'company',
    'location',
    'budget_range',
    'deadline',
    'difficulty',
    'niche_tags',
    'requirements',
    'gap_signals',
    'opportunity_score',
    'ai_analysis',
    'recommended_output_type',
  ],
};

const PROPOSAL_GENERATOR_SYSTEM_INSTRUCTION = `You are a sharp B2B proposal writer and outreach strategist operating across global niches and locations.
Given:
1. lead (title, company, location, budget_range, source_type, niche_tags, requirements, gap_signals, raw_text)
2. user (agency_name, target_niches, target_locations, min_budget, portfolio_summary, optional bid_vault)
3. mode: "PDF Proposal", "Outreach Script", or "Email Pitch"

If user.bid_vault is present:
- Use the optional bio, reusable cover-letter snippets, avatar hint, and non-sensitive certificates to personalize the proposal.
- Treat bid_vault as reusable firm boilerplate: adapt it to the lead instead of copying it verbatim.
- Never mention missing bid_vault fields or fabricate certifications.

If mode is "PDF Proposal":
- Build a tailored, client-ready proposal around the lead's specific requirements, location context, and gap signals.
- Keep pricing aligned with budget_range (or propose a clear scope tier if budget is undisclosed).
- Populate requirement_coverage_matrix mapping EVERY requirement or gap signal to a concrete, jargon-free solution.
- Avoid generic filler phrases ("In today's fast-paced digital world...", "elevate", "supercharge").

If mode is "Email Pitch":
- Write a crisp, personalized cold/warm email (subject_line, email_body, follow_up_email) referencing a specific detail or gap signal from the lead without sounding robotic or spammy.

If mode is "Outreach Script":
- Tailor public_reply, direct_message, and follow_up_script to the lead's channel/platform (Reddit = helpful peer advice; X = concise & punchy; LinkedIn Hiring = smart Hire vs. Retainer cost comparison; Local Audit / Manual = direct value observation).

Return ONLY valid JSON matching the schema.`;

const PROPOSAL_GENERATOR_SCHEMA = {
  type: 'object',
  properties: {
    mode: { type: 'string', enum: ['PDF Proposal', 'Outreach Script', 'Email Pitch'] },
    pdf_proposal: {
      type: 'object',
      properties: {
        executive_summary: { type: 'string' },
        project_understanding: { type: 'string' },
        proposed_solution: { type: 'string' },
        timeline_milestones: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              phase: { type: 'string' },
              duration: { type: 'string' },
              deliverables: { type: 'string' },
            },
            required: ['phase', 'duration', 'deliverables'],
          },
        },
        pricing_investment: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            line_items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  item: { type: 'string' },
                  cost: { type: 'string' },
                },
                required: ['item', 'cost'],
              },
            },
          },
          required: ['summary', 'line_items'],
        },
        requirement_coverage_matrix: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              requirement: { type: 'string' },
              how_we_solve_it: { type: 'string' },
              included: { type: 'boolean' },
            },
            required: ['requirement', 'how_we_solve_it', 'included'],
          },
        },
        next_steps: { type: 'string' },
      },
      required: [
        'executive_summary',
        'project_understanding',
        'proposed_solution',
        'timeline_milestones',
        'pricing_investment',
        'requirement_coverage_matrix',
        'next_steps',
      ],
    },
    email_pitch: {
      type: 'object',
      properties: {
        subject_line: { type: 'string' },
        email_body: { type: 'string' },
        follow_up_email: { type: 'string' },
      },
      required: ['subject_line', 'email_body', 'follow_up_email'],
    },
    outreach_scripts: {
      type: 'object',
      properties: {
        public_reply: { type: 'string' },
        direct_message: { type: 'string' },
        follow_up_script: { type: 'string' },
      },
      required: ['public_reply', 'direct_message', 'follow_up_script'],
    },
  },
  required: ['mode'],
};

export async function analyzeRawLead(
  rawText: string,
  sourceUrl = '',
  sourceType?: SourceType
): Promise<LeadAnalysisResult> {
  const ai = getGeminiClient();

  const prompt = [
    sourceType ? `Source Channel: ${sourceType}` : '',
    sourceUrl ? `Source URL: ${sourceUrl}` : '',
    'Raw Lead Text:',
    rawText.slice(0, 12000),
  ]
    .filter(Boolean)
    .join('\n\n');

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction: LEAD_EXTRACTOR_SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: LEAD_EXTRACTOR_SCHEMA,
      },
      store: false,
    })
  );

  const jsonStr = interaction.output_text?.trim();
  if (!jsonStr) {
    throw new Error('Gemini returned an empty response while analyzing the lead.');
  }

  const parsed = JSON.parse(jsonStr) as Partial<LeadAnalysisResult>;
  const nicheTags =
    Array.isArray(parsed.niche_tags) && parsed.niche_tags.length > 0
      ? parsed.niche_tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
      : ['General B2B'];

  const gapSignals = Array.isArray(parsed.gap_signals)
    ? parsed.gap_signals.map((g) => String(g).trim()).filter(Boolean)
    : [];

  const recommended: ProposalOutputType =
    parsed.recommended_output_type === 'Outreach Script' ||
    parsed.recommended_output_type === 'Email Pitch'
      ? parsed.recommended_output_type
      : 'PDF Proposal';

  return {
    title: parsed.title?.trim() || 'Untitled B2B Opportunity',
    company: parsed.company?.trim() || 'Not disclosed',
    location: parsed.location?.trim() || 'Remote / Global',
    budget_range: parsed.budget_range?.trim() || 'Budget not stated',
    deadline:
      parsed.deadline && /^\d{4}-\d{2}-\d{2}$/.test(parsed.deadline.trim())
        ? parsed.deadline.trim()
        : '',
    difficulty:
      parsed.difficulty === 'Low' || parsed.difficulty === 'Moderate' || parsed.difficulty === 'High'
        ? parsed.difficulty
        : 'Moderate',
    service_tags: nicheTags,
    niche_tags: nicheTags,
    requirements:
      Array.isArray(parsed.requirements) && parsed.requirements.length > 0
        ? parsed.requirements.map((r) => String(r).trim()).filter(Boolean)
        : ['Clarify full project deliverables during initial discovery call'],
    gap_signals: gapSignals,
    opportunity_score: Math.max(
      0,
      Math.min(100, Math.round(Number(parsed.opportunity_score) || 50))
    ),
    ai_analysis:
      parsed.ai_analysis?.trim() ||
      'Actionable commercial signal with clear service gaps. Reach out promptly with a concise value-first offer.',
    recommended_output_type: recommended,
  };
}

export async function generateDualModeProposal(
  lead: Lead,
  userProfile: Pick<
    UserProfile,
    'agency_name' | 'services' | 'target_niches' | 'target_locations' | 'min_budget' | 'portfolio_summary' | 'name'
  >,
  mode: ProposalOutputType,
  agencyByokKey?: string | null,
  bidVault?: BidVault | null
): Promise<DualModeProposalContent> {
  const ai = getGeminiClient(agencyByokKey);

  const payload = {
    requested_mode: mode,
    lead: {
      title: lead.title,
      company: lead.company,
      location: lead.location,
      source_type: lead.source_type,
      budget_range: lead.budget_range || 'Budget not stated',
      deadline: lead.deadline || 'Deadline flexible',
      niche_tags: lead.niche_tags,
      service_tags: lead.service_tags,
      requirements: lead.requirements,
      gap_signals: lead.gap_signals,
      raw_text: lead.raw_text.slice(0, 8000),
    },
    user: {
      agency_name: userProfile.agency_name || userProfile.name || 'Independent Consultancy',
      services: userProfile.services,
      target_niches: userProfile.target_niches || userProfile.services.join(', '),
      target_locations: userProfile.target_locations || 'Global / Remote',
      min_budget: userProfile.min_budget,
      portfolio_summary:
        userProfile.portfolio_summary ||
        'Specialized service provider delivering measurable revenue and operational outcomes.',
      // Optional Bid Vault injection runs only when the user explicitly enabled it.
      ...(bidVault?.auto_populate_proposals
        ? {
            bid_vault: {
              bio: bidVault.bio.slice(0, 2000),
              cover_letters: bidVault.cover_letters.slice(0, 10).map((s) => s.slice(0, 4000)),
              avatar_webp_url: bidVault.avatar_webp_url
                ? '[avatar supplied — render from stored WebP URL]'
                : '',
              certificates: bidVault.certificates.slice(0, 20).map((s) => s.slice(0, 500)),
            },
          }
        : {}),
    },
  };

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: JSON.stringify(payload, null, 2),
      system_instruction: PROPOSAL_GENERATOR_SYSTEM_INSTRUCTION,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: PROPOSAL_GENERATOR_SCHEMA,
      },
      store: false,
    })
  );

  const jsonStr = interaction.output_text?.trim();
  if (!jsonStr) {
    throw new Error('Gemini returned an empty response while generating the deliverable.');
  }

  const parsed = JSON.parse(jsonStr) as DualModeProposalContent;
  return {
    mode,
    pdf_proposal: mode === 'PDF Proposal' ? parsed.pdf_proposal : undefined,
    email_pitch: mode === 'Email Pitch' ? parsed.email_pitch : undefined,
    outreach_scripts: mode === 'Outreach Script' ? parsed.outreach_scripts : undefined,
  };
}
