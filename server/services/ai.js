// Único ponto de contato com o provedor de IA (Seção 9 do spec).
// Trocar de Groq/Llama para outro provedor (ex. Gemini) deve significar
// mudar apenas este arquivo — nenhum controller conhece o SDK usado aqui.
const OpenAI = require('openai');
const { z } = require('zod');
const v = require('../utils/validation');

// Configurável porque provedores descontinuam/renomeiam modelos com o tempo —
// se este endpoint passar a responder 502 "falha ao falar com a IA", confira
// os modelos disponíveis em console.groq.com/docs/models e ajuste GROQ_MODEL.
// Os modelos Llama saíram do plano padrão de desenvolvedor (agora exigem
// contato comercial com a Groq); openai/gpt-oss-20b é o modelo de produção
// mais barato com preço aberto no momento.
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';

let client = null;
function getClient() {
  if (!process.env.GROQ_API_KEY) {
    const err = new Error('GROQ_API_KEY não configurada — recurso de IA indisponível');
    err.status = 503;
    err.publicMessage = 'Assistente de IA indisponível. Avise o suporte para configurar o serviço.';
    throw err;
  }
  if (!client) {
    client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1', timeout: 45000, maxRetries: 1 });
  }
  return client;
}

// O SDK do Groq (compatível com OpenAI) propaga o status HTTP bruto do
// provedor em erros (err.status) — sem isso, um 404 "modelo não existe" da
// Groq vazava como um 404 da nossa própria API, indistinguível de rota
// inexistente. Sempre normalizamos para 502 com uma mensagem diagnosticável.
async function chatCompletion(messages, options = {}) {
  try {
    return await getClient().chat.completions.create({ model: MODEL, messages, max_tokens: 2000, ...options });
  } catch (err) {
    if (err.status === 503 && err.publicMessage) throw err;
    const upstreamMessage = err.error?.message || err.message || 'erro desconhecido';
    const wrapped = new Error(`Falha ao falar com o provedor de IA (Groq, modelo "${MODEL}"): ${upstreamMessage}`);
    wrapped.status = 502;
    wrapped.publicMessage = err.status === 429
      ? 'Limite temporário da IA atingido. Tente novamente em alguns minutos.'
      : err.status === 401 || err.status === 403
        ? 'Assistente de IA sem acesso ao provedor. Avise o suporte.'
        : err.status === 404
          ? 'Modelo de IA indisponível. Avise o suporte.'
          : 'O provedor de IA não respondeu corretamente. Tente novamente em instantes.';
    throw wrapped;
  }
}

function extractJson(text) {
  const match = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!match) throw new Error('Resposta da IA não continha JSON');
  return JSON.parse(match[0]);
}

async function draftBudgetItems(description) {
  const completion = await chatCompletion(
    [
      {
        role: 'system',
        content:
          'Você ajuda técnicos de empresas de instalação e manutenção (elétrica, solar, ' +
          'ar-condicionado, segurança eletrônica) a rascunhar orçamentos. Responda SOMENTE ' +
          'com JSON no formato {"items":[{"description":string,"qty":number,"unitPrice":number}]}. ' +
          'Use valores em reais com no máximo duas casas decimais. Não inclua texto adicional.',
      },
      { role: 'user', content: description },
    ],
    {
      temperature: 0.2,
      ...(MODEL === 'openai/gpt-oss-20b' || MODEL === 'openai/gpt-oss-120b' ? {
        reasoning_effort: 'low',
        reasoning_format: 'hidden',
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'budget_draft', strict: true,
            schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { description: { type: 'string' }, qty: { type: 'number' }, unitPrice: { type: 'number' } }, required: ['description', 'qty', 'unitPrice'], additionalProperties: false } } }, required: ['items'], additionalProperties: false },
          },
        },
      } : {}),
    }
  );

  const content = completion.choices?.[0]?.message?.content;
  if (!content) throw Object.assign(new Error('O provedor não retornou itens para o orçamento.'), { status: 502, publicMessage: 'A IA não retornou itens. Tente descrever o serviço com mais detalhes.' });
  return parseBudgetItems(content);
}

function parseBudgetItems(content) {
  let items;
  try {
    const parsed = extractJson(content);
    items = Array.isArray(parsed) ? parsed : parsed.items;
  } catch {
    throw Object.assign(new Error('Resposta de orçamento da IA não é JSON válido.'), { status: 502, publicMessage: 'A IA retornou um rascunho inválido. Tente novamente.' });
  }
  const validated = z.array(z.object({ description: v.name, qty: v.quantity, unitPrice: v.money })).max(200).safeParse(items);
  if (!validated.success) throw Object.assign(new Error('O provedor retornou itens inválidos.'), { status: 502, publicMessage: 'A IA retornou itens inválidos. Tente novamente com uma descrição mais específica.' });
  return validated.data;
}

async function summarizeClientHistory({ client, budgets, serviceOrders }) {
  const completion = await chatCompletion(
    [
      {
        role: 'system',
        content: 'Resuma em português, em até 5 frases, o histórico de um cliente de uma empresa de serviços.',
      },
      {
        role: 'user',
        content: JSON.stringify({ client: client?.name, budgets, serviceOrders }),
      },
    ],
    { temperature: 0.3 }
  );

  return completion.choices[0].message.content;
}

async function answerQuestion(question) {
  const completion = await chatCompletion(
    [
      {
        role: 'system',
        content:
          'Você é o assistente do CriaOS, um sistema de gestão para empresas de instalação ' +
          'e manutenção (elétrica, solar, ar-condicionado, segurança). Responda dúvidas de uso ' +
          'do sistema de forma breve e direta, em português.',
      },
      { role: 'user', content: question },
    ],
    { temperature: 0.3 }
  );

  return completion.choices[0].message.content;
}

// Triagem de mensagens do WhatsApp (Seção 8, recurso Pro): classifica antes
// de cair na fila de atendimento humano.
async function classifyWhatsAppMessage(text) {
  const completion = await chatCompletion(
    [
      {
        role: 'system',
        content:
          'Classifique a mensagem de um cliente de uma empresa de instalação/manutenção. ' +
          'Responda SOMENTE com um JSON {"type": string, "urgency": "baixa"|"media"|"alta"}. ' +
          'type deve ser uma categoria curta como "novo_orcamento", "suporte_tecnico", ' +
          '"financeiro", "agendamento" ou "outro".',
      },
      { role: 'user', content: text },
    ],
    { temperature: 0 }
  );

  return extractJson(completion.choices[0].message.content);
}

module.exports = { draftBudgetItems, parseBudgetItems, summarizeClientHistory, answerQuestion, classifyWhatsAppMessage };
