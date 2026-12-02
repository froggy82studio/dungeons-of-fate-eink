import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const POLLINATIONS_UPSTREAM_BASE_URL = 'https://image.pollinations.ai/prompt';
const POLLINATIONS_PROXY_TIMEOUT_MS = 11_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const raw = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  if (!Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(raw)));
}

function sanitizePrompt(rawPrompt: unknown): string {
  if (typeof rawPrompt !== 'string') {
    return '';
  }
  return rawPrompt.replace(/\s+/g, ' ').trim().slice(0, 750);
}

export function createAppServer() {
  const app = express();
  app.disable('x-powered-by');

  /**
   * Серверный прокси для Pollinations.ai без заголовков Origin/Referer,
   * обходящий браузерную проверку Cloudflare Turnstile 403.
   * URL целевого хоста строго зашит на сервере (защита от SSRF).
   */
  app.get('/api/pollinations-image', async (req: Request, res: Response) => {
    const prompt = sanitizePrompt(req.query.prompt);
    if (!prompt) {
      res.status(400).json({ error: 'Prompt query parameter is required.' });
      return;
    }

    const width = clampInt(req.query.width, 768, 64, 1536);
    const height = clampInt(req.query.height, 1024, 64, 1536);
    const seed = clampInt(req.query.seed, Math.floor(Math.random() * 99_999_999) + 1, 1, 99_999_999);

    const upstreamUrl = `${POLLINATIONS_UPSTREAM_BASE_URL}/${encodeURIComponent(
      prompt,
    )}?width=${width}&height=${height}&model=flux&nologo=true&seed=${seed}`;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, POLLINATIONS_PROXY_TIMEOUT_MS);

    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8',
        },
      });
      clearTimeout(timer);

      if (!upstreamRes.ok) {
        const status = upstreamRes.status === 429 ? 429 : 502;
        res.status(status).json({
          error:
            upstreamRes.status === 429
              ? 'Pollinations rate limit exceeded.'
              : 'Pollinations upstream returned an error.',
          upstreamStatus: upstreamRes.status,
        });
        return;
      }

      const contentType = upstreamRes.headers.get('content-type')?.toLowerCase() ?? '';
      if (!contentType.startsWith('image/')) {
        res.status(502).json({
          error: 'Pollinations upstream did not return an image.',
        });
        return;
      }

      const contentLengthHeader = upstreamRes.headers.get('content-length');
      if (contentLengthHeader) {
        const declaredSize = Number.parseInt(contentLengthHeader, 10);
        if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) {
          res.status(502).json({ error: 'Upstream image exceeds maximum allowed size.' });
          return;
        }
      }

      const arrayBuffer = await upstreamRes.arrayBuffer();
      if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
        res.status(502).json({ error: 'Invalid image payload size from upstream.' });
        return;
      }

      const cleanMime = contentType.split(';')[0]?.trim() || 'image/jpeg';
      res.status(200);
      res.setHeader('Content-Type', cleanMime);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(arrayBuffer));
    } catch (error) {
      clearTimeout(timer);
      const isAbort = error instanceof Error && error.name === 'AbortError';
      res.status(isAbort ? 504 : 502).json({
        error: isAbort
          ? 'Pollinations upstream request timed out.'
          : 'Failed to reach Pollinations upstream.',
      });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}

async function startServer() {
  const app = createAppServer();
  const httpServer = http.createServer(app);
  const distDir = path.resolve(__dirname, 'dist');
  const distIndexHtml = path.join(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndexHtml));

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distIndexHtml);
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: !disableHmr,
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === __filename;

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
