export const AUTH_TYPE = 'swb-oidc';
export const RESOURCE_NAME = 'swbOidc';

export const STATE_COOKIE_NAME = 'swb_nb_oidc_state';
export const TICKET_COOKIE_NAME = 'swb_nb_oidc_ticket';

export const STATE_COOKIE_PURPOSE = 'swb-nb-oidc-state-v1';
export const TICKET_COOKIE_PURPOSE = 'swb-nb-oidc-ticket-v1';

export const STATE_TTL_SECONDS = 10 * 60; // 10 minutes
export const TICKET_TTL_SECONDS = 60; // 60 seconds, single-use
export const DISCOVERY_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const OIDC_HTTP_TIMEOUT_MS = 6000; // 6 seconds

export const LOGIN_PATH = '/api/swbOidc:login';
export const CALLBACK_PATH = '/api/swbOidc:callback';
export const EXCHANGE_PATH = '/api/swbOidc:exchange';
export const STATUS_PATH = '/api/swbOidc:status';

export const DEFAULT_CLIENT_ID = 'nocobase';
export const DEFAULT_AUTH_BASE_URL = 'https://auth.example.com';
export const DEFAULT_APP_BASE_URL = 'https://workbench.example.com';
export const DEFAULT_ROLE = 'rd_builder';
export const DEFAULT_RETURN_TO = '/rd-workbench';
