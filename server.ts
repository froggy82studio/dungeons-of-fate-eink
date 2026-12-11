/// <reference types="node" />
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

function clampDimension(raw: unknown, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(256, Math.min(1280, Math.round(parsed)));
}

function parseSeed(raw: unknown): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return Math.floor(Math.random() * 900_000) + 100_000;
  }
  return Math.floor(parsed);
}

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);

  // Серверный прокси для Pollinations.ai: убирает браузерный заголовок Origin,
  // из-за которого Cloudflare Turnstile отвечает 403 при прямом fetch() из браузера.
  app.get('/api/pollinations-image', async (req, res) => {
    const rawPrompt = typeof req.query.prompt === 'string' ? req.query.prompt.trim() : '';
    if (!rawPrompt) {
      res.status(400).json({ error: 'Missing prompt parameter' });
      return;
    }

    const cleanPrompt =
      rawPrompt.length <= 750
        ? rawPrompt
        : (() => {
            const lastDot = rawPrompt.lastIndexOf('. ');
            if (lastDot > 0) {
              const tail = rawPrompt.slice(lastDot + 2).trim();
              if (tail.length > 0 && tail.length <= 750 - 24) {
                const budget = 750 - tail.length - 2;
                const head = rawPrompt.slice(0, lastDot).slice(0, budget);
                const spaceIdx = head.lastIndexOf(' ');
                const trimmedHead = (spaceIdx > 0 ? head.slice(0, spaceIdx) : head)
                  .trim()
                  .replace(/[,;:\s]+$/, '');
                return `${trimmedHead}. ${tail}`;
              }
            }
            const head = rawPrompt.slice(0, 750);
            const spaceIdx = head.lastIndexOf(' ');
            return (spaceIdx > 0 ? head.slice(0, spaceIdx) : head).trim();
          })();
    const width = clampDimension(req.query.width, 768);
    const height = clampDimension(req.query.height, 1024);
    const seed = parseSeed(req.query.seed);

    const upstreamUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
      cleanPrompt,
    )}?width=${width}&height=${height}&model=flux&nologo=true&seed=${seed}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 11_000);

    try {
      const upstreamResponse = await fetch(upstreamUrl, {
        signal: controller.signal,
        headers: {
          Accept: '*/*',
          'User-Agent': 'KnigaIgraBookArt/1.0',
        },
      });

      const contentType =
        upstreamResponse.headers.get('content-type') || 'application/octet-stream';
      const arrayBuffer = await upstreamResponse.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      res.status(upstreamResponse.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      const isAbort =
        error instanceof Error &&
        (error.name === 'AbortError' || error.message.toLowerCase().includes('abort'));
      res.status(isAbort ? 504 : 502).json({
        error: isAbort ? 'Upstream Pollinations timeout' : 'Upstream Pollinations error',
      });
    } finally {
      clearTimeout(timeoutId);
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('/{*splat}', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
