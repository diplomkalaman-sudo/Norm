import Anthropic from '@anthropic-ai/sdk';
import type { GenerateResult, Source, SyllabusForm } from '../../../syllabus/ai';
import { INTRO, RULES, SCHEMA, UserFacingError, normalize, strictSchema, userPrompt } from './common';
import { libraryBlock, libraryCandidates, resolveLiterature, weekTopics } from './literature';
import { resolveRup, rupBlock, rupCandidates } from './rup';

const MODEL = process.env.CLAUDE_MODEL ?? 'claude-opus-5-5';
const MAX_SEARCHES = 12;
const MAX_TURNS = 8;

const SYSTEM_PROMPT = `${INTRO}

Порядок работы:
1. Сначала веб-поиск (несколько целевых запросов): силлабусы и учебные программы по этой дисциплине в ведущих вузах (в том числе satbayev.university). Поиском проверяй содержание и темы, а литературу бери только из списка <library>.
2. Затем вызови инструмент submit_syllabus ровно один раз с готовым содержанием. Результат отдавай только через инструмент, текстом не дублируй.

${RULES}`;

const SUBMIT: Anthropic.Tool = {
  name: 'submit_syllabus',
  description: 'Сохранить готовое содержимое силлабуса. Вызывай один раз, когда поиск закончен.',
  strict: true,
  input_schema: strictSchema(SCHEMA),
};

let client: Anthropic | undefined;
const getClient = () => (client ??= new Anthropic());

function collect(response: Anthropic.Message, cited: Map<string, string>, found: Map<string, string>) {
  for (const block of response.content) {
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) for (const result of block.content) found.set(result.url, result.title || result.url);
    if (block.type === 'text' && block.citations) for (const citation of block.citations) if (citation.type === 'web_search_result_location') cited.set(citation.url, citation.title || citation.url);
  }
}

const searchesIn = (response: Anthropic.Message) => response.content.filter(block => block.type === 'server_tool_use' && block.name === 'web_search').length;

// Короткий вызов модели: подбор поисковых фраз для каталога библиотеки.
async function suggest(prompt: string) {
  const response = await getClient().messages.create({ model: MODEL, max_tokens: 4000, output_config: { effort: 'low' }, messages: [{ role: 'user', content: prompt }] });
  return response.content.map(block => (block.type === 'text' ? block.text : '')).join('');
}

async function run(form: SyllabusForm): Promise<GenerateResult> {
  const candidates = await libraryCandidates(form, suggest);
  const rup = rupCandidates(form);
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: userPrompt(form) + libraryBlock(candidates) + rupBlock(rup) }];
  const cited = new Map<string, string>(), found = new Map<string, string>();
  let searches = 0, nudged = false, corrections = 0;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const response = await getClient().messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      output_config: { effort: 'high' },
      // web_search выполняется на стороне Anthropic; submit_syllabus возвращает структурированный результат
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: MAX_SEARCHES }, SUBMIT],
      messages,
    });
    collect(response, cited, found);
    searches += searchesIn(response);

    const call = response.content.find((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use' && block.name === SUBMIT.name);
    if (call) {
      const web: Source[] = [...(cited.size ? cited : found)].slice(0, 20).map(([url, title]) => ({ url, title }));
      let content;
      try { content = normalize(call.input, form); }
      catch (error) {
        if (!(error instanceof UserFacingError) || corrections++ >= 1) throw error;
        messages.push({ role: 'assistant', content: response.content });
        messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, is_error: true, content: error.message }] });
        continue;
      }
      const books = resolveLiterature(content.literature, candidates, form, form.language);
      content.literature = books.literature;
      for (const week of content.weeks) week.literature = books.references(week.literature,weekTopics(week));
      Object.assign(content, resolveRup(content, rup));
      return { content, sources: [...books.sources, ...web], searches, warnings: books.literature.main.length || books.literature.additional.length ? [] : ['noLibrary'] };
    }
    if (response.stop_reason === 'refusal') throw new UserFacingError('Модель отказалась выполнить запрос. Переформулируйте название дисциплины или требования.', 502);
    if (response.stop_reason === 'max_tokens') throw new UserFacingError('Ответ ИИ оборвался по лимиту длины. Попробуйте ещё раз.', 502);

    messages.push({ role: 'assistant', content: response.content });
    if (response.stop_reason !== 'pause_turn') {
      if (nudged) break;
      nudged = true;
      messages.push({ role: 'user', content: 'Вызови submit_syllabus с готовым содержанием силлабуса.' });
    }
  }
  throw new UserFacingError('ИИ не вернул силлабус. Попробуйте ещё раз.', 502);
}

export async function generateWithClaude(form: SyllabusForm) {
  try {
    return await run(form);
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    console.error(error);
    if (error instanceof Anthropic.AuthenticationError) throw new UserFacingError('Неверный ANTHROPIC_API_KEY на сервере');
    if (error instanceof Anthropic.RateLimitError) throw new UserFacingError('ИИ-сервис перегружен, повторите через минуту', 429);
    if (error instanceof Anthropic.APIError) throw new UserFacingError('Ошибка ИИ-сервиса, попробуйте ещё раз', 502);
    throw error;
  }
}
