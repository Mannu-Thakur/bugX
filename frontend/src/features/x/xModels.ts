// ─────────────────────────────────────────────────────────
//  X — Model & Provider Configuration
//  Add your real API keys below (they are stored only in the
//  browser and NEVER sent to the bugX backend).
// ─────────────────────────────────────────────────────────

export type CapabilityTag =
  | 'Free'
  | 'Fast'
  | 'Coding'
  | 'Reasoning'
  | 'Long Context'
  | 'Vision'
  | 'Personal API';

export type ProviderId =
  | 'groq'
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'qwen'
  | 'openrouter'
  | 'moonshot'
  | 'bytedance';

export interface XModel {
  id: string;
  name: string;
  provider: ProviderId;
  displayName: string;
  capabilities: CapabilityTag[];
  contextWindow: number; // tokens
  speed: 'ultra' | 'fast' | 'medium' | 'slow';
  isPlatformFree?: boolean;
}

export interface XProvider {
  id: ProviderId;
  name: string;
  description: string;
  color: string; // accent color hex
  models: XModel[];
  apiEndpoint: string;
  directEndpoint: string;
  verifyEndpoint: string;
  directVerifyEndpoint: string;
  verifyModel?: string;
  requiresKey: boolean;
  // Platform-level key (only for free providers). Replace placeholder with real key.
  platformApiKey?: string;
}

// ─────────────────────────────────────────────────────────
//  PLATFORM FREE KEYS  ←  paste your keys here
// ─────────────────────────────────────────────────────────
const PLATFORM_GROQ_KEY    = 'YOUR_GROQ_API_KEY_HERE';
const PLATFORM_GEMINI_KEY  = 'YOUR_GEMINI_API_KEY_HERE';
const PLATFORM_DEEPSEEK_KEY = 'YOUR_DEEPSEEK_API_KEY_HERE';

