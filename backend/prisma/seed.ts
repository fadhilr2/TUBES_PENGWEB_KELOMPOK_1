import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { seedDemoData } from '../src/database/demo-seed';

export async function seed(database = new PrismaClient()) {
  return seedDemoData(database);
}

if (require.main === module) {
  const database = new PrismaClient();
  seed(database)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => database.$disconnect());
}
