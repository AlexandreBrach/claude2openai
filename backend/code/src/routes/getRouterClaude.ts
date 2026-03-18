import { Request, Response, Router } from 'express';
import { spawn } from 'child_process';
import { randomUUID } from 'crypto';
import expressAsyncHandler from 'express-async-handler';
export const getRouterClaude = (): Router => {
  const router = Router();

  const messagesToPrompt = (messages: any[]): string => {
    return messages
      .map((m) => {
        if (m.role === 'system') return `[SYSTEM]\n${m.content}`;
        if (m.role === 'user') return `[USER]\n${m.content}`;
        if (m.role === 'assistant') return `[ASSISTANT]\n${m.content}`;
        return '';
      })
      .join('\n\n');
  };

  const makeChunk = (id: string, model: string, delta: Record<string, string>, finishReason: string | null) => ({
    id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  });

  router.post('/completions', async (req, res) => {
    const sessionId = 'tartampion';
    const messages = req.body.messages || [];
    const requestedModel = req.body.model || 'claude-opus-4-6';
    const stream = req.body.stream === true;

    const prompt = messagesToPrompt(messages);

    let claude;

    const workdir = '/home/node/code';
    const outputFormat = 'stream-json';
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId);
    const resolvedSessionId = isUUID ? sessionId : randomUUID();
    const completionId = `chatcmpl-${randomUUID()}`;
    const args = ['-p', '--verbose', '--output-format', outputFormat, '--session-id', resolvedSessionId, prompt];

    try {
      claude = spawn('claude', args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: workdir,
        env: {
          ...process.env,
          HOME: '/home/node',
          PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        },
      });
      claude.stdin.end();
    } catch (e) {
      res.status(500).send(`{error: ${JSON.stringify(e)}`);
      throw e;
    }

    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
    }

    let hasData = false;
    let stderrOutput = '';
    let buffer = '';
    let sentRole = false;
    let fullContent = '';

    claude.stdout.on('data', (data: Buffer) => {
      hasData = true;
      buffer += data.toString();
      console.log(buffer);

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let parsed: any;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          continue;
        }

        if (parsed.type === 'assistant' && parsed.message?.content) {
          if (!sentRole) {
            const roleChunk = makeChunk(completionId, requestedModel, { role: 'assistant', content: '' }, null);
            if (stream) {
              res.write(`data: ${JSON.stringify(roleChunk)}\n\n`);
            }
            sentRole = true;
          }

          for (const block of parsed.message.content) {
            if (block.type === 'text' && block.text) {
              fullContent += block.text;
              if (stream) {
                const chunk = makeChunk(completionId, requestedModel, { content: block.text }, null);
                res.write(`data: ${JSON.stringify(chunk)}\n\n`);
              }
            }
          }
        }
      }
    });

    claude.stderr.on('data', (data) => {
      console.error('claude stderr:', data.toString());
      stderrOutput += data.toString();
    });

    claude.on('error', (err) => {
      console.error('claude spawn error:', err);
      if (!res.headersSent) {
        res
          .status(500)
          .json({ error: { message: 'Failed to start claude process', type: 'server_error', code: 'internal_error' } });
      } else {
        res.end();
      }
    });

    claude.on('close', (code) => {
      if (code !== 0 && !hasData) {
        console.error(`claude exited with code ${code}: ${stderrOutput}`);
        if (!res.headersSent) {
          res.status(500).json({ error: { message: stderrOutput, type: 'server_error', code: 'internal_error' } });
        } else {
          res.end();
        }
        return;
      }

      if (stream) {
        const doneChunk = makeChunk(completionId, requestedModel, {}, 'stop');
        res.write(`data: ${JSON.stringify(doneChunk)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.setHeader('Content-Type', 'application/json');
        res.json({
          id: completionId,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: requestedModel,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: fullContent },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        });
      }
    });
  });

  router.get(
    '/',
    expressAsyncHandler(async (req: Request, res: Response) => {
      res.send({ response: [] });
    }),
  );

  return router;
};
