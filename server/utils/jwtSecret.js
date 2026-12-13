export const DEFAULT_JWT_SECRET = 'phamgia_jwt_secret_change_this_2026';

export function getJwtSecret() {
  const configured = process.env.JWT_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction && (!configured || configured === DEFAULT_JWT_SECRET)) {
    throw new Error('JWT_SECRET must be set to a non-default value in production');
  }

  return configured || DEFAULT_JWT_SECRET;
}
