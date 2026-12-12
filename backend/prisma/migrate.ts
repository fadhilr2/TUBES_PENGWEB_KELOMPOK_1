import 'dotenv/config';
import { execFileSync } from 'node:child_process';

const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Set DATABASE_URL or DIRECT_URL before running Prisma migrations.');
}

try {
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL || databaseUrl,
      DIRECT_URL: databaseUrl,
    },
    stdio: 'inherit',
  });
} catch {
  process.exitCode = 1;
}
