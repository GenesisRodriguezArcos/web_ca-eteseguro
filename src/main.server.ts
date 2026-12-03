import { bootstrapApplication, BootstrapContext } from '@angular/platform-browser';
import { AppComponent } from './app/app';
import { APP_SERVER_CONFIG } from './app/app.config.server';

const BOOTSTRAP = (context: BootstrapContext) =>
  bootstrapApplication(AppComponent, APP_SERVER_CONFIG, context);

export default BOOTSTRAP;
