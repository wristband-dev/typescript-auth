import { WristbandError } from './error';
import { createWristbandAuth, discoverWristbandAuth } from './factory';
import type {
  AuthConfig,
  AuthFailureReason,
  AuthMiddlewareConfig,
  AuthSession,
  AuthStrategy,
  AuthStrategyResult,
  CallbackData,
  CallbackFailureReason,
  CallbackResult,
  CallbackResultType,
  LoginConfig,
  LogoutConfig,
  TokenData,
  UserInfo,
  UserInfoRole,
} from './types';
import { WristbandAuth } from './wristband-auth';
import { normalizeAuthMiddlewareConfig } from './utils/middleware';

export {
  createWristbandAuth,
  discoverWristbandAuth,
  WristbandError,
  normalizeAuthMiddlewareConfig,
  type AuthConfig,
  type AuthFailureReason,
  type AuthMiddlewareConfig,
  type AuthSession,
  type AuthStrategy,
  type AuthStrategyResult,
  type CallbackData,
  type CallbackFailureReason,
  type CallbackResult,
  type CallbackResultType,
  type LoginConfig,
  type LogoutConfig,
  type TokenData,
  type UserInfo,
  type UserInfoRole,
  type WristbandAuth,
};
