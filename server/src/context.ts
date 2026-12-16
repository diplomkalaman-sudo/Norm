import type { OidcClient } from './auth/oidc';
import type { Config } from './config';
import type { Db } from './db/pool';
import type { PdfConverter } from './documents/pdf';
import type { DocumentRenderer } from './documents/render';

/** Общие зависимости, которые получают модули маршрутов. */
export interface AppContext {
  config: Config;
  db: Db;
  renderer: DocumentRenderer;
  pdf: PdfConverter | null;
  oidc: OidcClient | null;
  /** Cookie с флагом Secure, если сайт работает по HTTPS. */
  secureCookies: boolean;
}
