import http from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  analyzeThought,
  buildCheckInQuestion,
  chatWithConstellation,
  createRuntimeConfigStore,
  loadLocalEnv,
  refineThought,
  testProviderConnection,
} from './aiProviders.mjs';
import { CRISIS_GUIDANCE, detectCrisisText } from './safety.mjs';

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

export function createApiServer(options = {}) {
  const store = createRuntimeConfigStore(options.env || process.env);
  const getConfig = options.getConfig || (() => store.get());

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'GET' && pathname === '/api/ai/status') {
        if (options.getConfig) {
          const cfg = options.getConfig();
          return sendJson(res, 200, {
            available: cfg.available,
            provider: cfg.provider,
            model: cfg.model || null,
            baseUrl: cfg.baseUrl || null,
            hasKey: Boolean(cfg.apiKey),
            maskedKey: null,
            reason: cfg.reason,
          });
        }
        return sendJson(res, 200, store.getPublicStatus());
      }

      if (req.method === 'POST' && pathname === '/api/ai/config') {
        const body = await readJsonBody(req);
        try {
          const status = store.update(
            {
              provider: body.provider,
              model: body.model,
              apiKey: body.apiKey,
              baseUrl: body.baseUrl,
            },
            {
              persistToEnv: Boolean(body.persistToEnv),
              envPath: options.envPath,
            },
          );
          return sendJson(res, 200, status);
        } catch (err) {
          return sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid configuration.' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/ai/test') {
        const result = await testProviderConnection(getConfig());
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && pathname === '/api/ai/chat') {
        const body = await readJsonBody(req);
        const messages = Array.isArray(body.messages) ? body.messages : [];
        const latestUserMsg = [...messages].reverse().find((m) => m?.role === 'user')?.content || '';

        // Crisis check runs BEFORE contacting any AI provider.
        if (detectCrisisText(String(latestUserMsg)).triggered) {
          return sendJson(res, 200, { safetyStop: true, guidance: CRISIS_GUIDANCE });
        }

        const config = getConfig();
        if (!config.available) {
          return sendJson(res, 503, {
            available: false,
            error: config.reason || 'AI service is not configured.',
          });
        }

        const result = await chatWithConstellation({
          messages,
          nodes: Array.isArray(body.nodes) ? body.nodes : [],
          links: Array.isArray(body.links) ? body.links : [],
          allowReadMap: Boolean(body.allowReadMap),
          allowFillMap: Boolean(body.allowFillMap),
          today: typeof body.today === 'string' ? body.today : new Date().toISOString().slice(0, 10),
          config,
        });

        return sendJson(res, 200, {
          safetyStop: false,
          provider: config.provider,
          model: config.model,
          ...result,
        });
      }

      if (req.method === 'POST' && pathname === '/api/ai/analyze') {
        const body = await readJsonBody(req);
        const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : '';
        const today = typeof body.today === 'string' ? body.today : new Date().toISOString().slice(0, 10);

        if (!rawText) {
          return sendJson(res, 400, { error: 'rawText is required.' });
        }

        if (detectCrisisText(rawText).triggered) {
          return sendJson(res, 200, { safetyStop: true, guidance: CRISIS_GUIDANCE });
        }

        const config = getConfig();
        if (!config.available) {
          return sendJson(res, 503, {
            available: false,
            error: config.reason || 'AI service is not configured.',
          });
        }

        const proposal = await analyzeThought({ rawText, today, config });
        return sendJson(res, 200, {
          safetyStop: false,
          provider: config.provider,
          proposal,
        });
      }

      if (req.method === 'POST' && pathname === '/api/ai/refine') {
        const body = await readJsonBody(req);
        const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : '';
        const answers = Array.isArray(body.answers) ? body.answers : [];
        const lockedFields = Array.isArray(body.lockedFields) ? body.lockedFields : [];
        const currentProposal =
          body.currentProposal && typeof body.currentProposal === 'object' ? body.currentProposal : {};
        const today = typeof body.today === 'string' ? body.today : new Date().toISOString().slice(0, 10);

        const combinedText = [rawText, ...answers.map((a) => String(a?.reply || ''))].join('\n');
        if (detectCrisisText(combinedText).triggered) {
          return sendJson(res, 200, { safetyStop: true, guidance: CRISIS_GUIDANCE });
        }

        const config = getConfig();
        if (!config.available) {
          return sendJson(res, 503, {
            available: false,
            error: config.reason || 'AI service is not configured.',
          });
        }

        const proposal = await refineThought({
          rawText,
          currentProposal,
          answers,
          lockedFields,
          today,
          config,
        });
        return sendJson(res, 200, {
          safetyStop: false,
          provider: config.provider,
          proposal,
        });
      }

      if (req.method === 'POST' && pathname === '/api/ai/checkin-question') {
        const body = await readJsonBody(req);
        const node = body.node && typeof body.node === 'object' ? body.node : { title: 'this plan' };
        const outcome = typeof body.outcome === 'string' ? body.outcome : 'still_planned';

        const config = getConfig();
        const question = await buildCheckInQuestion({ node, outcome, config });
        return sendJson(res, 200, { question, provider: config.provider });
      }

      return sendJson(res, 404, { error: 'Not found.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      return sendJson(res, message === 'Invalid JSON body.' ? 400 : 500, { error: message });
    }
  });
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  loadLocalEnv();
  const port = Number(process.env.PORT) || 8787;
  const server = createApiServer();
  server.listen(port, '127.0.0.1', () => {
    const store = createRuntimeConfigStore();
    const cfg = store.get();
    console.log(`[memory-constellation api] Listening on http://127.0.0.1:${port}`);
    console.log(`[memory-constellation api] AI provider: ${cfg.provider} (${cfg.available ? 'ready' : 'manual fallback mode'})`);
  });
}
