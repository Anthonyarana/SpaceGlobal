// Piezas comunes de los servicios (constitución, principio III: se comparten desde packages/, nunca entre servicios).
export {
  ACCESS_RULE,
  AnyAccount,
  assertAccess,
  InternalAccount,
  isStaffRule,
  RequirePermission,
  unguardedRoutes,
  type AccessRule,
} from './http/access.js';
export { BaseOriginGuard, isOriginAllowed } from './http/origin.guard.js';
export { BodyError, type BodyProblem, discardBody, readBody } from './http/request-body.js';
export { clientInfo, type ClientInfo } from './http/client-info.js';
export { CORRELATION_HEADER, CorrelationIdMiddleware, resolveCorrelationId } from './http/correlation-id.middleware.js';
export { ProblemException, Problems, problemType, type ProblemOptions } from './http/problem.js';
export { ProblemFilter } from './http/problem.filter.js';
export { currentCorrelationId, requestContext, type RequestContext } from './http/request-context.js';
export { readCookie, SESSION_COOKIE } from './http/session-cookie.js';
export { toFieldErrors, ZodValidationPipe } from './http/zod-validation.pipe.js';
export { createLogger, LOGGER, NestPinoLogger, type LoggerOptions } from './logging/logger.js';
export {
  createMasker,
  DEFAULT_SENSITIVE_KEYS,
  isSensitiveKey,
  MASK,
  maskString,
  sanitize,
  type Masker,
} from './logging/mask.js';
export { toBytes } from './crypto/bytes.js';
export {
  assertDistinctKeys,
  assertKey,
  hmacSha256,
  KEY_BYTES,
  PersonalDataCipher,
  type KeyRing,
  type OriginFingerprinter,
} from './crypto/personal-data-cipher.js';
export { CLOCK, FixedClock, SystemClock, type Clock } from './time/clock.js';
export {
  FAILED_LOGIN_WAIT_MS,
  OriginLimitService,
  windowFor,
  type LimitDecision,
  type LimitSlot,
  type OriginLimitOptions,
  type OriginLimitRule,
  type RawSqlClient,
} from './limits/origin-limit.service.js';
export { InternalListener, isInternalRequest, separatePorts } from './internal/internal-listener.js';
export { serviceCallers } from './internal/service-token.js';
export { ChangeBusy, ChangePermission } from './internal/change-permission.js';
