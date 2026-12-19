export type PipelineStage = 'None' | 'Watching' | 'Drafting' | 'Pitched' | 'Won' | 'Pass';

export const PIPELINE_STAGES: PipelineStage[] = [
  'Watching',
  'Drafting',
  'Pitched',
  'Won',
  'Pass',
];

const STORAGE_KEY = 'signaldesk_pipeline_stages_v1';

export type PipelineMap = Record<string, PipelineStage>;

export function loadPipelineMap(): PipelineMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: PipelineMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        v === 'Watching' ||
        v === 'Drafting' ||
        v === 'Pitched' ||
        v === 'Won' ||
        v === 'Pass'
      ) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function setLeadPipelineStage(leadId: string, stage: PipelineStage): PipelineMap {
  const current = loadPipelineMap();
  if (stage === 'None') {
    delete current[leadId];
  } else {
    current[leadId] = stage;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
  return current;
}
