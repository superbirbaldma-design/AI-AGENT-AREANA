import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets to use AI forging and analysis.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Unexpected server error while contacting Gemini.';
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/powers/forge', async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

      if (!name || name.length < 2) {
        return res.status(400).json({ error: 'Please provide a power name (at least 2 characters).' });
      }
      if (!description || description.length < 6) {
        return res.status(400).json({ error: 'Please describe what the power does in battle.' });
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a game balance designer for a top-down 1v1 AI agent arena. Translate a player-provided power idea into fair, distinct combat stats. Keep magnitude between 65-200 (or 38-72 per bolt if effectType is volley), energyCost 20-52, cooldown 3.2-8.5, range 180-520, aoeRadius 28-200, and choose an accessible high-contrast hex color.',
        input: `Power Name: ${name}\nEffect Description: ${description}`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              category: { type: 'string', enum: ['strike', 'defense', 'control', 'restore'] },
              effectType: { type: 'string', enum: ['beam', 'volley', 'nova', 'dash', 'shield', 'tether', 'drain'] },
              magnitude: { type: 'number' },
              stunDuration: { type: 'number' },
              energyCost: { type: 'number' },
              cooldown: { type: 'number' },
              range: { type: 'number' },
              aoeRadius: { type: 'number' },
              color: { type: 'string' },
              tacticalNote: { type: 'string' },
            },
            required: [
              'category',
              'effectType',
              'magnitude',
              'stunDuration',
              'energyCost',
              'cooldown',
              'range',
              'aoeRadius',
              'color',
              'tacticalNote',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'Empty response received from the AI forge.' });
      }
      const parsed = JSON.parse(rawText);
      return res.json({ power: { ...parsed, name, description } });
    } catch (err) {
      return res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  app.post('/api/battle/tactics', async (req, res) => {
    try {
      const side = req.body?.side;
      const opponent = req.body?.opponent;
      const powers = Array.isArray(req.body?.powers) ? req.body.powers : [];
      if (!side?.name || !opponent?.name || powers.length === 0) {
        return res.status(400).json({ error: 'Missing agent loadout information for tactical planning.' });
      }

      const validPowerIds = powers.map((p: { id: string }) => p.id);
      const powerSummary = powers
        .map((p: { id: string; name: string; category: string; magnitude: number; cooldown: number; energyCost: number }) =>
          `${p.id} (${p.name}, ${p.category}, mag ${p.magnitude}, cd ${p.cooldown}s, cost ${p.energyCost})`
        )
        .join('; ');

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the autonomous AI tactician controlling one fighter in a 1v1 arena duel. Respond strictly with valid JSON matching the schema. Pick priorityPowerId strictly from the listed power IDs. preferredRange must be 130-340, aggression 0.25-0.95, kiteThreshold 0.15-0.6. Keep openingStance under 5 words and quote concise (under 18 words).',
        input: `Your Agent: ${side.name} (doctrine: ${side.doctrine})\nYour Powers: ${powerSummary}\nOpponent: ${opponent.name} (doctrine: ${opponent.doctrine}, powers: ${(opponent.powerNames || []).join(', ')})`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              openingStance: { type: 'string' },
              priorityPowerId: { type: 'string' },
              preferredRange: { type: 'number' },
              aggression: { type: 'number' },
              kiteThreshold: { type: 'number' },
              quote: { type: 'string' },
            },
            required: ['openingStance', 'priorityPowerId', 'preferredRange', 'aggression', 'kiteThreshold', 'quote'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'Empty response received from AI tactician.' });
      }
      const parsed = JSON.parse(rawText);
      const priorityPowerId = validPowerIds.includes(parsed.priorityPowerId)
        ? parsed.priorityPowerId
        : validPowerIds[0];

      return res.json({
        plan: {
          openingStance: String(parsed.openingStance || 'Measured Press').slice(0, 40),
          priorityPowerId,
          preferredRange: Math.max(130, Math.min(340, Math.round(Number(parsed.preferredRange) || 220))),
          aggression: Math.max(0.25, Math.min(0.95, Number(parsed.aggression) || 0.6)),
          kiteThreshold: Math.max(0.15, Math.min(0.6, Number(parsed.kiteThreshold) || 0.35)),
          quote: String(parsed.quote || 'Holding clean spacing and punishing cooldown gaps.').slice(0, 140),
          generatedAt: Date.now(),
        },
      });
    } catch (err) {
      return res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  app.post('/api/battle/summary', async (req, res) => {
    try {
      const record = req.body?.record;
      if (!record || !record.solaris || !record.vesper) {
        return res.status(400).json({ error: 'Missing battle record for analysis.' });
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a concise esports battle analyst reviewing a completed 1v1 AI agent match. Be sharp, specific, and strictly ground every statement in the numbers provided. Keep each field short and readable on mobile.',
        input: JSON.stringify({
          winner: record.winner,
          reason: record.winReason,
          duration: record.duration,
          mvpPower: record.mvpPowerName,
          solaris: {
            name: record.solaris.name,
            doctrine: record.solaris.doctrine,
            powers: record.solaris.powerNames,
            finalHp: record.solaris.finalHp,
            damageDealt: record.solaris.damageDealt,
            damageBlocked: record.solaris.damageBlocked,
            healingDone: record.solaris.healingDone,
            stunsLanded: record.solaris.stunsLanded,
          },
          vesper: {
            name: record.vesper.name,
            doctrine: record.vesper.doctrine,
            powers: record.vesper.powerNames,
            finalHp: record.vesper.finalHp,
            damageDealt: record.vesper.damageDealt,
            damageBlocked: record.vesper.damageBlocked,
            healingDone: record.vesper.healingDone,
            stunsLanded: record.vesper.stunsLanded,
          },
        }),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: { type: 'string' },
              summary: { type: 'string' },
              turningPoint: { type: 'string' },
              counterSuggestion: { type: 'string' },
            },
            required: ['headline', 'summary', 'turningPoint', 'counterSuggestion'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'Empty response received from battle analyst.' });
      }
      const parsed = JSON.parse(rawText);
      return res.json({
        analysis: {
          headline: String(parsed.headline || 'Decisive Courtyard Duel').slice(0, 80),
          summary: String(parsed.summary || '').slice(0, 300),
          turningPoint: String(parsed.turningPoint || '').slice(0, 220),
          counterSuggestion: String(parsed.counterSuggestion || '').slice(0, 220),
          generatedAt: Date.now(),
        },
      });
    } catch (err) {
      return res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        const templatePath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(templatePath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Solstice Arena running at http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
