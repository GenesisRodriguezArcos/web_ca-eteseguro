import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';

const SERVER_CONFIG: ApplicationConfig = {
  providers: [provideServerRendering(withRoutes(serverRoutes))]
};

export const APP_SERVER_CONFIG = mergeApplicationConfig(appConfig, SERVER_CONFIG);
