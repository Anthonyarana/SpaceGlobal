// El almacén de fotos del servicio: la carpeta de su volumen.
import type { Provider } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { PHOTO_STORE, PhotoStore } from './photo-store.js';

export const photoStoreProvider: Provider = {
  provide: PHOTO_STORE,
  inject: [APP_CONFIG],
  useFactory: async (config: AppConfig) => {
    const store = new PhotoStore(config.photosDir);
    await store.prepare();
    return store;
  },
};