export const PROVIDERS: XProvider[] = [
  {
    id: 'groq',
    name: 'Groq',
    description: 'Ultra-fast inference via Groq LPU hardware. Free for all users.',
    color: '#f55036',
    requiresKey: true,
    platformApiKey: PLATFORM_GROQ_KEY,
    apiEndpoint: '/proxy/groq/openai/v1/chat/completions',
    directEndpoint: 'https://api.groq.com/openai/v1/chat/completions',
    verifyEndpoint: '/proxy/groq/openai/v1/chat/completions',
    directVerifyEndpoint: 'https://api.groq.com/openai/v1/chat/completions',
    verifyModel: 'llama-3.1-8b-instant',
    models: [
      {
        id: 'llama-3.3-70b-versatile',
        name: 'llama-3.3-70b-versatile',
        provider: 'groq',
        displayName: 'Llama 3.3 70B',
        capabilities: ['Free', 'Fast', 'Coding'],
        contextWindow: 128000,
        speed: 'ultra',
        isPlatformFree: true,
      },
      {
        id: 'llama-3.1-8b-instant',
        name: 'llama-3.1-8b-instant',
        provider: 'groq',
        displayName: 'Llama 3.1 8B Instant',
        capabilities: ['Free', 'Fast'],
        contextWindow: 131072,
        speed: 'ultra',
        isPlatformFree: true,
      },
      {
        id: 'gemma2-9b-it',
        name: 'gemma2-9b-it',
        provider: 'groq',
        displayName: 'Gemma 2 9B',
        capabilities: ['Free', 'Fast', 'Coding'],
        contextWindow: 8192,
        speed: 'ultra',
        isPlatformFree: true,
      },
    ],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Google\'s Gemini models. Use your own Gemini API key or the platform free tier.',
    color: '#4285f4',
    requiresKey: true,
    platformApiKey: PLATFORM_GEMINI_KEY,
    apiEndpoint: '/proxy/gemini/v1beta/openai/chat/completions',
    directEndpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    verifyEndpoint: '/proxy/gemini/v1beta/openai/chat/completions',
    directVerifyEndpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    verifyModel: 'gemini-2.0-flash',
    models: [
      {
        id: 'gemini-2.0-flash',
        name: 'gemini-2.0-flash',
        provider: 'gemini',
        displayName: 'Gemini 2.0 Flash',
        capabilities: ['Free', 'Fast', 'Coding', 'Vision'],
        contextWindow: 1000000,
        speed: 'fast',
        isPlatformFree: true,
      },
      {
        id: 'gemini-2.5-flash',
        name: 'gemini-2.5-flash',
        provider: 'gemini',
        displayName: 'Gemini 2.5 Flash',
        capabilities: ['Free', 'Reasoning', 'Long Context', 'Coding'],
        contextWindow: 1000000,
        speed: 'medium',
        isPlatformFree: true,
      },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    description: 'DeepSeek\'s powerful coding-focused models. Excellent for competitive programming.',
    color: '#4d6bfe',
    requiresKey: true,
    platformApiKey: PLATFORM_DEEPSEEK_KEY,
    apiEndpoint: '/proxy/deepseek/chat/completions',
    directEndpoint: 'https://api.deepseek.com/chat/completions',
    verifyEndpoint: '/proxy/deepseek/chat/completions',
    directVerifyEndpoint: 'https://api.deepseek.com/chat/completions',
    verifyModel: 'deepseek-chat',
    models: [
      {
        id: 'deepseek-chat',
        name: 'deepseek-chat',
        provider: 'deepseek',
        displayName: 'DeepSeek V3',
        capabilities: ['Free', 'Coding', 'Fast'],
        contextWindow: 64000,
        speed: 'fast',
        isPlatformFree: true,
      },
      {
        id: 'deepseek-reasoner',
        name: 'deepseek-reasoner',
        provider: 'deepseek',
        displayName: 'DeepSeek R1',
        capabilities: ['Free', 'Reasoning', 'Coding'],
        contextWindow: 64000,
        speed: 'medium',
        isPlatformFree: true,
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'GPT-4o and o-series models via your personal OpenAI API key.',
    color: '#10a37f',
    requiresKey: true,
    apiEndpoint: '/proxy/openai/v1/chat/completions',
    directEndpoint: 'https://api.openai.com/v1/chat/completions',
    verifyEndpoint: '/proxy/openai/v1/chat/completions',
    directVerifyEndpoint: 'https://api.openai.com/v1/chat/completions',
    verifyModel: 'gpt-4o-mini',
    models: [
      {
        id: 'gpt-4o',
        name: 'gpt-4o',
        provider: 'openai',
        displayName: 'GPT-4o',
        capabilities: ['Personal API', 'Coding', 'Vision'],
        contextWindow: 128000,
        speed: 'fast',
      },
      {
        id: 'gpt-4o-mini',
        name: 'gpt-4o-mini',
        provider: 'openai',
        displayName: 'GPT-4o Mini',
        capabilities: ['Personal API', 'Fast', 'Coding'],
        contextWindow: 128000,
        speed: 'ultra',
      },
      {
        id: 'o4-mini',
        name: 'o4-mini',
        provider: 'openai',
        displayName: 'o4 Mini',
        capabilities: ['Personal API', 'Reasoning', 'Coding'],
        contextWindow: 200000,
        speed: 'medium',
      },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    description: 'Claude — best-in-class for code understanding and reasoning.',
    color: '#d97706',
    requiresKey: true,
    apiEndpoint: '/proxy/anthropic/v1/messages',
    directEndpoint: 'https://api.anthropic.com/v1/messages',
    verifyEndpoint: '/proxy/anthropic/v1/messages',
    directVerifyEndpoint: 'https://api.anthropic.com/v1/messages',
    verifyModel: 'claude-3-haiku-20240307',
    models: [
      {
        id: 'claude-3-5-sonnet-20241022',
        name: 'claude-3-5-sonnet-20241022',
        provider: 'anthropic',
        displayName: 'Claude 3.5 Sonnet',
        capabilities: ['Personal API', 'Coding', 'Reasoning'],
        contextWindow: 200000,
        speed: 'fast',
      },
      {
        id: 'claude-3-haiku-20240307',
        name: 'claude-3-haiku-20240307',
        provider: 'anthropic',
        displayName: 'Claude 3 Haiku',
        capabilities: ['Personal API', 'Fast'],
        contextWindow: 200000,
        speed: 'ultra',
      },
    ],
  },
  {
    id: 'qwen',
    name: 'Qwen',
    description: 'Alibaba\'s Qwen models via personal API key.',
    color: '#6366f1',
    requiresKey: true,
    apiEndpoint: '/proxy/qwen/compatible-mode/v1/chat/completions',
    directEndpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    verifyEndpoint: '/proxy/qwen/compatible-mode/v1/chat/completions',
    directVerifyEndpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    verifyModel: 'qwen-turbo',
    models: [
      {
        id: 'qwen-turbo',
        name: 'qwen-turbo',
        provider: 'qwen',
        displayName: 'Qwen Turbo',
        capabilities: ['Personal API', 'Fast'],
        contextWindow: 131072,
        speed: 'ultra',
      },
      {
        id: 'qwen-plus',
        name: 'qwen-plus',
        provider: 'qwen',
        displayName: 'Qwen Plus',
        capabilities: ['Personal API', 'Coding', 'Long Context'],
        contextWindow: 131072,
        speed: 'fast',
      },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    description: 'Access 200+ models via one API key. Includes free models with automatic fallback.',
    color: '#7c3aed',
    requiresKey: true,
    apiEndpoint: '/proxy/openrouter/api/v1/chat/completions',
    directEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
    verifyEndpoint: '/proxy/openrouter/api/v1/auth/key',
    directVerifyEndpoint: 'https://openrouter.ai/api/v1/auth/key',
    models: [
      {
        id: 'meta-llama/llama-3.1-8b-instruct:free',
        name: 'meta-llama/llama-3.1-8b-instruct:free',
        provider: 'openrouter',
        displayName: 'Llama 3.1 8B (Free)',
        capabilities: ['Personal API', 'Free', 'Fast', 'Coding'],
        contextWindow: 131072,
        speed: 'ultra',
      },
      {
        id: 'google/gemma-2-9b-it:free',
        name: 'google/gemma-2-9b-it:free',
        provider: 'openrouter',
        displayName: 'Gemma 2 9B (Free)',
        capabilities: ['Personal API', 'Free', 'Fast'],
        contextWindow: 8192,
        speed: 'ultra',
      },
      {
        id: 'mistralai/mistral-7b-instruct:free',
        name: 'mistralai/mistral-7b-instruct:free',
        provider: 'openrouter',
        displayName: 'Mistral 7B (Free)',
        capabilities: ['Personal API', 'Free', 'Fast', 'Coding'],
        contextWindow: 32768,
        speed: 'fast',
      },
      {
        id: 'anthropic/claude-3.5-haiku',
        name: 'anthropic/claude-3.5-haiku',
        provider: 'openrouter',
        displayName: 'Claude 3.5 Haiku',
        capabilities: ['Personal API', 'Fast', 'Coding'],
        contextWindow: 200000,
        speed: 'fast',
      },
      {
        id: 'openai/gpt-4o-mini',
        name: 'openai/gpt-4o-mini',
        provider: 'openrouter',
        displayName: 'GPT-4o Mini',
        capabilities: ['Personal API', 'Fast', 'Coding'],
        contextWindow: 128000,
        speed: 'fast',
      },
      {
        id: 'deepseek/deepseek-chat',
        name: 'deepseek/deepseek-chat',
        provider: 'openrouter',
        displayName: 'DeepSeek V3 (via OR)',
        capabilities: ['Personal API', 'Coding', 'Reasoning'],
        contextWindow: 64000,
        speed: 'fast',
      },
    ],
  },
  {
    id: 'moonshot',
    name: 'Moonshot',
    description: 'Kimi models with extremely long context windows.',
    color: '#8b5cf6',
    requiresKey: true,
    apiEndpoint: '/proxy/moonshot/v1/chat/completions',
    directEndpoint: 'https://api.moonshot.cn/v1/chat/completions',
    verifyEndpoint: '/proxy/moonshot/v1/chat/completions',
    directVerifyEndpoint: 'https://api.moonshot.cn/v1/chat/completions',
    models: [
      {
        id: 'moonshot-v1-32k',
        name: 'moonshot-v1-32k',
        provider: 'moonshot',
        displayName: 'Moonshot 32K',
        capabilities: ['Personal API', 'Long Context'],
        contextWindow: 32000,
        speed: 'medium',
      },
    ],
  },
  {
    id: 'bytedance',
    name: 'ByteDance',
    description: 'Doubao models from ByteDance via personal API key.',
    color: '#ec4899',
    requiresKey: true,
    apiEndpoint: '/proxy/bytedance/api/v3/chat/completions',
    directEndpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    verifyEndpoint: '/proxy/bytedance/api/v3/chat/completions',
    directVerifyEndpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    models: [
      {
        id: 'doubao-lite-4k',
        name: 'doubao-lite-4k',
        provider: 'bytedance',
        displayName: 'Doubao Lite',
        capabilities: ['Personal API', 'Fast'],
        contextWindow: 4096,
        speed: 'ultra',
      },
    ],
  },
];

// Default model (always free, always works)
export const DEFAULT_MODEL_ID = 'llama-3.3-70b-versatile';
export const DEFAULT_PROVIDER_ID: ProviderId = 'groq';

export function isValidApiKey(key?: string | null): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  if (!trimmed || trimmed === 'platform' || trimmed.startsWith('YOUR_')) return false;
  return true;
}

export function getProviderById(id: ProviderId): XProvider | undefined {
  return PROVIDERS.find(p => p.id === id);
}

export function getModelById(modelId: string): { model: XModel; provider: XProvider } | undefined {
  for (const provider of PROVIDERS) {
    const model = provider.models.find(m => m.id === modelId);
    if (model) return { model, provider };
  }
  return undefined;
}

export const SPEED_LABELS: Record<XModel['speed'], string> = {
  ultra: 'Ultra-fast',
  fast: 'Fast',
  medium: 'Medium',
  slow: 'Slow',
};

export const CAPABILITY_COLORS: Record<CapabilityTag, string> = {
  'Free': 'text-emerald-400 bg-emerald-500/10',
  'Fast': 'text-blue-400 bg-blue-500/10',
  'Coding': 'text-violet-400 bg-violet-500/10',
  'Reasoning': 'text-amber-400 bg-amber-500/10',
  'Long Context': 'text-cyan-400 bg-cyan-500/10',
  'Vision': 'text-pink-400 bg-pink-500/10',
  'Personal API': 'text-gray-400 bg-gray-500/10',
};
