import { fileURLToPath } from 'node:url';
import { openDatabase } from './src/database.js';
import { createApp } from './src/app.js';

const port = Number(process.env.PORT) || 3000;
const databasePath = process.env.DATABASE || fileURLToPath(new URL('./data/timeclock.db', import.meta.url));

// Only accepts connections from this computer unless HOST is set.
createApp(openDatabase(databasePath)).listen(port, process.env.HOST || '127.0.0.1', (error) => {
  if (error) throw error;
  console.log(`Digital Time Clock running at http://localhost:${port}`);
});
