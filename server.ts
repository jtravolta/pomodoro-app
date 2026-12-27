import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleSyncFeed, handleSyncWebhook } from './server-sync.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.set('trust proxy', true);

app.post('/api/sync/webhook', (req, res) => {
  void handleSyncWebhook(req, res);
});

app.post('/api/sync/feed', (req, res) => {
  void handleSyncFeed(req, res);
});

const distDir = path.resolve(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Stilldesk server listening on http://0.0.0.0:${PORT}`);
});
