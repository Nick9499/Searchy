import app from './app';
import { env } from './config/env';
import { startCleanupWork } from './jobs/cleanup.worker';
import { startImportWorker } from './jobs/import.worker';
import { scheduleTrashCleanupJob } from './jobs/queue';
import { loadOpenBaoSecret } from './services/openbao.service';

const bootstrap = async () => {
  await loadOpenBaoSecret();

  app.listen(env.PORT, async () => {
    console.log(`Server running on port ${env.PORT}`);

    if (process.env.NODE_ENV !== 'test') {
      startImportWorker();
      startCleanupWork();
      await scheduleTrashCleanupJob();
    }
  });
};

bootstrap();
