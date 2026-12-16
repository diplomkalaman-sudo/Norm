import { generateWithClaude } from './anthropic';
import { generateWithGemini } from './gemini';

// Провайдер выбирается переменной AI_PROVIDER. Чтобы добавить нового, достаточно функции (form) => Promise<GenerateResult>.
const PROVIDERS = {
  anthropic: { keyVar: 'ANTHROPIC_API_KEY', run: generateWithClaude },
  gemini: { keyVar: 'GEMINI_API_KEY', run: generateWithGemini },
};

const name = (process.env.AI_PROVIDER ?? 'anthropic').toLowerCase();
const found = PROVIDERS[name as keyof typeof PROVIDERS];
if (!found) throw new Error(`AI_PROVIDER=${name} не поддерживается. Доступно: ${Object.keys(PROVIDERS).join(', ')}`);

export const provider = { name, ...found };
