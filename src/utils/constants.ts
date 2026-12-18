export const FORM_URLENCODED_MEDIA_TYPE = 'application/x-www-form-urlencoded';
export const JSON_MEDIA_TYPE = 'application/json;charset=UTF-8';
export const LOGIN_REQUIRED_ERROR = 'login_required';

export const LOGIN_STATE_COOKIE_SEPARATOR = '#';
export const LOGIN_STATE_COOKIE_PREFIX = `login${LOGIN_STATE_COOKIE_SEPARATOR}`;
export const LOGIN_STATE_COOKIE_MAX_AGE_SEC = 3600;
// The max number of concurrent login state cookies. The oldest is evicted to make room for a new one.
export const MAX_LOGIN_STATE_COOKIES = 3;
export const STATE_PARAM_MAX_CHAR_LENGTH = 512;

// Common retry settings applied to all Wristband API calls made from WristbandService.
export const MAX_API_RETRY_ATTEMPTS = 3;
export const API_RETRY_DELAY_MS = 100;
// Multiplier applied to the delay after each retry attempt (exponential backoff).
export const API_RETRY_DELAY_MULTIPLIER = 2;

export const NO_CACHE_HEADERS = { 'Cache-Control': 'no-store', Pragma: 'no-cache' } as const;

export const DEFAULT_SCOPES = ['openid', 'offline_access', 'email'];
export const DEFAULT_TOKEN_EXPIRATION_BUFFER_SEC = 60;

export const TENANT_NAME_PLACEHOLDER = '{tenant_name}';
export const LEADING_TENANT_PLACEHOLDER_REGEX = /^https?:\/\/\{tenant_name\}\./;
export const TENANT_PLACEHOLDER_REGEX = /\{tenant_name\}/;
export const TENANT_PLACEHOLDER_MSG = '"{tenant_name}" placeholder';
