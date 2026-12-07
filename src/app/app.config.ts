import { registerLocaleData } from '@angular/common';
import localeEsPE from '@angular/common/locales/es-PE';
import {
  ApplicationConfig,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
  isDevMode,
} from '@angular/core';
import { PreloadAllModules, provideRouter, withComponentInputBinding, withPreloading } from '@angular/router';
import { provideExpenses } from '@pp/expenses';
import { provideInsights } from '@pp/insights';
import { provideSettings } from '@pp/settings';
import { provideShared } from '@pp/shared/di';
import { provideShell } from '@pp/shell';
import { provideTrips } from '@pp/trips';
import { routes } from './app.routes';
import { provideServiceWorker } from '@angular/service-worker';

registerLocaleData(localeEsPE);

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withPreloading(PreloadAllModules)),
    provideShared(),
    provideShell(),
    provideSettings({ persistence: 'indexeddb' }),
    provideExpenses({ persistence: 'indexeddb' }),
    provideInsights(),
    provideTrips({ persistence: 'indexeddb' }),
    { provide: LOCALE_ID, useValue: 'es-PE' },
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:5000',
    }),
  ],
};
