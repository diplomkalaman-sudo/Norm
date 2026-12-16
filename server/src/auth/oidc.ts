/**
 * Клиент OpenID Connect для входа через университетский SSO
 * (Authorization Code + PKCE, проверка подписи id_token по JWKS провайдера).
 */
import { createHash } from 'node:crypto';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';
import type { OidcSettings } from '../config';
import { randomToken } from './session';

interface ProviderMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  end_session_endpoint?: string;
}

export class OidcError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

export function createPkce() {
  const verifier = randomToken(48);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export class OidcClient {
  private metadata?: Promise<ProviderMetadata>;
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly settings: OidcSettings) {}

  /** Настройки провайдера из /.well-known/openid-configuration (кэшируются). */
  discover(): Promise<ProviderMetadata> {
    this.metadata ??= (async () => {
      const url = `${trimSlash(this.settings.issuer)}/.well-known/openid-configuration`;
      const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new OidcError('DISCOVERY_FAILED', `SSO недоступен: ${url} ответил ${response.status}`);
      const data = (await response.json()) as ProviderMetadata;
      if (trimSlash(data.issuer ?? '') !== trimSlash(this.settings.issuer)) {
        throw new OidcError('ISSUER_MISMATCH', `SSO сообщил issuer «${data.issuer}», ожидался «${this.settings.issuer}»`);
      }
      for (const field of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const) {
        if (!data[field]) throw new OidcError('DISCOVERY_INVALID', `В настройках SSO нет ${field}`);
      }
      return data;
    })().catch((error) => {
      this.metadata = undefined; // повторим при следующем входе
      throw error;
    });
    return this.metadata;
  }

  async authorizationUrl(params: { state: string; nonce: string; codeChallenge: string }): Promise<string> {
    const metadata = await this.discover();
    const url = new URL(metadata.authorization_endpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.settings.clientId);
    url.searchParams.set('redirect_uri', this.settings.redirectUri);
    url.searchParams.set('scope', this.settings.scopes);
    url.searchParams.set('state', params.state);
    url.searchParams.set('nonce', params.nonce);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<{ id_token: string; access_token?: string }> {
    const metadata = await this.discover();
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.settings.redirectUri,
      code_verifier: codeVerifier,
    });
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    };
    const { clientId, clientSecret, tokenAuthMethod } = this.settings;
    if (tokenAuthMethod === 'client_secret_basic') {
      const credentials = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret ?? '')}`;
      headers.authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
    } else {
      body.set('client_id', clientId);
      if (tokenAuthMethod === 'client_secret_post') body.set('client_secret', clientSecret ?? '');
    }
    const response = await fetch(metadata.token_endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) });
    const data = (await response.json().catch(() => ({}))) as { id_token?: string; access_token?: string; error?: string };
    if (!response.ok || !data.id_token) {
      throw new OidcError('TOKEN_EXCHANGE_FAILED', `SSO не выдал токен: ${response.status} ${data.error ?? ''}`.trim());
    }
    return { id_token: data.id_token, access_token: data.access_token };
  }

  async verifyIdToken(idToken: string, nonce: string): Promise<JWTPayload> {
    const metadata = await this.discover();
    const options = { issuer: metadata.issuer, audience: this.settings.clientId, clockTolerance: 60 };
    const { alg } = decodeProtectedHeader(idToken);
    let payload: JWTPayload;
    try {
      if (alg?.startsWith('HS')) {
        // Некоторые провайдеры подписывают id_token секретом клиента.
        if (!this.settings.clientSecret) throw new OidcError('ID_TOKEN_INVALID', 'id_token подписан секретом, но OIDC_CLIENT_SECRET не задан');
        ({ payload } = await jwtVerify(idToken, new TextEncoder().encode(this.settings.clientSecret), { ...options, algorithms: [alg] }));
      } else {
        this.jwks ??= createRemoteJWKSet(new URL(metadata.jwks_uri));
        ({ payload } = await jwtVerify(idToken, this.jwks, options));
      }
    } catch (error) {
      if (error instanceof OidcError) throw error;
      throw new OidcError('ID_TOKEN_INVALID', `id_token не прошёл проверку: ${(error as Error).message}`);
    }
    if (payload.nonce !== nonce) throw new OidcError('NONCE_MISMATCH', 'nonce в id_token не совпадает');
    if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== this.settings.clientId) {
      throw new OidcError('ID_TOKEN_INVALID', 'id_token выдан другому клиенту (azp)');
    }
    return payload;
  }

  async userinfo(accessToken: string | undefined): Promise<Record<string, unknown>> {
    const metadata = await this.discover();
    if (!this.settings.useUserinfo || !metadata.userinfo_endpoint || !accessToken) return {};
    const response = await fetch(metadata.userinfo_endpoint, {
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new OidcError('USERINFO_FAILED', `SSO не отдал профиль: ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  /** Адрес выхода из SSO (RP-Initiated Logout), если провайдер его поддерживает. */
  async endSessionUrl(postLogoutRedirectUri: string): Promise<string | null> {
    if (!this.settings.logout) return null;
    const metadata = await this.discover().catch(() => null);
    if (!metadata?.end_session_endpoint) return null;
    const url = new URL(metadata.end_session_endpoint);
    url.searchParams.set('client_id', this.settings.clientId);
    url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri);
    return url.toString();
  }
}
