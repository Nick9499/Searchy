export interface OpenBaoTokenCache {
  token: string;
  expiresAt: number;
}

export interface OpenBaoHealthStatus {
  configured: boolean;
  reachable?: boolean;
  initialized?: boolean;
  sealed?: boolean;
  standby?: boolean;
  version?: string | null;
  error?: string;
}
