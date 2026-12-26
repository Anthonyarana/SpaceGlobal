// El almacén de documentos del servicio: la carpeta del volumen y su clave.
import type { Provider } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { DiskFileStore, FILE_STORE } from './file-store.js';

export const fileStoreProvider: Provider = {
  provide: FILE_STORE,
  inject: [APP_CONFIG],
  useFactory: async (config: AppConfig) => {
    const store = new DiskFileStore(config.documentsDir, config.filesKey);
    await store.prepare();
    return store;
  },
};
